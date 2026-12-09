"""Confere o parsing de PDFs do Power BI SEM gravar nada no banco.

Uso:
    python scripts/conferir_pdfs.py [pasta]

Sem pasta, usa RELATORIOS_BI_PASTA do scripts/.env (ou Downloads/RelatoriosBI).
Mostra tudo o que a importacao diaria gravaria de cada PDF: o M.FIN, as etapas
do funil (Desempenho), o ranking e as tabelas inteiras (Relatorio Semanal).
Util para testar um relatorio novo ou um layout que mudou.
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from parse_bi_pdf import (  # noqa: E402
    FUNIL_BU_PRESENCIAL,
    parse_funil_captacao,
    parse_ranking_tabela,
    parse_ranking_unidades,
    parse_tecnico_cursos,
)
from run_daily_import import PASTA, classificar  # noqa: E402  (carrega o .env)


def _conferir(pdf: Path) -> None:
    tipo = classificar(pdf)
    if tipo == "funil_captacao":
        r = parse_funil_captacao(pdf)
        if r.goal_group == FUNIL_BU_PRESENCIAL:
            print(f"--   {pdf.name}: funil da BU Presencial inteira (ignorado; o site soma as metodologias)")
            return
        print(f"OK   {pdf.name}: funil {r.goal_group} {r.academic_period} "
              f"M.FIN aa={r.aa_to_date:g} meta={r.target_to_date:g} atual={r.actual_to_date:g} final={r.cycle_target}")
        for etapa, e in r.etapas.items():
            print(f"       etapa {etapa:6} aa={e.aa:g} meta={e.meta:g} atual={e.atual:g} "
                  f"aa_final={e.aa_final} meta_final={e.meta_final}")
        if r.goal_group == "tecnico_presencial":
            cursos = parse_tecnico_cursos(pdf)
            print(f"       cursos do tecnico: {len(cursos)} linha(s)")
    elif tipo == "ranking_unidades":
        r = parse_ranking_unidades(pdf)
        print(f"OK   {pdf.name}: ranking {r.bu} {r.academic_period} rank={r.our_rank} "
              f"nosso_real={r.our_real} mercado_real={r.market_real}")
        for aviso in r.avisos:
            print(f"       AVISO {aviso}")
        tabela = parse_ranking_tabela(pdf)
        print(f"       tabela inteira: {len(tabela['rows'])} unidade(s) + Total")
    else:
        print(f"--   {pdf.name}: {tipo}")


def main() -> None:
    pasta = Path(sys.argv[1]) if len(sys.argv) > 1 else PASTA
    pdfs = sorted(pasta.glob("*.pdf"))
    print(f"=== {len(pdfs)} PDF(s) em {pasta} ===")
    for pdf in pdfs:
        try:
            _conferir(pdf)
        except Exception as exc:  # noqa: BLE001
            print(f"FAIL {pdf.name}: {exc}")


if __name__ == "__main__":
    main()
