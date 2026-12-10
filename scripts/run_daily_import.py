"""Roda todo dia (via Agendador de Tarefas do Windows): baixa do Outlook os
PDFs do Power BI que chegaram hoje (baixar_outlook.py), le os PDFs da pasta,
extrai os numeros, grava no Supabase e arquiva o que ja foi processado
(subpastas "processados" e "erros").

Uso:
    python run_daily_import.py                    # o dia de hoje
    python run_daily_import.py --data 2026-12-08  # recupera um dia que falhou

A saida de cada execucao fica em <pasta>/logs/AAAA-MM-DD.log.

Configuracao em scripts/.env (ver scripts/.env.example):
    RELATORIOS_BI_PASTA                          pasta onde os PDFs baixados do e-mail caem
    SUPABASE_URL                                 endereco do projeto
    SUPABASE_ANON_KEY + SUPABASE_INGEST_TOKEN    acesso restrito (ver supabase_writer.py)
"""
from __future__ import annotations

import datetime
import os
import shutil
import sys
import traceback
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from comum import console_seguro, destino_livre, pasta_importacao  # noqa: E402  (carrega o .env)

console_seguro()

from parse_bi_pdf import (  # noqa: E402
    FUNIL_BU_PRESENCIAL,
    parse_funil_captacao,
    parse_ranking_tabela,
    parse_ranking_unidades,
    parse_tecnico_cursos,
)
from supabase_writer import (  # noqa: E402
    write_funil_etapas,
    write_ranking_result,
    write_report_detail,
)

PASTA = pasta_importacao()
PROCESSADOS = PASTA / "processados"
ERROS = PASTA / "erros"


def _texto(pdf_path: Path) -> str:
    import pdfplumber

    with pdfplumber.open(pdf_path) as pdf:
        return "\n".join(p.extract_text() or "" for p in pdf.pages)


def _primeira_linha(pdf_path: Path) -> str:
    return _texto(pdf_path).split("\n", 1)[0]


def _glob_escape(nome: str) -> str:
    return "".join(f"[{c}]" if c in "[]*?" else c for c in nome)


def anterior_igual(pdf_path: Path, hoje: str, processados: Path | None = None) -> str | None:
    """Data (AAAA-MM-DD) do ultimo PDF de mesmo nome ja processado antes de `hoje`,
    se o texto for identico ao deste. O Power BI as vezes manda o e-mail sem ter
    atualizado o relatorio: os numeros "ate a data" (meta, AA) mudam todo dia, entao
    texto igual = relatorio parado. Gravar isso faria o dia anterior parecer zerado."""
    pasta = processados or PROCESSADOS
    stem = pdf_path.stem
    candidatos = []
    for f in pasta.glob(f"????-??-??_{_glob_escape(stem)}*.pdf"):
        data, _, resto = f.stem.partition("_")
        # "<nome>.pdf" ou "<nome>_2.pdf" (copia de destino_livre), nao outro relatorio.
        if data < hoje and (resto == stem or (resto.startswith(stem + "_") and resto[len(stem) + 1:].isdigit())):
            candidatos.append((data, f))
    if not candidatos:
        return None
    ultima = max(d for d, _ in candidatos)
    texto = _texto(pdf_path)
    for data, f in candidatos:
        if data == ultima and _texto(f) == texto:
            return data
    return None


def classificar(pdf_path: Path) -> str:
    titulo = _primeira_linha(pdf_path).lower()
    if "curva funil" in titulo:
        return "curva_funil"  # so grafico, nao da pra extrair
    if "funil de capta" in titulo:
        return "funil_captacao"
    if "ranking unidades" in titulo:
        return "ranking_unidades"
    return "desconhecido"


def arquivar(pdf_path: Path, pasta: Path, hoje: str) -> None:
    try:
        shutil.move(str(pdf_path), str(destino_livre(pasta, f"{hoje}_{pdf_path.name}")))
    except OSError as exc:
        # Nao derruba o lote: o PDF fica na pasta e entra de novo na proxima execucao.
        print(f"  AVISO       nao consegui mover {pdf_path.name} para {pasta.name}: {exc}")


def _gravar_detalhe(pdf_path: Path, avisos: list[str] | None, report: str, scope: str, periodo: str,
                    hoje: str, ler) -> None:
    """Tabela inteira para o Relatorio Semanal. Se falhar, o principal ja foi
    gravado: o PDF vai para "processados" e o aviso aparece no popup."""
    try:
        dados = ler()
        write_report_detail(report, scope, periodo, hoje, dados)
        n = len(dados.get("rows") or dados.get("cursos") or [])
        print(f"               tabela {report} gravada: {n} linha(s)")
    except Exception as exc:  # noqa: BLE001
        print(f"  AVISO       {pdf_path.name}: tabela {report} (Relatorio Semanal) nao gravada: {exc}")
        if avisos is not None:
            avisos.append(f"{pdf_path.name}: tabela {report} (Relatorio Semanal) nao gravada ({exc}).")


def processar_um(pdf_path: Path, hoje: str, avisos: list[str] | None = None) -> bool:
    """Processa um PDF. True se gravou dados no banco; False se foi ignorado.
    Problemas que nao invalidam o PDF (ex.: tabela do Relatorio Semanal) vao em `avisos`."""
    tipo = classificar(pdf_path)

    igual = anterior_igual(pdf_path, hoje) if tipo in ("funil_captacao", "ranking_unidades") else None
    if igual:
        dd = f"{igual[8:10]}/{igual[5:7]}"
        print(f"  REPETIDO    {pdf_path.name}: mesmos numeros do relatorio de {dd} (o Power BI nao atualizou); nao gravado.")
        if avisos is not None:
            avisos.append(f"{pdf_path.name}: veio igual ao de {dd}, o Power BI nao atualizou; nao gravei. "
                          f"Quando chegar o e-mail atualizado, rode: python scripts\\run_daily_import.py --data {hoje}")
        return False

    if tipo == "funil_captacao":
        resultado = parse_funil_captacao(pdf_path)
        if resultado.goal_group == FUNIL_BU_PRESENCIAL:
            # Reconhecido pelo filtro dentro do PDF, nao pelo assunto do e-mail.
            print(f"  IGNORADO    {pdf_path.name}: funil da BU Presencial inteira; o site soma Pres + Semi + Ao Vivo.")
            return False
        # Uma gravacao so (official_funnel_snapshots) para a Home e o Desempenho.
        # Se falhar, o erro sobe e o PDF vai para "erros".
        n = write_funil_etapas(resultado, hoje)
        print(f"  OK (funil)   {pdf_path.name}: {resultado.goal_group} periodo={resultado.academic_period} "
              f"M.FIN aa={resultado.aa_to_date} meta={resultado.target_to_date} atual={resultado.actual_to_date}; "
              f"{n} etapa(s) ({', '.join(resultado.etapas)})")
        if resultado.goal_group == "tecnico_presencial":
            _gravar_detalhe(pdf_path, avisos, "tecnico_cursos", "tecnico_presencial", resultado.academic_period,
                            hoje, lambda: {"cursos": parse_tecnico_cursos(pdf_path)})
    elif tipo == "ranking_unidades":
        resultado = parse_ranking_unidades(pdf_path)
        write_ranking_result(resultado, hoje)
        print(f"  OK (ranking) {pdf_path.name}: {resultado.bu} periodo={resultado.academic_period} "
              f"rank={resultado.our_rank} nosso_real={resultado.our_real} mercado_real={resultado.market_real}")
        for aviso in resultado.avisos:
            print(f"  AVISO       {pdf_path.name}: {aviso}")
        _gravar_detalhe(pdf_path, avisos, "ranking_unidades", resultado.bu, resultado.academic_period,
                        hoje, lambda: parse_ranking_tabela(pdf_path))
    elif tipo == "curva_funil":
        print(f"  IGNORADO    {pdf_path.name}: relatorio 'Curva Funil' e so grafico, nao tem dado pra extrair.")
        return False
    else:
        raise ValueError("Nao reconheci o tipo de relatorio (nao e Funil de Captacao nem Ranking Unidades).")
    return True


class _Tee:
    """Escreve no console e no arquivo de log ao mesmo tempo."""

    def __init__(self, *streams):
        self.streams = streams

    def write(self, texto):
        for s in self.streams:
            s.write(texto)
            s.flush()

    def flush(self):
        for s in self.streams:
            s.flush()


def _abrir_log(dia: str):
    """Guarda a saida em <pasta>/logs/AAAA-MM-DD.log: rodando pelo Agendador
    ninguem ve o console, e sem isso o motivo de uma falha se perde."""
    logs = PASTA / "logs"
    logs.mkdir(parents=True, exist_ok=True)
    arquivo = open(logs / f"{dia}.log", "a", encoding="utf-8")  # noqa: SIM115 (fica aberto ate o fim)
    arquivo.write(f"\n##### {datetime.datetime.now():%Y-%m-%d %H:%M:%S} #####\n")
    sys.stdout = _Tee(sys.__stdout__, arquivo)
    sys.stderr = _Tee(sys.__stderr__, arquivo)
    # Logs com mais de 60 dias saem.
    corte = (datetime.date.today() - datetime.timedelta(days=60)).isoformat()
    for velho in logs.glob("*.log"):
        if velho.stem < corte:
            velho.unlink(missing_ok=True)
    return logs / f"{dia}.log"


def avisar(problemas: list[str], log: Path | None) -> None:
    """Popup na tela dizendo o que deu errado, com a opcao de abrir o log.

    Roda num PowerShell a parte, pra importacao terminar sem esperar o clique.
    O texto vai por variavel de ambiente, sem passar por linha de comando.
    """
    import subprocess

    texto = "A importacao do Power BI teve problema:\n\n" + "\n".join(f"- {p}" for p in problemas)
    if log:
        texto += f"\n\nLog: {log}\n\nAbrir o log agora?"
    script = (
        "Add-Type -AssemblyName System.Windows.Forms;"
        "$b = if ($env:R9_AVISO_LOG) { 'YesNo' } else { 'OK' };"
        "$r = [System.Windows.Forms.MessageBox]::Show($env:R9_AVISO_TEXTO, 'R9 Hub - Importacao BI', $b, 'Warning');"
        "if ($r -eq 'Yes') { Start-Process notepad.exe -ArgumentList ('\"' + $env:R9_AVISO_LOG + '\"') }"
    )
    env = {**os.environ, "R9_AVISO_TEXTO": texto, "R9_AVISO_LOG": str(log or "")}
    try:
        subprocess.Popen(
            ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden",
             "-Command", script],
            env=env,
            creationflags=subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP,
        )
    except OSError as exc:
        print(f"  AVISO       nao consegui mostrar o aviso na tela: {exc}")


def _importar(dia: datetime.date) -> list[str]:
    """Faz a importacao do dia. Devolve a lista de problemas (vazia = tudo certo)."""
    hoje = dia.isoformat()
    problemas: list[str] = []

    PROCESSADOS.mkdir(parents=True, exist_ok=True)
    ERROS.mkdir(parents=True, exist_ok=True)

    # Antes de tudo, puxa do Outlook os PDFs do dia. Se o Outlook falhar
    # (depois de tentar de novo por alguns minutos), segue com o que ja
    # estiver na pasta (salvo a mao, por exemplo).
    try:
        from baixar_outlook import baixar

        baixar(PASTA, dia=dia)
    except Exception as exc:  # noqa: BLE001
        print(f"  AVISO       nao consegui baixar do Outlook ({exc!r}); sigo com o que ja esta na pasta.\n")
        traceback.print_exc()
        problemas.append(f"Nao consegui baixar os relatorios do Outlook ({exc}).")

    pdfs = sorted(PASTA.glob("*.pdf"))

    print(f"=== Importação diária · {hoje} · {len(pdfs)} PDF(s) em {PASTA} ===")

    falhas = gravados = 0
    for pdf_path in pdfs:
        try:
            if processar_um(pdf_path, hoje, problemas):
                gravados += 1
        except Exception as exc:  # noqa: BLE001
            falhas += 1
            print(f"  FALHOU      {pdf_path.name}: {exc}")
            traceback.print_exc()
            arquivar(pdf_path, ERROS, hoje)
            problemas.append(f"{pdf_path.name}: {exc} (foi para a pasta 'erros').")
        else:
            arquivar(pdf_path, PROCESSADOS, hoje)

    print(f"\nConcluído: {len(pdfs) - falhas} ok, {falhas} falha(s), {gravados} gravado(s) no banco.")
    if gravados == 0:
        problemas.append("Nenhum relatorio foi gravado no banco hoje.")
    return problemas


def main() -> None:
    import argparse

    parser = argparse.ArgumentParser(description="Importacao diaria dos PDFs do Power BI.")
    parser.add_argument("--data", type=datetime.date.fromisoformat,
                        help="recuperar um dia que falhou (AAAA-MM-DD): baixa os e-mails desse dia "
                             "e grava com essa data (padrao: hoje)")
    parser.add_argument("--sem-aviso", action="store_true", help="nao mostra o popup em caso de problema")
    args = parser.parse_args()
    dia = args.data or datetime.date.today()  # data local da maquina

    log = None
    try:
        log = _abrir_log(datetime.date.today().isoformat())
        problemas = _importar(dia)
    except Exception as exc:  # noqa: BLE001  (qualquer quebra inesperada tambem avisa)
        traceback.print_exc()
        problemas = [f"A importacao parou no meio: {exc!r}"]

    if problemas:
        print("\nPROBLEMAS:\n" + "\n".join(f"  - {p}" for p in problemas))
        if not args.sem_aviso:
            avisar(problemas, log)
        sys.exit(1)


if __name__ == "__main__":
    main()
