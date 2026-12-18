"""Testes do parsing dos PDFs do Power BI, em cima de texto ja extraido.

Rodar: npm run test:py   (ou: python -m unittest discover -s scripts -p "test_*.py")

Os textos abaixo imitam o que o pdfplumber extrai dos relatorios reais. Se o
layout do Power BI mudar, confira com scripts/conferir_pdfs.py e ajuste aqui.
"""
from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from parse_bi_pdf import (  # noqa: E402
    FILTER_ICON,
    FUNIL_BU_PRESENCIAL,
    _to_number,
    parse_funil_captacao_text,
    parse_ranking_tabela_words,
    parse_ranking_unidades_text,
    parse_tecnico_cursos_words,
)

I = FILTER_ICON


def funil(modalidade: str, mfin: str = "M.FIN 1.234 1.500 1.100 73% 89%") -> str:
    return f"Funil de Captacao - Sava\nAll{I} 2027.1{I} {modalidade}{I} Todos{I}\nINSC 10 20 30\n{mfin}\n"


class ToNumber(unittest.TestCase):
    def test_formatos(self):
        self.assertEqual(_to_number("1.234"), 1234)
        self.assertEqual(_to_number("12,5"), 12.5)
        # Ranking sai em en-US: virgula de milhar, ponto decimal.
        self.assertEqual(_to_number("1,349"), 1349)
        self.assertEqual(_to_number("12,345,678"), 12345678)
        self.assertEqual(_to_number("112.0"), 112.0)
        self.assertEqual(_to_number("1,234.5"), 1234.5)
        self.assertEqual(_to_number("1.234,5"), 1234.5)
        self.assertEqual(_to_number("0,125"), 0.125)
        self.assertEqual(_to_number("358"), 358)
        self.assertEqual(_to_number("(Blank)"), 0)
        self.assertIsNone(_to_number(""))
        self.assertIsNone(_to_number("abc"))


class Funil(unittest.TestCase):
    def test_modalidade_pelo_filtro(self):
        r = parse_funil_captacao_text(funil("AO VIVO"), "x.pdf")
        self.assertEqual((r.academic_period, r.goal_group), ("2027.1", "graduacao_aovivo"))
        self.assertEqual((r.aa_to_date, r.target_to_date, r.actual_to_date), (1234, 1500, 1100))
        self.assertEqual(parse_funil_captacao_text(funil("Presencial (BU) + Se\ufffd"), "x.pdf").goal_group,
                         "graduacao_semipresencial")
        self.assertEqual(parse_funil_captacao_text(funil("AO VIVO"), "x.pdf").goal_group, "graduacao_aovivo")
        self.assertEqual(parse_funil_captacao_text(funil("BU DIGITAL"), "x.pdf").goal_group, "graduacao_ead")

    def test_bu_presencial_inteira_pelo_conteudo(self):
        # Filtro PRESENCIAL = BU Presencial inteira, qualquer que seja o nome
        # (o "Met. Pres" real vem com "Multiple selections").
        for nome in ("Funil Sava - BU PRES 27.1.pdf", "Funil Sava - Met. Pres.pdf", "x.pdf"):
            with self.subTest(nome=nome):
                self.assertEqual(parse_funil_captacao_text(funil("PRESENCIAL"), nome).goal_group, FUNIL_BU_PRESENCIAL)

    def test_blank_vira_zero(self):
        r = parse_funil_captacao_text(funil("AO VIVO", "M.FIN 10 (Blank) 5"), "x.pdf")
        self.assertEqual(r.target_to_date, 0)

    def test_filtro_ambiguo_usa_nome_do_arquivo(self):
        texto = funil("Multiple selections")
        casos = {
            "Funil Sava - Met. Semipresencial.pdf": "graduacao_semipresencial",
            "Funil Sava - Met. Semi-Presencial.pdf": "graduacao_semipresencial",
            "Funil Sava - Met. Pres.pdf": "graduacao_presencial",
            "Funil Sava - Met. Ao Vivo.pdf": "graduacao_aovivo",
            "Funil Sava - BU Digital.pdf": "graduacao_ead",
            "Funil Sava - BU DIG 27.1.pdf": "graduacao_ead",
        }
        for nome, esperado in casos.items():
            with self.subTest(nome=nome):
                self.assertEqual(parse_funil_captacao_text(texto, nome).goal_group, esperado)

    def test_nome_com_varias_modalidades_e_erro(self):
        with self.assertRaisesRegex(ValueError, "ambiguo"):
            parse_funil_captacao_text(funil("Multiple selections"), "Funil Sava - Met. Pres-Semi-Ao Vivo-BU Digital.pdf")

    def test_pasta_nao_influencia(self):
        caminho = str(Path("C:/Relatorios Digital/Funil Sava - Met. Pres.pdf"))
        self.assertEqual(parse_funil_captacao_text(funil("Multiple selections"), caminho).goal_group,
                         "graduacao_presencial")

    def test_tecnico(self):
        texto = f"Funil de Captacao - Cursos Tecnicos\nAll{I} 2027.1{I} PRESENCIAL{I}\n120 150 - 98 80%\nFIN\nFIN. DOC\n"
        r = parse_funil_captacao_text(texto, "x.pdf")
        self.assertEqual(r.goal_group, "tecnico_presencial")
        self.assertEqual((r.aa_to_date, r.target_to_date, r.actual_to_date), (120, 150, 98))

    def test_etapas_sava(self):
        # Trecho real do "Funil Sava - Met. Pres" de 09/12/2026 (INSC com os
        # numeros na linha de baixo; M.FIN e M. ACAD na mesma linha).
        texto = (f"Funil de Captacao - Sava\nAll{I} 2027.1{I} Multiple selections{I}\n"
                 "INSC\n2,173 2,819 3,281 116% 151% 3,224 2,956 3,281 111% 102%\n"
                 "CLAS\n2,099 2,609 3,045 117% 145% 97% 93% 93% 3,134 2,747 3,045 111% 97%\n"
                 "M.FIN 48 90 66 73% 138% 2% 3% 2% 537 138 66 48% 12%\n"
                 "M. ACAD 0 0 0 0% 0% 0% 0% 0% 507 0 0 0% 0%\n")
        e = parse_funil_captacao_text(texto, "Funil Sava - Met. Pres.pdf").etapas
        self.assertEqual((e["insc"].aa, e["insc"].meta, e["insc"].atual), (2173, 2819, 3281))
        self.assertEqual((e["insc"].aa_final, e["insc"].meta_final), (3224, 2956))
        self.assertEqual((e["mfin"].atual, e["mfin"].meta_final), (66, 138))
        self.assertEqual((e["macad"].aa_final, e["macad"].meta_final), (507, 0))

    def test_etapas_tecnico(self):
        texto = (f"Cursos Tecnicos - Funil de Captacao\nAll{I} 2027.1{I} All{I}\n"
                 "96 76 59 78% 61% - - 260 248 59 24% 23%\nINSC\n"
                 "29 27 19 71% 66% 35% 32% 88 91 19 21% 22%\nFIN\n"
                 "6 2 12 631% 200% 7% 63% 82 88 12 14% 15%\nFIN. DOC\n"
                 "0 0 0 0% 0% 0% 0% 70 75 0 0% 0%\nACAD\n")
        e = parse_funil_captacao_text(texto, "x.pdf").etapas
        self.assertEqual((e["insc"].atual, e["insc"].meta_final), (59, 248))
        self.assertEqual((e["mfin"].aa, e["mfin"].meta, e["mfin"].atual), (29, 27, 19))
        self.assertEqual((e["macad"].atual, e["macad"].meta_final), (0, 75))
        self.assertEqual((e["findoc"].aa, e["findoc"].meta, e["findoc"].atual, e["findoc"].meta_final), (6, 2, 12, 88))

    def test_periodo_invalido(self):
        with self.assertRaisesRegex(ValueError, "Periodo"):
            parse_funil_captacao_text(f"All{I} 2027{I} PRESENCIAL{I}\nM.FIN 1 2 3\n", "x.pdf")


def ranking(modalidade: str, com_nossa_linha: bool = True) -> str:
    nossa = "\nR9 - TAQUARA 7 1.000 900 950 50 1.200 95%" if com_nossa_linha else ""
    return f"Ranking Unidades\nAll{I} 2027.1{I} {modalidade}{I}{nossa}\nOUTRA 1 10 10 10 0 10 100%\nTotal 50.000 45.000 48.000 3.000 60.000 96%\n"


class Ranking(unittest.TestCase):
    def test_linhas(self):
        r = parse_ranking_unidades_text(ranking("BU PRESENCIAL"), "x.pdf")
        self.assertEqual(r.bu, "bu_presencial")
        self.assertEqual((r.our_rank, r.our_aa, r.our_real, r.our_meta), (7, 1000, 950, 1200))
        self.assertEqual((r.market_aa, r.market_real, r.market_meta), (50000, 48000, 60000))
        self.assertEqual(r.avisos, [])

    def test_formato_en_us_do_power_bi(self):
        # Linhas reais do relatorio de 07/12/2026 (virgula de milhar).
        texto = (f"Ranking Unidades\nAll{I} 2027.1{I} BU PRESENCIAL{I}\n"
                 " R9 - TAQUARA 4 125 98 140 42 358 112.0% 32.9% 39.1% 6.1\n"
                 "Total 1,205 980 1,349 369 2,688 112.0% 45.9% 50.2% 4.3\n")
        r = parse_ranking_unidades_text(texto, "x.pdf")
        self.assertEqual((r.our_rank, r.our_aa, r.our_real, r.our_meta), (4, 125, 140, 358))
        self.assertEqual((r.market_aa, r.market_real, r.market_meta), (1205, 1349, 2688))

    def test_sem_nossa_unidade_avisa(self):
        r = parse_ranking_unidades_text(ranking("BU DIGITAL", com_nossa_linha=False), "x.pdf")
        self.assertIsNone(r.our_rank)
        self.assertEqual(len(r.avisos), 1)

    def test_filtro_ambiguo(self):
        texto = ranking("Multiple selections")
        self.assertEqual(parse_ranking_unidades_text(texto, "Ranking Unidades BU Digital.pdf").bu, "bu_digital")
        self.assertEqual(parse_ranking_unidades_text(texto, "Rankings - BU DIG 27.1.pdf").bu, "bu_digital")
        self.assertEqual(parse_ranking_unidades_text(texto, "Rankings - BU PRES 27.1.pdf").bu, "bu_presencial")
        self.assertEqual(parse_ranking_unidades_text(texto, "Ranking Unidades Presencial.pdf").bu, "bu_presencial")
        with self.assertRaises(ValueError):
            parse_ranking_unidades_text(texto, "Ranking Unidades.pdf")


class Arquivar(unittest.TestCase):
    def test_nome_repetido_ganha_sufixo(self):
        from run_daily_import import destino_livre

        with tempfile.TemporaryDirectory() as tmp:
            pasta = Path(tmp)
            self.assertEqual(destino_livre(pasta, "a.pdf").name, "a.pdf")
            (pasta / "a.pdf").touch()
            self.assertEqual(destino_livre(pasta, "a.pdf").name, "a_2.pdf")
            (pasta / "a_2.pdf").touch()
            self.assertEqual(destino_livre(pasta, "a.pdf").name, "a_3.pdf")


if __name__ == "__main__":
    unittest.main()


def palavras(linhas: list[tuple[float, list[tuple[float, str]]]]) -> list[dict]:
    """Palavras como o pdfplumber devolve: (top, [(x1, texto), ...]) por linha."""
    out = []
    for top, ws in linhas:
        for x1, txt in ws:
            out.append({"text": txt, "top": top, "x0": x1 - 5 * len(txt), "x1": x1})
    return out


COLS_RANKING = [300, 340, 380, 420, 460, 500, 550, 600, 650, 700]


def linha_ranking(top: float, nome: str, valores: list[str | None]) -> tuple[float, list[tuple[float, str]]]:
    ws, x = [], 30
    for p in nome.split():  # palavras do nome em sequencia, sem sobrepor
        x += 5 * len(p) + 4
        ws.append((x, p))
    ws += [(x, v) for x, v in zip(COLS_RANKING, valores) if v is not None]
    return top, ws


class TabelasInteiras(unittest.TestCase):
    def test_ranking_com_celula_vazia_e_nome_com_traco(self):
        w = palavras([
            (100, [(40, "UNIDADE"), (300, "RKN"), (340, "AA"), (700, "PP")]),
            linha_ranking(120, " R9 - TAQUARA", ["2", "164", "112", "131", "19", "133", "79.9%", "91.3%", "98.5%", "7.2"]),
            # Linha real do "Rankings DIGITAL" de 09/12: AA e META vazios.
            linha_ranking(130, "BARRA III - VARGEM PEQUENA", ["10", None, "4", "4", "0", None, "0.0%", "0.0%", "0.0%", "0.0"]),
            linha_ranking(140, "Total", [None, "1,332", "888", "1,012", "124", "1,098", "76.0%", "88.5%", "92.1%", "3.6"]),
            (160, [(40, "rodape"), (300, "99")]),
        ])
        t = parse_ranking_tabela_words(w, "x.pdf")
        self.assertEqual([r["unidade"] for r in t["rows"]], ["R9 - TAQUARA", "BARRA III - VARGEM PEQUENA"])
        r9, barra = t["rows"]
        self.assertEqual((r9["rkn"], r9["real"], r9["pct_meta"], r9["pp"]), (2, 131, 98.5, 7.2))
        self.assertEqual((barra["aa"], barra["d7"], barra["meta"], barra["pp"]), (None, 4, None, 0))
        self.assertEqual((t["total"]["aa"], t["total"]["meta"], t["total"]["pct_meta"]), (1332, 1098, 92.1))
        self.assertNotIn("rkn", t["total"])

    def test_ranking_sem_meta_em_nenhuma_linha_usa_o_cabecalho(self):
        # "Rankings - BU DIG 27.1" de 18/12: periodo novo, META vazia em todas
        # as linhas. Posicoes reais do PDF (borda direita de cada palavra).
        cab = [(64, 173, "UNIDADE"), (992, 1042, "RKN"), (1140, 1173, "AA"), (1308, 1349, "D-7"),
               (1496, 1554, "REAL"), (1681, 1728, "VAR"), (1734, 1776, "D-7"), (1902, 1967, "META"),
               (2051, 2072, "%"), (2079, 2151, "ATING"), (2158, 2192, "AA"), (2218, 2239, "%"),
               (2245, 2318, "ATING"), (2325, 2390, "META"), (2397, 2438, "D-7"), (2476, 2497, "%"),
               (2504, 2576, "ATING"), (2583, 2648, "META"), (2704, 2733, "PP")]
        w = [{"text": txt, "top": 100, "x0": x0, "x1": x1} for x0, x1, txt in cab] + palavras([
            (120, [(110, "R9"), (120, "-"), (170, "TAQUARA"), (1043, "4"), (1169, "19"), (1335, "3"), (1538, "14"),
                   (1741, "11"), (2153, "73.7%"), (2353, "0.0%"), (2588, "0.0%"), (2734, "0.0")]),
            (130, [(60, "Total"), (1177, "163"), (1342, "55"), (1546, "125"), (1742, "70"), (2156, "76.7%"),
                   (2355, "0.0%"), (2590, "0.0%"), (2736, "0.0")]),
        ])
        t = parse_ranking_tabela_words(w, "x.pdf")
        r9 = t["rows"][0]
        self.assertEqual((r9["unidade"], r9["rkn"], r9["aa"], r9["real"], r9["var_d7"], r9["meta"]),
                         ("R9 - TAQUARA", 4, 19, 14, 11, None))
        self.assertEqual((r9["pct_aa"], r9["pct_meta_d7"], r9["pct_meta"], r9["pp"]), (73.7, 0, 0, 0))
        self.assertEqual((t["total"]["aa"], t["total"]["real"], t["total"]["meta"], t["total"]["pct_aa"]),
                         (163, 125, None, 76.7))

    def test_cursos_do_tecnico(self):
        cols = [300, 340, 380, 420, 460, 500, 540, 580]
        w = palavras([
            (100, [(40, "CURSO"), (300, "INSC"), (340, "ATUAL")]),
            (110, [(40, "ENFERMAGEM")] + list(zip(cols, ["19", "60%", "7", "59%", "4", "1681%", "0", "0%"]))),
            (120, [(40, "ANALISES"), (70, "CLINICAS")] + list(zip(cols, ["8", "42%", "1", "31%", "1", "0%", "0", "0%"]))),
            (130, [(40, "Campus")]),
            (140, [(40, "ESCOLA")] + list(zip(cols, ["59", "78%", "19", "71%", "12", "631%", "0", "0%"]))),
        ])
        self.assertEqual(parse_tecnico_cursos_words(w, "x.pdf"), [
            {"curso": "ENFERMAGEM", "insc": 19, "fin": 7, "fin_doc": 4, "acad": 0},
            {"curso": "ANALISES CLINICAS", "insc": 8, "fin": 1, "fin_doc": 1, "acad": 0},
        ])
