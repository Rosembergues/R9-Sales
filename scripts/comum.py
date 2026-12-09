"""Pecas usadas por varios scripts da importacao do Power BI: o scripts/.env,
o console do Windows e as pastas. Importar este modulo ja carrega o .env."""
from __future__ import annotations

import os
import sys
from pathlib import Path


def carregar_env() -> None:
    """Le o scripts/.env (sem o python-dotenv instalado, vale so o ambiente)."""
    try:
        from dotenv import load_dotenv
    except ImportError:
        return
    load_dotenv(Path(__file__).parent / ".env")


def console_seguro() -> None:
    """Evita o script quebrar se alguma mensagem vier com caractere que o
    console do Windows (cp1252) nao sabe imprimir."""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(errors="replace")
        except Exception:  # noqa: BLE001
            pass


def pasta_importacao() -> Path:
    """Pasta onde os PDFs do dia ficam (RELATORIOS_BI_PASTA; padrao Downloads/RelatoriosBI)."""
    return Path(os.environ.get("RELATORIOS_BI_PASTA") or Path.home() / "Downloads" / "RelatoriosBI")


def destino_livre(pasta: Path, nome: str) -> Path:
    """Caminho em `pasta` que ainda nao existe: nome.pdf, nome_2.pdf, nome_3.pdf..."""
    destino = pasta / nome
    n = 2
    while destino.exists():
        destino = pasta / f"{Path(nome).stem}_{n}{Path(nome).suffix}"
        n += 1
    return destino


carregar_env()
