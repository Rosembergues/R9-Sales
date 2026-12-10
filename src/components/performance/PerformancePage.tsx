import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, CalendarClock, Database, Pencil, Save, ShoppingCart, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useExcelGoals } from '../../hooks/useExcelGoals';
import { invalidateAcademicPeriods } from '../../hooks/useAcademicPeriods';
import { MISSING_TABLE_MESSAGE, isMissingPeriodsTable } from '../../lib/academicPeriods';
import { supabase } from '../../lib/supabase';
import { errorText } from '../../lib/errors';
import { pct } from '../../lib/goalProgress';
import { allRows } from '../../lib/supabasePages';
import { isoToBr, numbersDate, todayLocalIso } from '../../lib/dates';
import { FUNNEL_UNITS, FunnelSnapshot, StageRow, UnitView, buildUnitView, remainingDaysUntil } from '../../lib/funnel';
import { STATUS_STYLE, VsAA, statusOf } from '../dashboard/OfficialGoalsPanel';
import { descricaoBu } from '../../lib/businessUnits';

const fmt = (v: number | null, digits = 0) => (v === null ? '—' : v.toLocaleString('pt-BR', { maximumFractionDigits: digits }));
const fmtDia = (v: number | null) => (v === null ? '—' : `${fmt(v, v > 0 && v < 10 ? 1 : 0)}/dia`);
const fmtPct = (v: number | null) => (v === null ? '—' : `${fmt(v)}%`);
const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const br = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

interface Props {
  onOpenNewSaleModal?: () => void;
}

export const PerformancePage: React.FC<Props> = ({ onOpenNewSaleModal }) => {
  const { currentUser } = useAuth();
  const isAdmin = currentUser?.role === 'admin';
  // Mesma fonte da "Meta do dia" da home (metas diárias importadas do Excel).
  const official = useExcelGoals();

  const [snaps, setSnaps] = useState<FunnelSnapshot[]>([]);
  const [deadlines, setDeadlines] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [baseDate, setBaseDate] = useState<string>('');

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        // Em páginas: a tabela cresce todo dia e o Supabase entrega no máximo 1000 linhas por consulta.
        const [rows, d] = await Promise.all([
          allRows<FunnelSnapshot>((from, to) =>
            supabase
              .from('official_funnel_snapshots')
              .select('academic_period, goal_group, stage, reference_date, aa, meta, atual, aa_final, meta_final')
              .order('reference_date', { ascending: true })
              .order('academic_period', { ascending: true })
              .order('goal_group', { ascending: true })
              .order('stage', { ascending: true })
              .range(from, to)
          ),
          supabase.from('academic_periods').select('code, closing_date'),
        ]);
        if (d.error) throw isMissingPeriodsTable(d.error) ? new Error(MISSING_TABLE_MESSAGE) : d.error;
        if (!alive) return;
        setError(null);
        setSnaps(rows.map(r => ({
          ...r,
          aa: numOrNull(r.aa),
          meta: numOrNull(r.meta),
          atual: numOrNull(r.atual),
          aa_final: numOrNull(r.aa_final),
          meta_final: numOrNull(r.meta_final),
        })));
        setDeadlines(Object.fromEntries((d.data ?? []).filter(r => r.closing_date).map(r => [r.code as string, r.closing_date as string])));
      } catch (err) {
        if (alive) setError(errorText(err, 'Erro ao carregar o funil.'));
      }
      if (alive) setLoading(false);
    })();
    return () => { alive = false; };
  }, [reloadKey]);

  const lastDate = useMemo(() => snaps.reduce((m, s) => (s.reference_date > m ? s.reference_date : m), ''), [snaps]);
  const upTo = baseDate || lastDate || todayLocalIso();
  const views = useMemo(
    () => FUNNEL_UNITS.map(u => buildUnitView(snaps, u, upTo, deadlines, official.points)),
    [snaps, upTo, deadlines, official.points],
  );
  const periods = useMemo(() => [...new Set(views.map(v => v.period).filter((p): p is string => !!p))].sort(), [views]);
  const missingDeadline = periods.filter(p => !deadlines[p]);

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      <section className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-950 font-['Space_Grotesk'] flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-blue-600" /> Desempenho
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Funil oficial do Power BI (Inscritos, Mat Fin, Mat Acad) por modalidade e por BU.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {lastDate && (
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-500">
              <Database className="w-3.5 h-3.5" /> Importação de
              <input
                type="date"
                name="performance_base_date"
                value={upTo}
                max={lastDate}
                onChange={e => setBaseDate(e.target.value === lastDate ? '' : e.target.value)}
                className="h-7 rounded border-0 bg-transparent text-[11px] font-bold text-slate-700"
              />
            </label>
          )}
          {onOpenNewSaleModal && (
            <button onClick={onOpenNewSaleModal} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer">
              <ShoppingCart className="w-4 h-4" /> Lançar venda
            </button>
          )}
        </div>
      </section>

      {loading && <p className="text-xs text-slate-400">Carregando funil…</p>}
      {error && (
        <p className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
          {error} {/relation|does not exist|schema cache/i.test(error) && 'Rode supabase/desempenho-funil.sql no Supabase.'}
        </p>
      )}
      {!loading && !error && !snaps.length && (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-5 text-xs text-slate-500">
          Nenhum dado do funil ainda. Ele chega com a importação diária dos PDFs (ou rode scripts/reprocessar_funil.py para trazer o histórico).
        </p>
      )}

      {!loading && !error && snaps.length > 0 && (
        <>
          <DeadlinesBar
            periods={periods}
            deadlines={deadlines}
            isAdmin={isAdmin}
            refDate={upTo}
            onSaved={() => { invalidateAcademicPeriods(); setReloadKey(k => k + 1); }}
          />
          {missingDeadline.length > 0 && (
            <p className="text-[11px] text-amber-700">
              Sem data limite para {missingDeadline.join(', ')}: Meta Dia e Pacing ficam em branco
              {isAdmin ? ' até você cadastrar acima.' : ' até um admin cadastrar.'}
            </p>
          )}
          {views.filter(v => v.rows.length).map(v => <UnitCard key={v.unit.key} view={v} />)}
          <p className="text-[11px] text-slate-400 leading-relaxed">
            <b>AA / Meta / Atual</b>: acumulado do ciclo até a véspera da importação (o Power BI fecha o dia anterior). <b>Últ. 7 dias</b>: quanto entrou desde a importação de 7 dias atrás.
            {' '}<b>Meta Dia</b>: meta planejada para o dia — Mat Fin igual à da home (metas importadas); Inscritos e Mat Acad pela subida da meta do Power BI.
            {' '}<b>Pacing</b>: quanto precisamos fazer por dia até a data limite (o que falta ÷ dias restantes) — verde quando o ritmo dos últimos 7 dias acompanha, vermelho quando está abaixo.
            {' '}BU Presencial = {descricaoBu('bu_presencial', ' + ')}.
          </p>
        </>
      )}
    </div>
  );
};

const UnitCard: React.FC<{ view: UnitView }> = ({ view }) => {
  const { unit, period, date, remainingDays, rows } = view;
  return (
    <section className={`rounded-2xl border bg-white shadow-sm overflow-hidden ${unit.isBu ? 'border-blue-200 ring-1 ring-blue-100' : 'border-slate-200'}`}>
      <header className={`px-5 py-3 flex flex-wrap items-baseline justify-between gap-2 border-b ${unit.isBu ? 'bg-blue-50/60 border-blue-100' : 'border-slate-100'}`}>
        <h2 className={`font-extrabold ${unit.isBu ? 'text-base text-blue-900' : 'text-sm text-slate-900'}`}>{unit.label}</h2>
        <span className="text-[11px] text-slate-500">
          {period} · {date ? <span title={`Importado em ${isoToBr(date)}`}>dados até {isoToBr(numbersDate(date))}</span> : 'sem dados'}
          {remainingDays !== null && <> · <b className="text-slate-700">{remainingDays} dia{remainingDays === 1 ? '' : 's'}</b> até a data limite</>}
        </span>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-slate-800">
          <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-5 py-2 text-left font-bold">Etapa</th>
              <th className="px-3 py-2 text-right font-bold">AA</th>
              <th className="px-3 py-2 text-right font-bold">Meta</th>
              <th className="px-3 py-2 text-right font-bold">Atual</th>
              <th className="px-3 py-2 text-right font-bold">% Meta</th>
              <th className="px-3 py-2 text-right font-bold">vs. AA</th>
              <th className="px-3 py-2 text-right font-bold border-l border-slate-200">Últ. 7 dias</th>
              <th className="px-3 py-2 text-right font-bold border-l border-slate-200">Meta fech.</th>
              <th className="px-3 py-2 text-right font-bold">Meta Dia</th>
              <th className="px-5 py-2 text-right font-bold">Pacing</th>
            </tr>
          </thead>
          <tbody>{rows.map(r => <StageTr key={r.stage} r={r} />)}</tbody>
        </table>
      </div>
    </section>
  );
};

const StageTr: React.FC<{ r: StageRow }> = ({ r }) => {
  const ating = pct(r.atual, r.meta);
  // Pacing (necessário/dia) contra o ritmo real dos últimos 7 dias: verde se acompanha, amarelo perto, vermelho abaixo.
  const paceStatus = r.pacing === null || r.realPerDay === null ? null : r.pacing === 0 ? 'good' : statusOf((r.realPerDay / r.pacing) * 100);
  const metaDiaTitle = r.metaDiaSource === 'excel'
    ? 'Meta do dia das metas importadas (mesma da home)'
    : r.metaDiaSource === 'powerbi' ? 'Quanto a meta acumulada do Power BI subiu desde o relatório anterior' : undefined;
  return (
    <tr className="border-t border-slate-100">
      <td className="px-5 py-2.5 font-bold whitespace-nowrap">{r.label}</td>
      <td className="px-3 py-2.5 text-right text-slate-500">{fmt(r.aa)}</td>
      <td className="px-3 py-2.5 text-right">{fmt(r.meta)}</td>
      <td className="px-3 py-2.5 text-right font-extrabold">{fmt(r.atual)}</td>
      <td className={`px-3 py-2.5 text-right font-bold ${r.meta > 0 ? STATUS_STYLE[statusOf(ating)].text : 'text-slate-400'}`}>{r.meta > 0 ? fmtPct(ating) : '—'}</td>
      <td className="px-3 py-2.5 text-right"><VsAA actual={r.atual} aa={r.aa} /></td>
      <td className="px-3 py-2.5 text-right font-bold border-l border-slate-100" title={r.baseDate ? `Atual hoje − atual em ${br(r.baseDate)}` : 'Sem relatório de 7 dias atrás'}>
        {r.last7 === null ? '—' : `${r.last7 > 0 ? '+' : ''}${fmt(r.last7)}`}
      </td>
      <td className="px-3 py-2.5 text-right border-l border-slate-100">{fmt(r.metaFinal)}</td>
      <td className="px-3 py-2.5 text-right font-bold" title={metaDiaTitle}>{fmtDia(r.metaDia)}</td>
      <td
        className={`px-5 py-2.5 text-right font-extrabold ${paceStatus ? STATUS_STYLE[paceStatus].text : 'text-slate-400'}`}
        title={r.pacing !== null && r.realPerDay !== null ? `Precisa de ${fmtDia(r.pacing)}; nos últimos 7 dias fizemos ${fmtDia(r.realPerDay)}` : undefined}
      >
        {fmtDia(r.pacing)}
      </td>
    </tr>
  );
};

const DeadlinesBar: React.FC<{
  periods: string[];
  deadlines: Record<string, string>;
  isAdmin: boolean;
  refDate: string;
  onSaved: () => void;
}> = ({ periods, deadlines, isAdmin, refDate, onSaved }) => {
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async (period: string) => {
    if (!value) return;
    setSaving(true);
    const { error } = await supabase
      .from('academic_periods')
      .upsert({ code: period, closing_date: value, updated_at: new Date().toISOString() });
    setSaving(false);
    if (error) { setErr(isMissingPeriodsTable(error) ? MISSING_TABLE_MESSAGE : errorText(error, 'Não consegui salvar a data limite.')); return; }
    setErr(null);
    setEditing(null);
    onSaved();
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm flex flex-wrap items-center gap-3 text-xs">
      <span className="inline-flex items-center gap-1.5 font-bold text-slate-700"><CalendarClock className="w-4 h-4 text-blue-600" /> Data limite</span>
      {periods.map(p => (
        <span key={p} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1">
          <b className="text-slate-800">{p}</b>
          {editing === p ? (
            <>
              <input type="date" name={`deadline_${p}`} value={value} onChange={e => setValue(e.target.value)} className="h-7 rounded border border-slate-200 px-1 text-[11px]" />
              <button onClick={() => save(p)} disabled={saving || !value} className="p-1 rounded hover:bg-emerald-50 text-emerald-700 cursor-pointer disabled:opacity-40" aria-label="Salvar"><Save className="w-3.5 h-3.5" /></button>
              <button onClick={() => setEditing(null)} className="p-1 rounded hover:bg-slate-100 text-slate-500 cursor-pointer" aria-label="Cancelar"><X className="w-3.5 h-3.5" /></button>
            </>
          ) : (
            <>
              <span className="text-slate-600">
                {deadlines[p] ? <>{isoToBr(deadlines[p])} · {remainingDaysUntil(refDate, deadlines[p])} dias</> : <i className="text-amber-700">não cadastrada</i>}
              </span>
              {isAdmin && (
                <button onClick={() => { setEditing(p); setValue(deadlines[p] ?? ''); }} className="p-1 rounded hover:bg-slate-100 text-slate-500 cursor-pointer" aria-label={`Editar data limite de ${p}`}>
                  <Pencil className="w-3 h-3" />
                </button>
              )}
            </>
          )}
        </span>
      ))}
      {err && <span className="text-rose-700">{err}</span>}
    </section>
  );
};
