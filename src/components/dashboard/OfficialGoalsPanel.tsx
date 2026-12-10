import React, { useMemo } from 'react';
import { AlertTriangle, CheckCircle2, Database, Flag, TrendingDown, TrendingUp } from 'lucide-react';
import {
  CycleProgress,
  ProgressTotals,
  addTotals,
  emptyTotals,
  pct,
} from '../../lib/goalProgress';
import { daysBetween, numbersDate } from '../../lib/dates';
import { faixaDoPercentual, limitesAtuais, type FaixaCor } from '../../lib/limites';
import { BUS_GRADUACAO, BU_KEYS, descricaoBu, gruposDoFunil, modalidadesDaBu } from '../../lib/businessUnits';

const fmt = (v: number, digits = 0) => v.toLocaleString('pt-BR', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
const fmtSmart = (v: number) => fmt(v, Math.abs(v) < 10 ? 1 : 0);
const fmtPct = (v: number | null) => (v === null ? '—' : `${fmt(v)}%`);
const fmtDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

/**
 * Quadros do topo da Home (composição em businessUnits.ts): um por modalidade quando o funil
 * vem por modalidade (BU Presencial) e um só quando o PDF já vem com a BU inteira (BU Digital).
 */
const METHOD_TILES: { key: string; label: string; detail?: string; groups: string[] }[] = BU_KEYS.flatMap(bu =>
  BUS_GRADUACAO[bu].funilInteiroEm
    ? [{ key: bu, label: BUS_GRADUACAO[bu].nome.replace(/^BU /, ''), detail: descricaoBu(bu, ' + '), groups: gruposDoFunil(bu) }]
    : modalidadesDaBu(bu).map(m => ({ key: m.group, label: m.nome, groups: [m.group] })),
);

type Status = 'good' | 'warning' | 'critical' | 'none';
const STATUS_DA_FAIXA = { verde: 'good', amarelo: 'warning', vermelho: 'critical' } as const;
/** Status pelo % atingido; faixas em Configurações → Limites e Alertas (padrão 100% e 90%). */
export const statusOf = (attainment: number | null, faixa: FaixaCor = limitesAtuais().home): Status =>
  attainment === null ? 'none' : STATUS_DA_FAIXA[faixaDoPercentual(attainment, faixa)];

export const STATUS_STYLE: Record<Status, { text: string; bg: string; label: string }> = {
  good: { text: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200', label: 'No ritmo' },
  warning: { text: 'text-amber-700', bg: 'bg-amber-50 border-amber-200', label: 'Atenção' },
  critical: { text: 'text-rose-700', bg: 'bg-rose-50 border-rose-200', label: 'Abaixo do ritmo' },
  none: { text: 'text-slate-500', bg: 'bg-slate-50 border-slate-200', label: 'Sem meta até agora' },
};

export const StatusChip: React.FC<{ attainment: number | null }> = ({ attainment }) => {
  const s = statusOf(attainment);
  const style = STATUS_STYLE[s];
  const Icon = s === 'good' ? CheckCircle2 : s === 'none' ? Flag : AlertTriangle;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${style.bg} ${style.text}`}>
      <Icon className="w-3 h-3" /> {style.label}
    </span>
  );
};

export const VsAA: React.FC<{ actual: number; aa: number }> = ({ actual, aa }) => {
  if (aa <= 0) return <span className="text-slate-400">—</span>;
  const d = (actual / aa - 1) * 100;
  const up = d >= 0;
  return (
    <span className={`inline-flex items-center gap-0.5 font-bold ${up ? 'text-emerald-700' : 'text-rose-600'}`}>
      {up ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
      {up ? '+' : ''}{fmt(d)}%
    </span>
  );
};

interface Props {
  cycles: CycleProgress[];
  dataDate: string;
  /** Data limite de cada período (academic_periods: Configurações → Períodos Acadêmicos ou Desempenho). */
  deadlines: Record<string, string>;
  lastImportAt: string | null;
  loading: boolean;
  error: string | null;
}

export const OfficialGoalsPanel: React.FC<Props> = ({ cycles, dataDate, deadlines, lastImportAt, loading, error }) => {
  const active = useMemo(() => {
    const a = cycles.filter(c => c.isActive);
    return a.length ? a : cycles.slice(-1);
  }, [cycles]);

  const methodTiles = useMemo(() => {
    return METHOD_TILES.map(tile => {
      const tileCycles = active.filter(c => tile.groups.some(g => c.byGroup[g]));
      const periods = tileCycles.map(c => c.period);
      // Data limite cadastrada no Desempenho (a mais distante, se o quadro somar dois períodos).
      const deadline = tileCycles.reduce((d, c) => {
        const end = deadlines[c.period] ?? '';
        return end > d ? end : d;
      }, '');
      const totals = active.reduce(
        (acc, c) => tile.groups.reduce((a, g) => (c.byGroup[g] ? addTotals(a, c.byGroup[g]) : a), acc),
        emptyTotals(),
      );
      const remainingDays = deadline ? Math.max(0, daysBetween(dataDate, deadline)) : 0;
      const gap = Math.max(0, totals.metaCycle - totals.actual);
      return {
        ...tile,
        periods,
        totals,
        gap,
        remainingDays,
        hasDeadline: deadline !== '',
        requiredPerDay: remainingDays > 0 ? gap / remainingDays : null,
      };
    });
  }, [active, dataDate, deadlines]);

  if (loading) {
    return <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm text-xs text-slate-400">Carregando metas oficiais…</div>;
  }
  if (error || !cycles.length) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-5 text-xs text-slate-500 flex items-center justify-between gap-3">
        <span>{error ? `Não foi possível carregar as metas oficiais: ${error}` : 'Nenhuma meta oficial importada ainda.'}</span>
      </div>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <Flag className="w-4 h-4 text-blue-600" />
            Meta acumulada
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Matrículas financeiras do Power BI · ciclos ativos: {active.map(c => c.period).join(' + ')}
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-500">
          <Database className="w-3.5 h-3.5" />
          Dados até <b className="text-slate-700">{fmtDate(numbersDate(dataDate))}</b>
          {lastImportAt && <> · importado em {new Date(lastImportAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</>}
        </div>
      </div>

      {/* Um quadro por metodologia da BU Presencial + BU Digital */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {methodTiles.map(tile => <MethodTile key={tile.key} tile={tile} dataDate={dataDate} />)}
      </div>

    </section>
  );
};

interface MethodTileData {
  key: string;
  label: string;
  detail?: string;
  periods: string[];
  totals: ProgressTotals;
  gap: number;
  remainingDays: number;
  hasDeadline: boolean;
  requiredPerDay: number | null;
}

const MethodTile: React.FC<{ tile: MethodTileData; dataDate: string }> = ({ tile, dataDate }) => {
  const t = tile.totals;
  const att = pct(t.actual, t.metaToDate);
  const hasData = tile.periods.length > 0;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-extrabold text-slate-900">{tile.label}</div>
          {tile.detail && <div className="text-[11px] text-slate-500">{tile.detail}</div>}
        </div>
        {hasData && (
          <span className="shrink-0 rounded-md bg-blue-50 border border-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
            {tile.periods.join(' + ')}
          </span>
        )}
      </div>

      {!hasData ? (
        <p className="text-xs text-slate-400">Sem meta importada para o ciclo atual.</p>
      ) : (
        <>
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="text-3xl font-black tracking-tight text-slate-950 font-['Space_Grotesk'] leading-none">{fmt(t.actual)}</div>
              <div className="text-[11px] text-slate-400 mt-1">de {fmtSmart(t.metaToDate)} previstos até {fmtDate(numbersDate(dataDate))}</div>
            </div>
            <div className="text-right">
              <div className="text-xl font-black text-slate-950 font-['Space_Grotesk'] leading-none">{fmtPct(att)}</div>
              <div className="mt-1"><StatusChip attainment={att} /></div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 text-[11px]">
            <div>
              <div className="text-slate-400">vs. AA</div>
              <div className="mt-0.5"><VsAA actual={t.actual} aa={t.aaToDate} /></div>
            </div>
            <div>
              <div className="text-slate-400">Falta</div>
              <div className="mt-0.5 font-bold text-slate-800">
                {fmt(tile.gap)} <span className="font-medium text-slate-400">de {fmt(t.metaCycle)}</span>
              </div>
            </div>
            <div>
              <div className="text-slate-400">Ritmo nec.</div>
              <div className="mt-0.5 font-bold text-slate-800">
                {tile.requiredPerDay !== null
                  ? `${fmtSmart(tile.requiredPerDay)}/dia`
                  : tile.hasDeadline
                    ? '—'
                    : <span className="font-medium text-slate-400" title="Cadastre a data limite do período na página de Desempenho">sem data limite</span>}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
