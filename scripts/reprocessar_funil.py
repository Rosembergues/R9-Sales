"""Reaproveita os PDFs ja arquivados em <pasta>/processados para preencher o
historico das etapas do funil (INSC / M.FIN / M.ACAD) da pagina de
Desempenho -- assim o D-7 funciona desde o primeiro dia.

So grava em official_funnel_snapshots (nao mexe nas metas nem no ranking).
A data de cada PDF vem do prefixo do nome ("2026-12-09_Funil Sava ...pdf"),
que e a data com que o import diario o gravou. Pode rodar mais de uma vez.

Uso:
    python scripts/reprocessar_funil.py            # grava
    python scripts/reprocessar_funil.py --simular  # so mostra o que leria
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(errors="replace")
    except Exception:  # noqa: BLE001
        pass

from run_daily_import import PROCESSADOS, classificar, ignorado_por_nome  # noqa: E402  (carrega o .env)
from parse_bi_pdf import parse_funil_captacao  # noqa: E402
from supabase_writer import write_funil_etapas  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--simular", action="store_true", help="nao grava, so lista")
    args = parser.parse_args()

    ok = falhas = 0
    for pdf in sorted(PROCESSADOS.glob("*.pdf")):
        m = re.match(r"(\d{4}-\d{2}-\d{2})_(.+)", pdf.name)
        if not m:
            continue
        dia, nome_original = m.groups()
        if ignorado_por_nome(Path(nome_original)) or classificar(pdf) != "funil_captacao":
            continue
        try:
            r = parse_funil_captacao(pdf)
            resumo = " ".join(f"{k}={v.atual:g}" for k, v in r.etapas.items())
            if not args.simular:
                write_funil_etapas(r, dia)
            print(f"  OK    {dia} {r.goal_group:26} {r.academic_period} {resumo}")
            ok += 1
        except Exception as exc:  # noqa: BLE001
            print(f"  FALHA {pdf.name}: {exc}")
            falhas += 1
    print(f"\n{ok} PDF(s) {'lidos' if args.simular else 'gravados'}, {falhas} falha(s).")
    sys.exit(1 if falhas else 0)


if __name__ == "__main__":
    main()
