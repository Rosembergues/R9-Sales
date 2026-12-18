"""Extrai os campos que a automacao precisa dos PDFs do Power BI (Funil de
Captacao e Ranking Unidades). So leitura/parsing -- a escrita no Supabase
fica em supabase_writer.py.

Os relatorios tem acentuacao inconsistente entre si (alguns saem sem acento,
outros com o acento virando um caractere de substituicao \\ufffd ao extrair
o texto do PDF) -- por isso o parsing evita depender de texto acentuado.

Cada relatorio tem duas funcoes: parse_*(caminho) abre o PDF, e parse_*_text
(texto, nome_arquivo) faz o parsing em cima do texto ja extraido (e o que os
testes em test_parse_bi_pdf.py exercitam, sem precisar de PDF real).
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

# Icone de dropdown (caractere de uso privado U+E118 da fonte do Power BI) que
# aparece como separador depois de cada valor de filtro
# (ex.: "All  2027.1  PRESENCIAL  ..."). Estavel nos
# relatorios testados, independente de acentuacao.
FILTER_ICON = ""

# Numero do Power BI em pt-BR ("1.234", "12,5") ou "(Blank)" (etapa sem valor).
NUM = r"(?:[\d.,]+|\(Blank\))"

EXPECTED_CAMPUS = "R9 - TAQUARA"


def _to_number(raw: str) -> float | None:
    raw = raw.strip()
    if not raw:
        return None
    # O Power BI mostra "(Blank)" quando nao ha meta/valor configurado pra
    # aquela etapa -- tratamos como zero, nao como "sem dado".
    if raw.lower() == "(blank)":
        return 0.0
    # Os relatorios nao seguem um formato so: o Funil sai em pt-BR ("1.234",
    # "12,5") e o Ranking em en-US ("1,349", "112.0%"). Regra:
    # - com os dois separadores, o ultimo e o decimal ("1.234,5" / "1,234.5");
    # - com um so, em grupos de 3 digitos ("1,349", "1.349", "12.345.678") e milhar;
    # - senao e decimal ("12,5", "112.0", "0,125").
    if "." in raw and "," in raw:
        milhar, decimal = (".", ",") if raw.rfind(",") > raw.rfind(".") else (",", ".")
        raw = raw.replace(milhar, "").replace(decimal, ".")
    elif re.fullmatch(r"[1-9]\d{0,2}(?:([.,])\d{3})(?:\1\d{3})*", raw):
        raw = raw.replace(".", "").replace(",", "")
    else:
        raw = raw.replace(",", ".")
    try:
        return float(raw)
    except ValueError:
        return None


def _full_text(pdf_path: str | Path) -> str:
    import pdfplumber  # import tardio: os testes de texto nao precisam do pdfplumber

    with pdfplumber.open(pdf_path) as pdf:
        return "\n".join(page.extract_text() or "" for page in pdf.pages)


def _filter_values(text: str) -> list[str]:
    """Primeira linha com o icone de filtro = os valores escolhidos no topo
    do relatorio, na ordem: Marca, Periodo Academico, BU/Modalidade, ...
    """
    for line in text.split("\n"):
        if FILTER_ICON in line:
            return [tok.strip() for tok in line.split(FILTER_ICON)]
    raise ValueError("Nao encontrei a linha de filtros (icone de dropdown ausente)")


def _academic_period(values: list[str], nome: str) -> str:
    if len(values) < 3:
        raise ValueError(f"Linha de filtros com poucos valores em {nome}: {values}")
    periodo = values[1]
    if not re.fullmatch(r"[0-9]{4}\.[0-9]", periodo):
        raise ValueError(f"Periodo academico inesperado '{periodo}' em {nome}")
    return periodo


def _unico(candidatos: set[str], nome: str, o_que: str) -> str:
    if len(candidatos) == 1:
        return next(iter(candidatos))
    if not candidatos:
        raise ValueError(f"Nao consegui identificar {o_que} de {nome} (nem pelo filtro do PDF nem pelo nome do arquivo)")
    raise ValueError(
        f"Nome do arquivo {nome} e ambiguo para {o_que} (bate com {sorted(candidatos)}); "
        "renomeie o arquivo para conter so uma modalidade ou corrija o filtro no Power BI"
    )


# "digital" ou a sigla "DIG" dos assuntos novos ("Funil Sava - BU DIG 27.1",
# "Rankings - BU DIG 27.1"), como palavra: nao pega "dig" no meio de outra.
_DIG = r"\bdig"

# "pres" que NAO faz parte de "semipresencial"/"semi-presencial"/"semi presencial".
_PRES_SOZINHO = r"(?<!semi)(?<!semi-)(?<!semi )pres"


def _graduacao_pelo_nome(nome_arquivo: str) -> set[str]:
    nome = Path(nome_arquivo).name.lower()  # so o nome: a pasta nao pode influenciar
    achados = set()
    if "ao vivo" in nome or "aovivo" in nome:
        achados.add("graduacao_aovivo")
    if "semi" in nome:
        achados.add("graduacao_semipresencial")
    if re.search(_DIG, nome):
        achados.add("graduacao_ead")
    if re.search(_PRES_SOZINHO, nome):
        achados.add("graduacao_presencial")
    return achados


#: goal_group do funil da BU Presencial inteira (Presencial + Semi + Ao Vivo).
#: A importacao ignora: o site faz essa soma a partir das tres metodologias.
FUNIL_BU_PRESENCIAL = "bu_presencial"


def _detect_graduacao_modalidade(raw_value: str, nome_arquivo: str) -> str:
    v = raw_value.lower()
    # O PDF trunca "SEMIPRESENCIAL" de forma consistente (fonte incompleta no
    # export do Power BI): o valor sai como "presencial (bu) + se<lixo>".
    if "semipresencial" in v or v.startswith("presencial (bu) + se"):
        return "graduacao_semipresencial"
    if "ao vivo" in v or "aovivo" in v:
        return "graduacao_aovivo"
    if "digital" in v:
        # O card "Digital" da home soma graduacao_ead + graduacao_dlex (ver
        # METHOD_TILES em OfficialGoalsPanel.tsx); "graduacao_bu_digital" e so
        # uma categoria de exibicao noutras telas, nao entra nesse somatorio.
        # O funil "Digital" do Power BI nao separa EAD de Flex, e os imports
        # manuais historicos sempre gravaram tudo em graduacao_ead (nunca
        # apareceu um graduacao_dlex real), entao e esse o grupo certo aqui.
        return "graduacao_ead"
    if v.strip() == "presencial":
        # So a BU inteira vem com o filtro PRESENCIAL (como a BU Digital vem
        # com DIGITAL). Os funis por metodologia (Pres, Semi, Ao Vivo) vem com
        # "Multiple selections" e sao reconhecidos pelo nome logo abaixo.
        return FUNIL_BU_PRESENCIAL

    # "Multiple selections": a assinatura do Power BI tem mais de uma
    # modalidade marcada (e o caso dos funis por metodologia). Entao vale o
    # nome do arquivo -- mas so se ele apontar UMA modalidade:
    # um nome com o assunto inteiro do e-mail ("Pres/Semi/Ao Vivo/BU Digital")
    # nao pode virar "ao vivo" por acaso.
    return _unico(_graduacao_pelo_nome(nome_arquivo), nome_arquivo, f"a modalidade (filtro '{raw_value}')")


@dataclass
class EtapaFunil:
    """Uma linha do funil (INSC, M.FIN ou M.ACAD): o acumulado ate a data
    (AA/Meta/Atual, grupo "QUANTIDADE") e o fechamento do ciclo (AA/Meta,
    grupo "METAS FINAIS DE CAPTACAO")."""

    aa: float
    meta: float
    atual: float
    aa_final: float | None = None
    meta_final: float | None = None


#: Etapas guardadas em official_funnel_snapshots (Desempenho e Relatorio
#: Semanal). "findoc" (FIN. DOC) so existe no tecnico e fica por ultimo: se o
#: banco ainda nao aceitar essa etapa, as outras ja foram gravadas.
ETAPAS = ("insc", "mfin", "macad", "findoc")


@dataclass
class FunilResult:
    academic_period: str
    goal_group: str
    aa_to_date: float
    target_to_date: float
    actual_to_date: float
    cycle_target: float | None = None
    etapas: dict[str, EtapaFunil] = field(default_factory=dict)


def _etapa_dos_tokens(linha: str) -> EtapaFunil | None:
    """Numeros de uma linha do funil, sem os percentuais e os "-".
    Ordem: AA Meta Atual [conversoes...] AA_final Meta_final Atual."""
    tokens = [t for t in linha.split() if not t.endswith("%") and t != "-"]
    nums = [_to_number(t) for t in tokens]
    if len(nums) < 3 or any(n is None for n in nums):
        return None
    aa, meta, atual = nums[:3]
    aa_final = meta_final = None
    if len(nums) >= 6:
        aa_final, meta_final = nums[-3], nums[-2]
    return EtapaFunil(aa=aa, meta=meta, atual=atual, aa_final=aa_final, meta_final=meta_final)


# Rotulos das etapas no funil Sava. O rotulo pode vir na mesma linha dos
# numeros ("M.FIN 48 90 66 ...") ou sozinho, com os numeros na linha seguinte
# ("INSC\n2,173 2,819 ...").
_ROTULOS_SAVA = {"insc": r"INSC", "mfin": r"M\.\s*FIN", "macad": r"M\.\s*ACAD"}
# No tecnico os numeros vem na linha ANTERIOR ao rotulo, e as etapas se chamam
# INSC / FIN / FIN. DOC / ACAD.
_ROTULOS_TECNICO = {"insc": r"INSC", "mfin": r"FIN", "macad": r"ACAD", "findoc": r"FIN\.\s*DOC"}


def _etapas_sava(text: str) -> dict[str, EtapaFunil]:
    etapas: dict[str, EtapaFunil] = {}
    for chave, rotulo in _ROTULOS_SAVA.items():
        m = re.search(rf"^{rotulo}[ \t]*([^\n]*)\n?([^\n]*)", text, re.IGNORECASE | re.MULTILINE)
        if not m:
            continue
        etapa = _etapa_dos_tokens(m.group(1)) if m.group(1).strip() else _etapa_dos_tokens(m.group(2))
        if etapa:
            etapas[chave] = etapa
    return etapas


def _etapas_tecnico(text: str) -> dict[str, EtapaFunil]:
    etapas: dict[str, EtapaFunil] = {}
    for chave, rotulo in _ROTULOS_TECNICO.items():
        m = re.search(rf"([^\n]+)\n^{rotulo}[ \t]*$", text, re.MULTILINE)
        if m:
            etapa = _etapa_dos_tokens(m.group(1))
            if etapa:
                etapas[chave] = etapa
    return etapas


def parse_funil_captacao_text(text: str, nome_arquivo: str) -> FunilResult:
    values = _filter_values(text)
    academic_period = _academic_period(values, nome_arquivo)

    is_tecnico = re.search(r"cursos\s+t.cnicos", text, re.IGNORECASE) is not None
    goal_group = "tecnico_presencial" if is_tecnico else _detect_graduacao_modalidade(values[2], nome_arquivo)

    if is_tecnico:
        # Layout diferente: os numeros vem ANTES do rotulo da etapa, e a
        # etapa financeira se chama "FIN" (nao "M.FIN"). "FIN" sozinho na
        # linha (nao "FIN. DOC", que tambem comeca com FIN).
        fin_match = re.search(r"([^\n]+)\n^FIN[ \t]*$", text, re.MULTILINE)
        if not fin_match:
            raise ValueError(f"Nao encontrei a linha FIN (tecnico) em {nome_arquivo}")
        tokens = [t for t in fin_match.group(1).split() if not t.endswith("%") and t != "-"]
        if len(tokens) < 3:
            raise ValueError(f"Linha FIN com poucos numeros em {nome_arquivo}: {tokens}")
        values = [_to_number(t) for t in tokens]
        aa, meta, atual = values[:3]
        cycle_target = values[-2] if len(values) >= 6 else None
    else:
        mfin_match = re.search(r"^M\.FIN\s+([^\n]+)", text, re.IGNORECASE | re.MULTILINE)
        if not mfin_match:
            raise ValueError(f"Nao encontrei a linha M.FIN em {nome_arquivo}")
        row_tokens = [t for t in mfin_match.group(1).split() if not t.endswith("%") and t != "-"]
        if len(row_tokens) < 3:
            raise ValueError(f"Linha M.FIN com poucos numeros em {nome_arquivo}: {row_tokens}")
        aa, meta, atual = (_to_number(t) for t in row_tokens[:3])
        cycle_target = _to_number(row_tokens[-2]) if len(row_tokens) >= 6 else None

    if aa is None or meta is None or atual is None:
        raise ValueError(f"Nao consegui converter os numeros da linha financeira em {nome_arquivo}")

    return FunilResult(
        academic_period=academic_period,
        goal_group=goal_group,
        aa_to_date=aa,
        target_to_date=meta,
        actual_to_date=atual,
        cycle_target=cycle_target,
        etapas=_etapas_tecnico(text) if is_tecnico else _etapas_sava(text),
    )


def parse_funil_captacao(pdf_path: str | Path) -> FunilResult:
    return parse_funil_captacao_text(_full_text(pdf_path), str(pdf_path))


@dataclass
class RankingResult:
    academic_period: str
    bu: str
    our_rank: int | None
    our_aa: float | None
    our_meta: float | None
    our_real: float | None
    market_aa: float | None
    market_meta: float | None
    market_real: float | None
    avisos: list[str] = field(default_factory=list)


def _bu_do_ranking(raw_value: str, nome_arquivo: str) -> str:
    modalidade = raw_value.lower()
    if "digital" in modalidade:
        return "bu_digital"
    if "presencial" in modalidade:
        return "bu_presencial"
    # Filtro ambiguo ("Multiple selections") -- cai pro nome do arquivo, se ele for claro.
    nome = Path(nome_arquivo).name.lower()
    achados = set()
    if re.search(_DIG, nome):
        achados.add("bu_digital")
    if "presencial" in nome or re.search(_PRES_SOZINHO, nome):
        achados.add("bu_presencial")
    return _unico(achados, nome_arquivo, f"a BU (filtro '{raw_value}')")


def parse_ranking_unidades_text(text: str, nome_arquivo: str) -> RankingResult:
    values = _filter_values(text)
    academic_period = _academic_period(values, nome_arquivo)
    bu = _bu_do_ranking(values[2], nome_arquivo)
    avisos: list[str] = []

    # Linha da nossa unidade: UNIDADE RKN AA D-7 REAL VAR-D7 META %ATING-AA ...
    our_match = re.search(
        rf"\n\W*{re.escape(EXPECTED_CAMPUS)}\s+(\d+)\s+({NUM})\s+({NUM})\s+({NUM})\s+{NUM}\s+({NUM})",
        text,
        re.IGNORECASE,
    )
    our_rank = our_aa = our_real = our_meta = None
    if our_match:
        our_rank = int(our_match.group(1))
        our_aa = _to_number(our_match.group(2))
        our_real = _to_number(our_match.group(4))
        our_meta = _to_number(our_match.group(5))
    else:
        avisos.append(f"a linha '{EXPECTED_CAMPUS}' nao apareceu no relatorio; nossa posicao fica em branco")

    # Linha Total: AA D-7 REAL VAR-D7 META %ATING-AA ... (VAR-D7 vem como numero, sem %)
    total_match = re.search(rf"\nTotal\s+({NUM})\s+({NUM})\s+({NUM})\s+{NUM}\s+({NUM})", text, re.IGNORECASE)
    if not total_match:
        raise ValueError(f"Nao encontrei a linha Total em {nome_arquivo}")

    return RankingResult(
        academic_period=academic_period,
        bu=bu,
        our_rank=our_rank,
        our_aa=our_aa,
        our_meta=our_meta,
        our_real=our_real,
        market_aa=_to_number(total_match.group(1)),
        market_meta=_to_number(total_match.group(4)),
        market_real=_to_number(total_match.group(3)),
        avisos=avisos,
    )


def parse_ranking_unidades(pdf_path: str | Path) -> RankingResult:
    return parse_ranking_unidades_text(_full_text(pdf_path), str(pdf_path))


# ---------------------------------------------------------------------------
# Tabelas inteiras (Relatorio Semanal): ranking de todas as unidades e
# funil do tecnico por curso.
#
# No texto extraido as celulas vazias somem ("10 4 4 0" no lugar de
# "10 - 4 4 0 -"), entao aqui a leitura e pela POSICAO das palavras: as
# colunas saem das linhas completas e cada numero vai para a coluna mais
# proxima na horizontal.
# ---------------------------------------------------------------------------

_TOKEN_NUM = re.compile(r"^-?(?:[\d.,]+%?|\(Blank\))$")


def _num_celula(raw: str | None) -> float | None:
    if raw is None:
        return None
    return _to_number(raw.rstrip("%"))


def _linhas_de_palavras(words: list[dict], tolerancia: float = 3.0) -> list[list[dict]]:
    """Agrupa as palavras (pdfplumber.extract_words) em linhas, de cima para baixo."""
    linhas: list[list[dict]] = []
    for w in sorted(words, key=lambda w: (w["top"], w["x0"])):
        if linhas and abs(linhas[-1][0]["top"] - w["top"]) <= tolerancia:
            linhas[-1].append(w)
        else:
            linhas.append([w])
    return [sorted(ln, key=lambda w: w["x0"]) for ln in linhas]


def _texto(linha: list[dict]) -> str:
    return " ".join(w["text"] for w in linha)


def _separar_nome(linha: list[dict]) -> tuple[str, list[dict]]:
    """Nome (palavras antes do 1o numero, sem icones) e as palavras numericas."""
    i = next((k for k, w in enumerate(linha) if _TOKEN_NUM.match(w["text"])), len(linha))
    partes = [w["text"] for w in linha[:i]]
    # Icone de subiu/desceu antes do nome (caractere sem letra/numero).
    while partes and not re.search(r"\w", partes[0]):
        partes.pop(0)
    nome = " ".join(partes).strip()
    return nome, [w for w in linha[i:] if _TOKEN_NUM.match(w["text"])]


def _colunas_do_cabecalho(linha: list[dict], ncols: int, folga: float = 15.0) -> list[float] | None:
    """Borda direita de cada titulo de coluna do cabecalho, sem o 1o (o do nome).
    Palavras do mesmo titulo ("% ATING META D-7") ficam a menos de `folga` uma
    da outra. None se nao der exatamente `ncols` titulos."""
    grupos: list[list[dict]] = []
    for w in sorted(linha, key=lambda w: w["x0"]):
        if grupos and w["x0"] - grupos[-1][-1]["x1"] <= folga:
            grupos[-1].append(w)
        else:
            grupos.append([w])
    bordas = [g[-1]["x1"] for g in grupos[1:]]
    return bordas if len(bordas) == ncols else None


def _ler_tabela(linhas: list[list[dict]], ncols: int,
                cabecalho: list[float] | None = None) -> list[tuple[str, list[str | None]]]:
    """Linhas da tabela como (nome, celulas). As colunas vem das linhas com
    todas as `ncols` celulas; nas outras, cada numero vai para a coluna mais
    proxima (pela borda direita: numeros sao alinhados a direita).
    Sem nenhuma linha completa (ex.: periodo novo, sem META em nenhuma
    unidade), as colunas vem do `cabecalho` (ver _colunas_do_cabecalho)."""
    partes = [_separar_nome(ln) for ln in linhas]
    completas = [nums for _, nums in partes if len(nums) == ncols]
    if completas:
        centros = [sum(n[i]["x1"] for n in completas) / len(completas) for i in range(ncols)]
    elif cabecalho is not None and len(cabecalho) == ncols:
        centros = list(cabecalho)
    else:
        raise ValueError("nenhuma linha completa para achar as colunas")
    saida: list[tuple[str, list[str | None]]] = []
    for nome, nums in partes:
        if not nome and not nums:
            continue
        if not nums:
            # Nome quebrado em duas linhas: o pedaco de baixo completa o de cima.
            if saida:
                saida[-1] = (f"{saida[-1][0]} {nome}".strip(), saida[-1][1])
            continue
        celulas: list[str | None] = [None] * ncols
        for w in nums:
            col = min(range(ncols), key=lambda i: abs(centros[i] - w["x1"]))
            celulas[col] = w["text"]
        saida.append((nome, celulas))
    return saida


RANKING_COLUNAS = ("rkn", "aa", "d7", "real", "var_d7", "meta", "pct_aa", "pct_meta_d7", "pct_meta", "pp")


def parse_ranking_tabela_words(words: list[dict], nome_arquivo: str) -> dict:
    """Tabela "MAT FIN X UNIDADE" inteira: {"rows": [...], "total": {...}},
    na ordem do PDF (por % de atingimento da meta)."""
    linhas = _linhas_de_palavras(words)
    ini = next((i for i, ln in enumerate(linhas)
                if {"UNIDADE", "RKN"} <= {w["text"].upper() for w in ln}), None)
    if ini is None:
        raise ValueError(f"Nao encontrei o cabecalho da tabela do ranking em {nome_arquivo}")
    corpo: list[list[dict]] = []
    for ln in linhas[ini + 1:]:
        corpo.append(ln)
        if _texto(ln).strip().lower().startswith("total"):
            break
    else:
        raise ValueError(f"Nao encontrei a linha Total do ranking em {nome_arquivo}")

    rows: list[dict] = []
    total: dict | None = None
    cabecalho = _colunas_do_cabecalho(linhas[ini], len(RANKING_COLUNAS))
    for nome, celulas in _ler_tabela(corpo, len(RANKING_COLUNAS), cabecalho):
        valores = {c: _num_celula(v) for c, v in zip(RANKING_COLUNAS, celulas)}
        if nome.lower() == "total":
            valores.pop("rkn")
            total = valores
        else:
            rkn = valores["rkn"]
            rows.append({"unidade": nome, **valores, "rkn": int(rkn) if rkn is not None else None})
    if not rows or total is None:
        raise ValueError(f"Tabela do ranking vazia em {nome_arquivo}")
    return {"rows": rows, "total": total}


def parse_tecnico_cursos_words(words: list[dict], nome_arquivo: str) -> list[dict]:
    """Tabela "Curso" do funil tecnico: INSC / M. FIN / M. FIN DOC / M. ACAD atuais."""
    linhas = _linhas_de_palavras(words)
    ini = next((i for i, ln in enumerate(linhas)
                if ln and ln[0]["text"].upper() == "CURSO" and "INSC" in _texto(ln).upper()), None)
    if ini is None:
        return []
    corpo: list[list[dict]] = []
    for ln in linhas[ini + 1:]:
        if ln and ln[0]["text"].lower() == "campus":
            break
        corpo.append(ln)
    cursos = []
    for nome, c in _ler_tabela(corpo, 8):
        cursos.append({"curso": nome, "insc": _num_celula(c[0]), "fin": _num_celula(c[2]),
                       "fin_doc": _num_celula(c[4]), "acad": _num_celula(c[6])})
    return cursos


def _palavras(pdf_path: str | Path) -> list[dict]:
    import pdfplumber

    with pdfplumber.open(pdf_path) as pdf:
        return pdf.pages[0].extract_words(keep_blank_chars=False, use_text_flow=False)


def parse_ranking_tabela(pdf_path: str | Path) -> dict:
    return parse_ranking_tabela_words(_palavras(pdf_path), str(pdf_path))


def parse_tecnico_cursos(pdf_path: str | Path) -> list[dict]:
    return parse_tecnico_cursos_words(_palavras(pdf_path), str(pdf_path))
