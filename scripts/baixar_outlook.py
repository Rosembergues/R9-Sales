"""Baixa do Outlook (classico, via COM) os PDFs do Power BI que chegaram
hoje na pasta de e-mail "Relatorios BI" e salva na pasta da importacao,
com o assunto do e-mail como nome do arquivo (ex.: "Funil Sava - Met. Pres.pdf").

Roda sozinho como primeiro passo do run_daily_import.py. Tambem da pra
rodar a mao:
    python baixar_outlook.py              # salva na pasta da importacao
    python baixar_outlook.py --listar     # so mostra o que salvaria
    python baixar_outlook.py --pasta C:\\teste

Configuracao opcional em scripts/.env:
    OUTLOOK_PASTA_BI   nome da pasta de e-mail (padrao: Relatórios BI)

Cada e-mail e salvo uma vez so: os ja salvos ficam anotados em
<pasta da importacao>/.outlook_salvos.json, porque a importacao tira os
PDFs da pasta depois de processar e, sem isso, eles voltariam a cada execucao.
"""
from __future__ import annotations

import argparse
import datetime
import json
import os
import re
import sys
from pathlib import Path

try:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).parent / ".env")
except ImportError:
    pass

PASTA_EMAIL_PADRAO = "Relatórios BI"
DIAS_NO_HISTORICO = 30


def _pasta_importacao() -> Path:
    return Path(os.environ.get("RELATORIOS_BI_PASTA") or Path.home() / "Downloads" / "RelatoriosBI")


def _nome_arquivo(assunto: str) -> str:
    nome = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "-", assunto).strip(" .")
    return (nome or "Relatorio BI") + ".pdf"


def _achar_pasta_email(ns, nome: str):
    alvo = nome.casefold()

    def procurar(pasta):
        for sub in pasta.Folders:
            if sub.Name.casefold() == alvo:
                return sub
            achou = procurar(sub)
            if achou is not None:
                return achou
        return None

    for conta in ns.Folders:
        achou = procurar(conta)
        if achou is not None:
            return achou
    raise RuntimeError(f"Nao achei a pasta '{nome}' no Outlook.")


def _ler_historico(arquivo: Path) -> dict[str, str]:
    try:
        return json.loads(arquivo.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _gravar_historico(arquivo: Path, historico: dict[str, str]) -> None:
    corte = (datetime.date.today() - datetime.timedelta(days=DIAS_NO_HISTORICO)).isoformat()
    recente = {k: v for k, v in historico.items() if v >= corte}
    arquivo.write_text(json.dumps(recente, indent=1), encoding="utf-8")


def _destino_livre(pasta: Path, nome: str) -> Path:
    destino = pasta / nome
    n = 2
    while destino.exists():
        destino = pasta / f"{Path(nome).stem}_{n}.pdf"
        n += 1
    return destino


def _emails_de_hoje(pasta_email, hoje: datetime.date) -> list:
    """(hora, e-mail) recebidos hoje, do mais novo pro mais antigo.

    Nao da pra confiar na ordem do Outlook: o Items.Sort as vezes devolve os
    e-mails novos no fim da lista. E o Restrict com data em texto e lido no
    formato do Windows (dd/mm em pt-BR). Por isso: um Restrict largo em
    formato fixo (DASL, em UTC) so pra nao varrer a pasta inteira, e o filtro
    do dia e a ordem feitos aqui.
    """
    itens = pasta_email.Items
    # Um dia de folga antes da meia-noite local cobre qualquer fuso (o DASL compara em UTC).
    desde = (datetime.datetime.combine(hoje, datetime.time()) - datetime.timedelta(days=1)).strftime("%Y-%m-%d %H:%M")
    try:
        itens = itens.Restrict(f"@SQL=\"urn:schemas:httpmail:datereceived\" >= '{desde}'")
    except Exception:  # noqa: BLE001  (sem o filtro, so fica mais lento)
        pass

    encontrados = []
    for email in itens:
        try:
            recebido = email.ReceivedTime
        except Exception:  # noqa: BLE001  (convites, relatorios de entrega etc.)
            continue
        # O Outlook entrega a hora local marcada como UTC; a data ja e a local.
        if recebido.date() == hoje:
            encontrados.append((recebido.replace(tzinfo=None), email))
    encontrados.sort(key=lambda par: par[0], reverse=True)
    return encontrados


def baixar(pasta: Path | None = None, listar: bool = False, dia: datetime.date | None = None,
           tentativas: int = 6, espera_s: int = 60) -> int:
    """Salva os PDFs do dia (padrao: hoje) ainda nao salvos. Devolve quantos salvou (ou salvaria).

    Tenta de novo, com `espera_s` entre as tentativas, se o Outlook der erro ou
    se nao aparecer nenhum e-mail do dia: quando o computador acorda da
    suspensao, a tarefa dispara na hora e o Outlook ainda esta reconectando
    ao Exchange (foi o que derrubou a importacao de 08/12/2026).
    """
    import time

    for tentativa in range(1, tentativas + 1):
        ultima = tentativa == tentativas
        try:
            salvos, achados = _baixar_uma_vez(pasta, listar, dia or datetime.date.today())
        except Exception as exc:  # noqa: BLE001
            if ultima:
                raise
            print(f"  AVISO       Outlook falhou na tentativa {tentativa}/{tentativas} ({exc}); "
                  f"tento de novo em {espera_s}s.")
        else:
            if achados or ultima:
                return salvos
            print(f"  AVISO       nenhum e-mail do dia na tentativa {tentativa}/{tentativas}; "
                  f"o Outlook pode estar sincronizando, tento de novo em {espera_s}s.")
        time.sleep(espera_s)
    return 0


def _baixar_uma_vez(pasta: Path | None, listar: bool, hoje: datetime.date) -> tuple[int, int]:
    """(salvos, e-mails do dia encontrados)."""
    import pythoncom
    import win32com.client

    pasta = pasta or _pasta_importacao()
    pasta.mkdir(parents=True, exist_ok=True)
    arquivo_hist = pasta / ".outlook_salvos.json"
    historico = _ler_historico(arquivo_hist)

    pythoncom.CoInitialize()
    try:
        ns = win32com.client.Dispatch("Outlook.Application").GetNamespace("MAPI")
        pasta_email = _achar_pasta_email(ns, os.environ.get("OUTLOOK_PASTA_BI") or PASTA_EMAIL_PADRAO)

        print(f"--- Outlook: '{pasta_email.Name}' ({hoje.strftime('%d/%m/%Y')}) -> {pasta} ---")
        salvos = 0
        assuntos_vistos: set[str] = set()
        emails = _emails_de_hoje(pasta_email, hoje)
        for recebido, email in emails:
            assunto = (email.Subject or "").strip()
            # Se o mesmo relatorio veio duas vezes hoje, fica so o mais novo.
            if assunto.casefold() in assuntos_vistos:
                continue
            assuntos_vistos.add(assunto.casefold())

            pdfs = [email.Attachments.Item(i + 1) for i in range(email.Attachments.Count)
                    if str(email.Attachments.Item(i + 1).FileName).lower().endswith(".pdf")]
            if not pdfs:
                print(f"  SEM PDF     {assunto}")
                continue
            if email.EntryID in historico:
                print(f"  JA SALVO    {assunto}")
                continue

            for n, anexo in enumerate(pdfs, start=1):
                nome = _nome_arquivo(assunto if n == 1 else f"{assunto} ({n})")
                if listar:
                    print(f"  SALVARIA    {nome}  (anexo: {anexo.FileName})")
                    continue
                destino = _destino_livre(pasta, nome)
                # Grava com outra extensao e so depois renomeia, pra importacao
                # nunca pegar um PDF pela metade.
                temporario = destino.with_suffix(".pdf.baixando")
                anexo.SaveAsFile(str(temporario))
                temporario.replace(destino)
                print(f"  SALVO       {destino.name}")
            salvos += 1
            if not listar:
                historico[email.EntryID] = hoje.isoformat()
                _gravar_historico(arquivo_hist, historico)

        print(f"--- {salvos} relatorio(s) {'a salvar' if listar else 'salvo(s)'} do Outlook ---\n")
        return salvos, len(emails)
    finally:
        pythoncom.CoUninitialize()


def main() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(errors="replace")
        except Exception:  # noqa: BLE001
            pass
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--pasta", type=Path, help="onde salvar (padrao: RELATORIOS_BI_PASTA)")
    parser.add_argument("--listar", action="store_true", help="so mostra, nao salva")
    parser.add_argument("--data", type=datetime.date.fromisoformat, help="dia dos e-mails, AAAA-MM-DD (padrao: hoje)")
    args = parser.parse_args()
    baixar(args.pasta, args.listar, args.data, tentativas=1)


if __name__ == "__main__":
    main()
