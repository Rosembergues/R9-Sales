import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Check, GraduationCap, Info, Plus, RotateCw, Trash2, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { errorText } from '../../lib/errors';
import { type CursoCoordenacao, validarCursos } from '../../lib/coordenacao';
import { coordenacaoError, invalidateCoordenacaoConfig, loadCoordenacaoConfig } from '../../hooks/useCoordenacaoCursos';

/** Linha em edição: a meta fica como texto para aceitar vazio e vírgula. */
interface Draft {
  key: string;
  curso: string;
  coordenador: string;
  meta: string;
}

const novaChave = () => `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const metaTexto = (v: number | null) => (v === null ? '' : String(v).replace('.', ','));
const parseMeta = (texto: string): number | null => {
  const bruto = texto.trim();
  // "1.234,5" (pt-BR) ou "110.4" (ponto decimal).
  const t = bruto.includes(',') ? bruto.replace(/\./g, '').replace(',', '.') : bruto;
  return t === '' ? null : Number(t);
};
// O crescimento aparece em % (20) e é gravado como fator (1,2).
const fatorParaPct = (f: number) => String(Math.round((f - 1) * 1000) / 10).replace('.', ',');
const pctParaFator = (texto: string) => {
  const t = texto.trim().replace(',', '.');
  return t === '' ? NaN : 1 + Number(t) / 100;
};

const toDrafts = (cursos: CursoCoordenacao[]): Draft[] =>
  cursos.map(c => ({ key: novaChave(), curso: c.curso, coordenador: c.coordenador, meta: metaTexto(c.metaFechamento) }));

const fromDrafts = (drafts: Draft[]): CursoCoordenacao[] =>
  drafts.map(d => ({
    curso: d.curso.trim().replace(/\s+/g, ' ').toUpperCase(),
    coordenador: d.coordenador.trim().replace(/\s+/g, ' ').toUpperCase(),
    metaFechamento: parseMeta(d.meta),
  }));

const inputClass = 'w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:border-blue-500';

export const CoordenacaoCursosPage: React.FC = () => {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [crescimento, setCrescimento] = useState('20');
  /** O que está gravado, para saber se há alterações. */
  const [saved, setSaved] = useState<{ cursos: CursoCoordenacao[]; crescimento: string }>({ cursos: [], crescimento: '20' });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [tentouSalvar, setTentouSalvar] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    invalidateCoordenacaoConfig();
    try {
      const cfg = await loadCoordenacaoConfig();
      const pct = fatorParaPct(cfg.fatorCrescimento);
      setDrafts(toDrafts(cfg.cursos));
      setCrescimento(pct);
      setSaved({ cursos: cfg.cursos, crescimento: pct });
      setLoadError(null);
      setTentouSalvar(false);
    } catch (err) {
      setLoadError(errorText(err, 'Não foi possível carregar os cursos.'));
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

  const atual = useMemo(() => fromDrafts(drafts), [drafts]);
  const fator = pctParaFator(crescimento);
  const erros = useMemo(() => validarCursos(atual, fator), [atual, fator]);
  const alterado = crescimento !== saved.crescimento || JSON.stringify(atual) !== JSON.stringify(saved.cursos);

  const mudar = (key: string, patch: Partial<Draft>) => setDrafts(ds => ds.map(d => (d.key === key ? { ...d, ...patch } : d)));
  const mover = (index: number, delta: number) =>
    setDrafts(ds => {
      const alvo = index + delta;
      if (alvo < 0 || alvo >= ds.length) return ds;
      const next = [...ds];
      [next[index], next[alvo]] = [next[alvo], next[index]];
      return next;
    });
  const remover = (key: string) => setDrafts(ds => ds.filter(d => d.key !== key));
  const adicionar = () => setDrafts(ds => [...ds, { key: novaChave(), curso: '', coordenador: '', meta: '' }]);

  const salvar = async () => {
    setTentouSalvar(true);
    if (erros.length) return;
    setSaving(true);
    const { error } = await supabase.rpc('salvar_cursos_coordenacao', {
      p_cursos: atual.map(c => ({ curso: c.curso, coordenador: c.coordenador, meta_fechamento: c.metaFechamento })),
      p_fator: fator,
    });
    setSaving(false);
    if (error) {
      setToast({ text: errorText(coordenacaoError(error), 'Não foi possível salvar os cursos.'), error: true });
      return;
    }
    setToast({ text: `${atual.length} cursos salvos. As ferramentas da Coordenação já usam a lista nova.` });
    await reload();
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-200 max-w-5xl">
      {/* Topo */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 font-['Space_Grotesk'] flex items-center gap-2">
            <GraduationCap className="w-5 h-5 text-teal-700" /> Cursos da Coordenação
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">Cursos, coordenadores e metas de fechamento usados em Ferramentas → Coordenação.</p>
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

      <div className="rounded-2xl border border-teal-100 bg-teal-50/60 p-4 text-xs text-slate-700 space-y-1.5">
        <p className="font-bold text-slate-900 flex items-center gap-1.5"><Info className="w-4 h-4 text-teal-700" /> Como funciona</p>
        <ul className="list-disc pl-5 space-y-1 leading-relaxed">
          <li><b>Curso:</b> escreva como vem nas planilhas (acentos e maiúsculas não importam). Curso fora da lista é ignorado nas duas ferramentas.</li>
          <li><b>Ordem:</b> é a ordem das linhas na arte do Desempenho de Cursos e das pastas no .zip das Planilhas por Curso.</li>
          <li><b>Meta de fechamento:</b> a meta do ciclo. Deixe vazia para usar a coluna META FECH da planilha de indicadores.</li>
          <li><b>Crescimento:</b> a Meta Dia é o que o curso tinha feito nesta data no ano anterior (AA) mais esse percentual.</li>
        </ul>
      </div>

      {loadError ? (
        <div className="p-4 rounded-2xl border border-red-200 bg-red-50 text-xs text-red-700 flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" /> {loadError}</div>
      ) : loading && !drafts.length ? (
        <div className="py-10 text-center text-xs text-slate-400">Carregando...</div>
      ) : (
        <>
          <div className="rounded-2xl bg-white border border-slate-200 shadow-2xs p-4 flex flex-wrap items-center gap-2 text-xs">
            <label htmlFor="coord_crescimento" className="font-semibold text-slate-700">Crescimento sobre o ano anterior</label>
            <input
              id="coord_crescimento"
              value={crescimento}
              onChange={e => setCrescimento(e.target.value)}
              inputMode="decimal"
              className="w-20 px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm text-right focus:outline-none focus:border-blue-500"
              name="coord_crescimento"
            />
            <span className="text-slate-500">% {fator > 0 && <>(Meta Dia = AA × {String(Math.round(fator * 1000) / 1000).replace('.', ',')})</>}</span>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 shadow-2xs">
            <div className="px-4 sm:px-5 py-3 flex items-center justify-between border-b border-slate-100">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Cursos ({drafts.length})</h3>
              <button onClick={adicionar} className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Adicionar curso
              </button>
            </div>

            <div className="hidden md:grid grid-cols-[56px_1fr_180px_120px_36px] gap-2 px-4 sm:px-5 pt-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              <span>Ordem</span><span>Curso</span><span>Coordenador</span><span>Meta fech.</span><span />
            </div>

            <div className="divide-y divide-slate-100">
              {drafts.map((d, i) => (
                <div key={d.key} className="px-4 sm:px-5 py-2.5 grid grid-cols-[56px_1fr_36px] md:grid-cols-[56px_1fr_180px_120px_36px] gap-2 items-center">
                  <div className="flex items-center gap-0.5 text-slate-400">
                    <span className="w-5 text-right text-[11px] font-bold text-slate-500">{i + 1}</span>
                    <div className="flex flex-col">
                      <button onClick={() => mover(i, -1)} disabled={i === 0} aria-label={`Subir ${d.curso || 'curso'}`} className="hover:text-slate-700 disabled:opacity-30 cursor-pointer"><ArrowUp className="w-3 h-3" /></button>
                      <button onClick={() => mover(i, 1)} disabled={i === drafts.length - 1} aria-label={`Descer ${d.curso || 'curso'}`} className="hover:text-slate-700 disabled:opacity-30 cursor-pointer"><ArrowDown className="w-3 h-3" /></button>
                    </div>
                  </div>
                  <input value={d.curso} onChange={e => mudar(d.key, { curso: e.target.value })} placeholder="Nome do curso" aria-label={`Curso da linha ${i + 1}`} className={`${inputClass} uppercase`} name={`coord_curso_${i}`} />
                  <button onClick={() => remover(d.key)} aria-label={`Remover ${d.curso || 'curso'}`} title="Remover curso" className="md:order-last p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer justify-self-end">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <input value={d.coordenador} onChange={e => mudar(d.key, { coordenador: e.target.value })} placeholder="Coordenador" aria-label={`Coordenador da linha ${i + 1}`} className={`${inputClass} uppercase col-start-2 md:col-start-auto`} name={`coord_coordenador_${i}`} />
                  <input value={d.meta} onChange={e => mudar(d.key, { meta: e.target.value })} placeholder="da planilha" inputMode="decimal" aria-label={`Meta de fechamento da linha ${i + 1}`} title="Vazio = usa a META FECH da planilha" className={`${inputClass} text-right col-start-2 md:col-start-auto`} name={`coord_meta_${i}`} />
                </div>
              ))}
            </div>
          </div>

          {tentouSalvar && erros.length > 0 && (
            <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs text-red-700 space-y-1">
              <p className="font-bold flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" /> Corrija antes de salvar:</p>
              <ul className="list-disc pl-5">{erros.map(e => <li key={e}>{e}</li>)}</ul>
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
    </div>
  );
};
