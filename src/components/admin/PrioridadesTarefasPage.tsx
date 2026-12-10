import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Check, Flag, Info, Plus, RotateCw, Trash2, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { errorText } from '../../lib/errors';
import {
  MISSING_PRIORITIES_MESSAGE,
  invalidatePrioridadesTarefas,
  isMissingPrioritiesTable,
  loadPrioridadesTarefas,
} from '../../hooks/usePrioridadesTarefas';
import {
  PRIORITY_TONES,
  TONE_KEYS,
  impactoDaGravacao,
  trocaDeNomes,
  validarPrioridades,
  type PriorityDef,
  type PriorityTone,
} from '../../planner/utils/priorities';

/** Linha em edição; `anterior` é o nome gravado (null = prioridade nova). */
interface Draft {
  key: string;
  nome: string;
  cor: PriorityTone;
  padrao: boolean;
  anterior: string | null;
}

const novaChave = () => `p-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const toDrafts = (lista: PriorityDef[]): Draft[] => lista.map(p => ({ key: novaChave(), nome: p.nome, cor: p.cor, padrao: p.padrao, anterior: p.nome }));
const semChave = (ds: Draft[]) => ds.map(d => ({ nome: d.nome.trim(), cor: d.cor, padrao: d.padrao }));

/** Uso de cada prioridade gravada: tarefas cadastradas e execuções (dias) delas. */
interface Uso { cadastros: number; execucoes: number }

async function contarUso(nomes: string[]): Promise<Record<string, Uso>> {
  const contagens = await Promise.all(nomes.map(async nome => {
    const [m, t] = await Promise.all([
      supabase.from('tarefas_modelo').select('id', { count: 'exact', head: true }).eq('prioridade', nome),
      supabase.from('tarefas').select('id', { count: 'exact', head: true }).eq('prioridade', nome),
    ]);
    if (m.error) throw m.error;
    if (t.error) throw t.error;
    return [nome, { cadastros: m.count ?? 0, execucoes: t.count ?? 0 }] as const;
  }));
  return Object.fromEntries(contagens);
}

const inputClass = 'w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:border-blue-500';

export const PrioridadesTarefasPage: React.FC = () => {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [saved, setSaved] = useState<PriorityDef[]>([]);
  const [uso, setUso] = useState<Record<string, Uso>>({});
  const usada = (nome: string) => (uso[nome]?.cadastros ?? 0) + (uso[nome]?.execucoes ?? 0) > 0;
  const cadastros = (nome: string) => uso[nome]?.cadastros ?? 0;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [tentouSalvar, setTentouSalvar] = useState(false);
  const [confirmando, setConfirmando] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    invalidatePrioridadesTarefas();
    try {
      const st = await loadPrioridadesTarefas();
      if (st.faltaTabela) throw new Error(MISSING_PRIORITIES_MESSAGE);
      setDrafts(toDrafts(st.prioridades));
      setSaved(st.prioridades);
      setUso(await contarUso(st.prioridades.map(p => p.nome)));
      setLoadError(null);
      setTentouSalvar(false);
    } catch (err) {
      setLoadError(errorText(err, 'Não foi possível carregar as prioridades.'));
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

  const erro = useMemo(() => {
    const base = validarPrioridades(drafts);
    if (base) return base;
    return trocaDeNomes(drafts) ? 'Para trocar o nome entre duas prioridades, salve em duas etapas (use um nome provisório).' : null;
  }, [drafts]);
  const alterado = JSON.stringify(semChave(drafts)) !== JSON.stringify(saved);
  const impacto = useMemo(() => impactoDaGravacao(saved.map(p => p.nome), drafts), [saved, drafts]);
  const padraoNova = drafts.find(d => d.padrao)?.nome.trim() ?? '';
  const afetadas = impacto.removidas.filter(usada);

  const mudar = (key: string, patch: Partial<Draft>) => setDrafts(ds => ds.map(d => (d.key === key ? { ...d, ...patch } : d)));
  const marcarPadrao = (key: string) => setDrafts(ds => ds.map(d => ({ ...d, padrao: d.key === key })));
  const mover = (index: number, delta: number) =>
    setDrafts(ds => {
      const alvo = index + delta;
      if (alvo < 0 || alvo >= ds.length) return ds;
      const next = [...ds];
      [next[index], next[alvo]] = [next[alvo], next[index]];
      return next;
    });
  const remover = (key: string) => setDrafts(ds => ds.filter(d => d.key !== key));
  const adicionar = () => setDrafts(ds => [...ds, { key: novaChave(), nome: '', cor: 'slate', padrao: ds.length === 0, anterior: null }]);

  const gravar = async () => {
    setSaving(true);
    const { error } = await supabase.rpc('salvar_prioridades_tarefas', {
      p_lista: drafts.map(d => ({ nome: d.nome.trim(), cor: d.cor, padrao: d.padrao, anterior: d.anterior })),
    });
    setSaving(false);
    setConfirmando(false);
    if (error) {
      const msg = isMissingPrioritiesTable(error) ? MISSING_PRIORITIES_MESSAGE : errorText(error, 'Não foi possível salvar as prioridades.');
      setToast({ text: msg, error: true });
      return;
    }
    setToast({ text: 'Prioridades salvas. As telas do Planejamento usam a lista nova ao abrir de novo.' });
    await reload();
  };

  const salvar = () => {
    setTentouSalvar(true);
    if (erro) return;
    // Renomear ou remover mexe em tarefas: confirma antes.
    if (impacto.renomeadas.some(r => usada(r.de)) || afetadas.length) {
      setConfirmando(true);
      return;
    }
    gravar();
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-200 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 font-['Space_Grotesk'] flex items-center gap-2">
            <Flag className="w-5 h-5 text-rose-600" /> Prioridades das Tarefas
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">Nomes, cores e ordem das prioridades do Planejamento (Minha Rotina).</p>
        </div>
        <button
          onClick={reload}
          disabled={loading || saving}
          title="Recarregar do banco (descarta o que não foi salvo)"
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

      <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-4 text-xs text-slate-700 space-y-1.5">
        <p className="font-bold text-slate-900 flex items-center gap-1.5"><Info className="w-4 h-4 text-blue-700" /> Como funciona</p>
        <ul className="list-disc pl-5 space-y-1 leading-relaxed">
          <li><b>Ordem:</b> é a ordem no seletor de prioridade das tarefas.</li>
          <li><b>Cor:</b> aparece na faixa do cartão, na etiqueta e na bolinha do calendário do mês.</li>
          <li><b>Padrão:</b> a prioridade que já vem marcada numa tarefa nova.</li>
          <li><b>Renomear</b> leva junto todas as tarefas que usam a prioridade. <b>Remover</b> passa essas tarefas para a padrão.</li>
        </ul>
      </div>

      {loadError ? (
        <div className="p-4 rounded-2xl border border-red-200 bg-red-50 text-xs text-red-700 flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" /> {loadError}</div>
      ) : loading && !drafts.length ? (
        <div className="py-10 text-center text-xs text-slate-400">Carregando...</div>
      ) : (
        <>
          <div className="rounded-2xl bg-white border border-slate-200 shadow-2xs">
            <div className="px-4 sm:px-5 py-3 flex items-center justify-between border-b border-slate-100">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Prioridades ({drafts.length})</h3>
              <button onClick={adicionar} className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Adicionar prioridade
              </button>
            </div>

            <div className="hidden md:grid grid-cols-[56px_1fr_150px_90px_80px_36px] gap-2 px-4 sm:px-5 pt-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              <span>Ordem</span><span>Nome</span><span>Cor</span><span>Padrão</span><span className="text-right">Tarefas</span><span />
            </div>

            <div className="divide-y divide-slate-100">
              {drafts.map((d, i) => (
                <div key={d.key} className="px-4 sm:px-5 py-2.5 grid grid-cols-[56px_1fr_36px] md:grid-cols-[56px_1fr_150px_90px_80px_36px] gap-2 items-center">
                  <div className="flex items-center gap-0.5 text-slate-400">
                    <span className="w-5 text-right text-[11px] font-bold text-slate-500">{i + 1}</span>
                    <div className="flex flex-col">
                      <button onClick={() => mover(i, -1)} disabled={i === 0} aria-label={`Subir ${d.nome || 'prioridade'}`} className="hover:text-slate-700 disabled:opacity-30 cursor-pointer"><ArrowUp className="w-3 h-3" /></button>
                      <button onClick={() => mover(i, 1)} disabled={i === drafts.length - 1} aria-label={`Descer ${d.nome || 'prioridade'}`} className="hover:text-slate-700 disabled:opacity-30 cursor-pointer"><ArrowDown className="w-3 h-3" /></button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${PRIORITY_TONES[d.cor].dot}`} aria-hidden />
                    <input value={d.nome} onChange={e => mudar(d.key, { nome: e.target.value })} placeholder="Nome da prioridade" aria-label={`Nome da prioridade ${i + 1}`} className={inputClass} name={`prio_nome_${i}`} />
                  </div>
                  <button onClick={() => remover(d.key)} aria-label={`Remover ${d.nome || 'prioridade'}`} title="Remover prioridade" className="md:order-last p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer justify-self-end">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <select value={d.cor} onChange={e => mudar(d.key, { cor: e.target.value as PriorityTone })} aria-label={`Cor da prioridade ${i + 1}`} className={`${inputClass} col-start-2 md:col-start-auto cursor-pointer`}>
                    {TONE_KEYS.map(t => <option key={t} value={t}>{PRIORITY_TONES[t].label}</option>)}
                  </select>
                  <label className="col-start-2 md:col-start-auto flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                    <input type="radio" name="prio_padrao" checked={d.padrao} onChange={() => marcarPadrao(d.key)} aria-label={`Padrão: ${d.nome || `prioridade ${i + 1}`}`} />
                    {d.padrao ? <span className="font-semibold text-slate-800">Padrão</span> : 'Padrão'}
                  </label>
                  <span className="col-start-2 md:col-start-auto text-[11px] text-slate-500 md:text-right">
                    {d.anterior ? `${cadastros(d.anterior)}` : 'nova'}
                    {d.anterior && <span className="md:hidden"> tarefa(s)</span>}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {tentouSalvar && erro && (
            <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs text-red-700 flex items-center gap-1.5" role="alert">
              <AlertTriangle className="w-4 h-4 shrink-0" /> {erro}
            </div>
          )}

          <div className="sticky bottom-3 flex items-center justify-end gap-2">
            {alterado && <span className="mr-auto text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">Alterações não salvas</span>}
            <button onClick={reload} disabled={!alterado || saving} className="px-4 py-2 border border-slate-200 bg-white rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-40">
              Descartar
            </button>
            <button onClick={salvar} disabled={!alterado || saving} className="px-4 py-2 bg-[#0052cc] hover:bg-[#00478f] text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-40">
              {saving ? 'Salvando...' : 'Salvar alterações'}
            </button>
          </div>
        </>
      )}

      {confirmando && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs" onClick={() => !saving && setConfirmando(false)}>
          <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-sm w-full shadow-xl space-y-4" onClick={e => e.stopPropagation()} role="dialog" aria-label="Confirmar alterações nas prioridades">
            <div>
              <h4 className="text-base font-bold text-slate-900">Isso muda tarefas existentes</h4>
              <ul className="text-xs text-slate-600 mt-2 space-y-1.5 leading-relaxed list-disc pl-4">
                {impacto.renomeadas.filter(r => usada(r.de)).map(r => (
                  <li key={r.de}>{cadastros(r.de)} tarefa(s) com <b>{r.de}</b> (e os dias já gerados) passam a se chamar <b>{r.para}</b>.</li>
                ))}
                {afetadas.map(n => (
                  <li key={n}>{cadastros(n)} tarefa(s) com <b>{n}</b> (e os dias já gerados) passam para <b>{padraoNova}</b>, porque ela foi removida.</li>
                ))}
              </ul>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setConfirmando(false)} disabled={saving} className="flex-1 px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                Cancelar
              </button>
              <button type="button" onClick={gravar} disabled={saving} className="flex-1 px-4 py-2 bg-[#0052cc] hover:bg-[#00478f] text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60">
                {saving ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
