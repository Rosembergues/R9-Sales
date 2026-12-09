"""Grava os resultados do parsing no Supabase pela API REST (HTTPS, porta
443) -- a rede local bloqueia as portas de banco 5432/6543.

Acesso (ver scripts/.env.example): SUPABASE_ANON_KEY + SUPABASE_INGEST_TOKEN.
O script chama as funcoes ingest_* do banco (supabase/automacao-token-importacao.sql,
desempenho-funil.sql e relatorio-semanal-sistema.sql), que conferem o token e so
gravam onde a importacao precisa. Se este computador for comprometido, o estrago
possivel e inserir linhas nessas tabelas -- nada mais.

Para o Ranking a resposta ja diz se o gatilho do banco conseguiu mesclar a
linha (processed / process_error); se nao conseguiu, levanta erro para o PDF
ir para a pasta de erros.
"""
from __future__ import annotations

import os

import requests

from parse_bi_pdf import ETAPAS, FunilResult, RankingResult

TIMEOUT = 20


def _base_url() -> str:
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    if not url:
        raise RuntimeError("SUPABASE_URL nao configurada (ver scripts/.env.example)")
    return url + "/rest/v1"


def _headers() -> dict:
    key = os.environ.get("SUPABASE_ANON_KEY", "")
    if not key or not os.environ.get("SUPABASE_INGEST_TOKEN"):
        raise RuntimeError("Configure SUPABASE_ANON_KEY e SUPABASE_INGEST_TOKEN em scripts/.env (ver .env.example)")
    headers = {"apikey": key, "Content-Type": "application/json"}
    # Chaves antigas (JWT, "eyJ...") tambem vao no Authorization. As novas
    # (sb_publishable_...) nao sao JWT: vao so no apikey.
    if key.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {key}"
    return headers


def _rpc(funcao: str, row: dict, erro_extra: str = "") -> dict:
    """Chama uma funcao ingest_* com o token da importacao e devolve a resposta."""
    resp = requests.post(
        f"{_base_url()}/rpc/{funcao}",
        json={"p_token": os.environ.get("SUPABASE_INGEST_TOKEN", ""), "p_row": row},
        headers=_headers(),
        timeout=TIMEOUT,
    )
    if resp.status_code >= 300:
        raise RuntimeError(f"Supabase recusou {funcao} ({resp.status_code}): {resp.text}{erro_extra}")
    return resp.json()


def _gravar_na_caixa(tabela: str, funcao: str, row: dict) -> None:
    linha = _rpc(funcao, row)
    if not linha.get("processed"):
        erro = linha.get("process_error") or "motivo nao informado"
        raise RuntimeError(f"O banco recebeu a linha em {tabela}, mas nao conseguiu mesclar: {erro}")


def write_ranking_result(result: RankingResult, reference_date: str, source: str = "python_local") -> None:
    _gravar_na_caixa(
        "unit_ranking_inbox",
        "ingest_unit_ranking",
        {
            "reference_date": reference_date,
            "bu": result.bu,
            "academic_period": result.academic_period,
            "our_rank": result.our_rank,
            "our_aa": result.our_aa,
            "our_meta": result.our_meta,
            "our_real": result.our_real,
            "market_aa": result.market_aa,
            "market_meta": result.market_meta,
            "market_real": result.market_real,
            "source": source,
        },
    )


def write_funil_etapas(result: FunilResult, reference_date: str) -> int:
    """Grava INSC / M.FIN / M.ACAD (e FIN. DOC do tecnico) em
    official_funnel_snapshots: Home, Desempenho, Bom Dia e Relatorio Semanal
    (ver supabase/desempenho-funil.sql). Devolve quantas etapas gravou.
    Reenviar o mesmo dia so atualiza (upsert). Sem M.FIN no PDF, levanta erro:
    e a etapa dos quadros oficiais da Home."""
    if "mfin" not in result.etapas:
        raise RuntimeError("o PDF nao trouxe a etapa M.FIN (layout mudou?)")
    gravadas = 0
    for etapa in ETAPAS:
        dados = result.etapas.get(etapa)
        if dados is None:
            continue
        row = {
            "academic_period": result.academic_period,
            "goal_group": result.goal_group,
            "stage": etapa,
            "reference_date": reference_date,
            "aa": dados.aa,
            "meta": dados.meta,
            "atual": dados.atual,
            "aa_final": dados.aa_final,
            "meta_final": dados.meta_final,
        }
        sql = "relatorio-semanal-sistema.sql" if etapa == "findoc" else "desempenho-funil.sql"
        _rpc("ingest_funnel_snapshot", row, f" (ja rodou supabase/{sql}?)")
        gravadas += 1
    return gravadas


def write_report_detail(report: str, scope: str, academic_period: str, reference_date: str, data) -> None:
    """Tabela inteira de um relatorio (Relatorio Semanal; ver
    supabase/relatorio-semanal-sistema.sql): report = "ranking_unidades"
    (scope = bu_presencial/bu_digital) ou "tecnico_cursos" (scope =
    tecnico_presencial). Reenviar o mesmo dia so atualiza."""
    row = {
        "report": report,
        "scope": scope,
        "academic_period": academic_period,
        "reference_date": reference_date,
        "data": data,
    }
    _rpc("ingest_report_detail", row, " (ja rodou supabase/relatorio-semanal-sistema.sql?)")
