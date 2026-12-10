import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CalendarRange, Check, Info, Plus, RotateCw, Save, Trash2, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { errorText } from '../../lib/errors';
import { daysBetween, isoToBr, todayLocalIso } from '../../lib/dates';
import {
  AcademicPeriodRow,
  MISSING_TABLE_MESSAGE,
  defaultPeriodCode,
  isMissingPeriodsTable,
  normalizePeriodCode,
} from '../../lib/academicPeriods';
import { invalidateAcademicPeriods, loadAcademicPeriods } from '../../hooks/useAcademicPeriods';

/** Tabelas que guardam dados por período: período com dado não pode ser excluído, só encerrado. */
const USAGE_TABLES: { table: string; label: string }[] = [
  { table: 'goal_imports', label: 'metas importadas' },
  { table: 'official_funnel_snapshots', label: 'funil do Power BI' },
  { table: 'goal_periods', label: 'metas da equipe' },
  { table: 'unit_ranking_daily', label: 'ranking de unidades' },
];

async function usageOf(code: string): Promise<string[]> {
  const counts = await Promise.all(
    USAGE_TABLES.map(async ({ table, label }) => {
      const { count, error } = await supabase.from(table).select('academic_period', { count: 'exact', head: true }).eq('academic_period', code);
      if (error) throw error;
      return count ? `${label} (${count.toLocaleString('pt-BR')})` : '';
    }),
  );
  return counts.filter(Boolean);
}

interface ConfirmState {
  title: string;
  text: React.ReactNode;
  confirmLabel: string;
  danger?: boolean;
  run: () => Promise<void>;
}

type Toast = { text: string; error?: boolean } | null;

export const AcademicPeriodsPage: React.FC = () => {
  const [periods, setPeriods] = useState<AcademicPeriodRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);

  const [newCode, setNewCode] = useState('');
  const [newDeadline, setNewDeadline] = useState('');
  const [adding, setAdding] = useState(false);

  /** Data limite sendo editada: código → valor digitado. */
  const [draftDeadline, setDraftDeadline] = useState<Record<string, string>>({});

  const today = todayLocalIso();
  const defaultCode = defaultPeriodCode(periods);

  const reload = useCallback(async () => {
    setLoading(true);
    invalidateAcademicPeriods();
    try {
      const { periods: loaded } = await loadAcademicPeriods();
      // Mais novo primeiro: é o que o admin mais mexe.
      setPeriods([...loaded].reverse());
      setLoadError(null);
    } catch (err) {
      setLoadError(errorText(err, 'Não foi possível carregar os períodos.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { reload(); }, [reload]);

  useEffect(() => {
    if (!toast || toast.error) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const fail = (err: unknown, fallback: string) =>
    setToast({ text: isMissingPeriodsTable(err) ? MISSING_TABLE_MESSAGE : errorText(err, fallback), error: true });

  const update = async (code: string, changes: Partial<Pick<AcademicPeriodRow, 'closing_date' | 'is_active'>>, okText: string) => {
    setBusyCode(code);
    const { error } = await supabase
      .from('academic_periods')
      .update({ ...changes, updated_at: new Date().toISOString() })
      .eq('code', code);
    setBusyCode(null);
    if (error) { fail(error, 'Não foi possível salvar o período.'); return false; }
    setToast({ text: okText });
    await reload();
    return true;
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = normalizePeriodCode(newCode);
    if (!code) { setToast({ text: 'Use o formato ano.número, como 2027.2.', error: true }); return; }
    if (periods.some(p => p.code === code)) { setToast({ text: `O período ${code} já está cadastrado.`, error: true }); return; }
    setAdding(true);
    const { error } = await supabase
      .from('academic_periods')
      .insert({ code, closing_date: newDeadline || null, is_active: true });
    setAdding(false);
    if (error) { fail(error, 'Não foi possível cadastrar o período.'); return; }
    setNewCode('');
    setNewDeadline('');
    setToast({ text: `Período ${code} cadastrado em captação.` });
    await reload();
  };

  const saveDeadline = async (p: AcademicPeriodRow) => {
    const value = draftDeadline[p.code];
    const ok = await update(p.code, { closing_date: value || null }, value ? `Data limite de ${p.code}: ${isoToBr(value)}.` : `Data limite de ${p.code} removida.`);
    if (ok) setDraftDeadline(({ [p.code]: _, ...rest }) => rest);
  };

  const toggleActive = (p: AcademicPeriodRow) => {
    if (p.is_active) {
      setConfirm({
        title: `Encerrar ${p.code}?`,
        text: (
          <>
            O período sai do filtro da Coordenação e deixa de ser sugerido nas telas de metas. Os dados importados
            continuam guardados e o período segue aparecendo no histórico. Dá para reabrir depois.
          </>
        ),
        confirmLabel: 'Encerrar',
        run: async () => { await update(p.code, { is_active: false }, `Período ${p.code} encerrado.`); },
      });
    } else {
      update(p.code, { is_active: true }, `Período ${p.code} reaberto (em captação).`);
    }
  };

  const askDelete = async (p: AcademicPeriodRow) => {
    setBusyCode(p.code);
    let usage: string[];
    try {
      usage = await usageOf(p.code);
    } catch (err) {
      setBusyCode(null);
      fail(err, 'Não foi possível conferir se o período tem dados.');
      return;
    }
    setBusyCode(null);
    if (usage.length) {
      setConfirm({
        title: `${p.code} tem dados`,
        text: (
          <>
            Este período já tem dados em: {usage.join(', ')}. Para não perder o histórico ele não pode ser excluído; se ele não
            está mais em uso, encerre.
          </>
        ),
        confirmLabel: p.is_active ? 'Encerrar' : 'Entendi',
        run: async () => { if (p.is_active) await update(p.code, { is_active: false }, `Período ${p.code} encerrado.`); },
      });
      return;
    }
    setConfirm({
      title: `Excluir ${p.code}?`,
      text: 'O período não tem nenhum dado e sai do cadastro. Se ele aparecer numa importação, volta sozinho.',
      confirmLabel: 'Excluir',
      danger: true,
      run: async () => {
        const { error } = await supabase.from('academic_periods').delete().eq('code', p.code);
        if (error) { fail(error, 'Não foi possível excluir o período.'); return; }
        setToast({ text: `Período ${p.code} excluído.` });
        await reload();
      },
    });
  };

  const runConfirm = async () => {
    if (!confirm) return;
    setIsConfirming(true);
    try { await confirm.run(); } finally {
      setIsConfirming(false);
      setConfirm(null);
    }
  };

  const activeCount = periods.filter(p => p.is_active).length;
  const missingDeadline = periods.filter(p => p.is_active && !p.closing_date).map(p => p.code);

  return (
    <div className="space-y-5 animate-in fade-in duration-200 max-w-4xl">
      {/* Topo */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 font-['Space_Grotesk'] flex items-center gap-2">
            <CalendarRange className="w-5 h-5 text-blue-600" /> Períodos Acadêmicos
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">Os ciclos de captação (2026.4, 2027.1...) que o R9 Hub usa em metas, desempenho e relatórios.</p>
        </div>
        <button
          onClick={reload}
          disabled={loading}
          title="Atualizar lista"
          className="self-start sm:self-auto p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
        >
          <RotateCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {toast && (
        <div className={`p-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${toast.error ? 'bg-red-50 border-red-200 text-red-700' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}>
          <div className="flex items-center gap-2">
            {toast.error ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <Check className="w-4 h-4 shrink-0" />}
            <span>{toast.text}</span>
          </div>
          <button onClick={() => setToast(null)} className="opacity-60 hover:opacity-100 cursor-pointer" title="Fechar"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Como funciona */}
      <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-4 text-xs text-slate-700 space-y-1.5">
        <p className="font-bold text-slate-900 flex items-center gap-1.5"><Info className="w-4 h-4 text-blue-600" /> Como funciona</p>
        <ul className="list-disc pl-5 space-y-1 leading-relaxed">
          <li><b>Em captação:</b> entra no filtro de Classificados da Coordenação, e o mais antigo deles é o período padrão de Importar Metas e Gerenciar Metas.</li>
          <li><b>Encerrado:</b> some dessas escolhas, mas os dados ficam guardados e o período continua no histórico.</li>
          <li><b>Data limite:</b> é o prazo do ciclo, usado no "Ritmo necessário" da Home, no Pacing do Desempenho e na curva do Relatório Semanal.</li>
          <li>Um período novo que chega numa importação (Power BI ou Importar Metas) é cadastrado sozinho, em captação. Falta só pôr a data limite.</li>
        </ul>
      </div>

      {missingDeadline.length > 0 && !loading && (
        <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          Sem data limite: {missingDeadline.join(', ')}. Sem ela, a Home mostra "sem data limite" e o Pacing fica vazio.
        </div>
      )}

      {/* Novo período */}
      <form onSubmit={handleAdd} className="rounded-2xl bg-white border border-slate-200 shadow-2xs p-4 flex flex-wrap items-end gap-3">
        <label className="text-xs font-semibold text-slate-700">
          Novo período
          <input
            value={newCode}
            onChange={e => setNewCode(e.target.value)}
            placeholder="2027.2"
            inputMode="decimal"
            className="mt-1 block w-28 px-3 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-blue-500"
            name="academic_period_new_code"
          />
        </label>
        <label className="text-xs font-semibold text-slate-700">
          Data limite <span className="font-normal text-slate-400">(opcional)</span>
          <input
            type="date"
            value={newDeadline}
            onChange={e => setNewDeadline(e.target.value)}
            className="mt-1 block px-3 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-blue-500"
            name="academic_period_new_deadline"
          />
        </label>
        <button
          type="submit"
          disabled={adding || !newCode.trim()}
          className="px-4 py-2 bg-[#0052cc] hover:bg-[#00478f] text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5" /> {adding ? 'Salvando...' : 'Cadastrar'}
        </button>
      </form>

      {/* Lista */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-2xs">
        <div className="px-4 sm:px-5 py-3 flex items-center justify-between border-b border-slate-100">
          <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
            Cadastrados ({periods.length}) · {activeCount} em captação
          </h3>
        </div>

        {loadError ? (
          <div className="p-5 text-xs text-red-700 flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" /> {loadError}</div>
        ) : loading && !periods.length ? (
          <div className="py-10 text-center text-xs text-slate-400">Carregando...</div>
        ) : !periods.length ? (
          <div className="py-10 text-center text-xs text-slate-400">Nenhum período cadastrado.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {periods.map(p => {
              const draft = draftDeadline[p.code];
              const editing = draft !== undefined;
              const busy = busyCode === p.code;
              const left = p.closing_date ? daysBetween(today, p.closing_date) : null;
              return (
                <div key={p.code} className="px-4 sm:px-5 py-3 flex flex-wrap items-center gap-x-4 gap-y-2 hover:bg-slate-50/60">
                  <div className="w-24 shrink-0">
                    <span className="text-sm font-black text-slate-900">{p.code}</span>
                    {p.code === defaultCode && (
                      <span className="block text-[10px] font-bold text-blue-700" title="Período sugerido em Importar Metas e Gerenciar Metas">padrão</span>
                    )}
                  </div>

                  <button
                    onClick={() => toggleActive(p)}
                    disabled={busy}
                    title={p.is_active ? 'Encerrar o período' : 'Reabrir o período'}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer disabled:opacity-50 ${
                      p.is_active ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100' : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
                    }`}
                  >
                    {p.is_active ? 'Em captação' : 'Encerrado'}
                  </button>

                  <div className="flex items-center gap-2 text-xs text-slate-600 flex-1 min-w-[220px]">
                    <span className="text-slate-400">Data limite</span>
                    {editing ? (
                      <>
                        <input
                          type="date"
                          autoFocus
                          value={draft}
                          onChange={e => setDraftDeadline(d => ({ ...d, [p.code]: e.target.value }))}
                          onKeyDown={e => e.key === 'Escape' && setDraftDeadline(({ [p.code]: _, ...rest }) => rest)}
                          className="h-8 rounded-lg border border-slate-200 px-2 text-xs"
                          name={`academic_period_deadline_${p.code}`}
                        />
                        <button onClick={() => saveDeadline(p)} disabled={busy} className="p-1.5 rounded-lg hover:bg-emerald-50 text-emerald-700 cursor-pointer disabled:opacity-40" aria-label="Salvar data limite"><Save className="w-3.5 h-3.5" /></button>
                        <button onClick={() => setDraftDeadline(({ [p.code]: _, ...rest }) => rest)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer" aria-label="Cancelar"><X className="w-3.5 h-3.5" /></button>
                      </>
                    ) : (
                      <button
                        onClick={() => setDraftDeadline(d => ({ ...d, [p.code]: p.closing_date ?? '' }))}
                        className="px-2 py-1 rounded-lg hover:bg-slate-100 cursor-pointer text-left"
                        title="Editar data limite"
                      >
                        {p.closing_date ? (
                          <>
                            <b className="text-slate-800">{isoToBr(p.closing_date)}</b>
                            <span className="text-slate-400"> · {left !== null && left >= 0 ? `faltam ${left} dias` : 'já passou'}</span>
                          </>
                        ) : (
                          <i className="text-amber-700">não cadastrada</i>
                        )}
                      </button>
                    )}
                  </div>

                  <button
                    onClick={() => askDelete(p)}
                    disabled={busy}
                    title="Excluir período"
                    aria-label={`Excluir ${p.code}`}
                    className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer disabled:opacity-40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Confirmação */}
      {confirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs" onClick={() => !isConfirming && setConfirm(null)}>
          <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-sm w-full shadow-xl space-y-4" onClick={e => e.stopPropagation()}>
            <div>
              <h4 className="text-base font-bold text-slate-900">{confirm.title}</h4>
              <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">{confirm.text}</p>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setConfirm(null)} disabled={isConfirming} className="flex-1 px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                Cancelar
              </button>
              <button
                type="button"
                onClick={runConfirm}
                disabled={isConfirming}
                className={`flex-1 px-4 py-2 text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60 ${confirm.danger ? 'bg-red-600 hover:bg-red-700' : 'bg-[#0052cc] hover:bg-[#00478f]'}`}
              >
                {isConfirming ? 'Salvando...' : confirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
