import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Gauge, RotateCw, X } from 'lucide-react';
import { errorText } from '../../lib/errors';
import { recarregarLimites, salvarLimites } from '../../hooks/useLimites';
import { LIMITES_PADRAO, problemaLimites, type FaixaCor, type Limites } from '../../lib/limites';

type FaixaKey = 'home' | 'coordenacao' | 'relatorio';
type Draft = Record<`${FaixaKey}_${keyof FaixaCor}` | 'logoutHoras' | 'atrasoRelatorioDias', string>;

const FAIXAS: { key: FaixaKey; titulo: string; onde: string }[] = [
  { key: 'home', titulo: 'Home e Desempenho', onde: 'Quadros oficiais da Home, % da meta e Pacing do Desempenho.' },
  { key: 'coordenacao', titulo: 'Desempenho por Curso', onde: 'Tabela e arte da Coordenação.' },
  { key: 'relatorio', titulo: 'Relatório Semanal', onde: 'Cor do % da meta nas tabelas dos slides.' },
];

const toDraft = (l: Limites): Draft => ({
  home_verde: String(l.home.verde),
  home_amarelo: String(l.home.amarelo),
  coordenacao_verde: String(l.coordenacao.verde),
  coordenacao_amarelo: String(l.coordenacao.amarelo),
  relatorio_verde: String(l.relatorio.verde),
  relatorio_amarelo: String(l.relatorio.amarelo),
  logoutHoras: String(l.logoutHoras),
  atrasoRelatorioDias: String(l.atrasoRelatorioDias),
});

const n = (v: string) => (v.trim() === '' ? NaN : Number(v.trim().replace(',', '.')));
const fromDraft = (d: Draft): Limites => ({
  home: { verde: n(d.home_verde), amarelo: n(d.home_amarelo) },
  coordenacao: { verde: n(d.coordenacao_verde), amarelo: n(d.coordenacao_amarelo) },
  relatorio: { verde: n(d.relatorio_verde), amarelo: n(d.relatorio_amarelo) },
  logoutHoras: n(d.logoutHoras),
  atrasoRelatorioDias: n(d.atrasoRelatorioDias),
});

const inputClass = 'w-20 px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-800 text-right focus:outline-none focus:border-blue-500';

const Numero: React.FC<{ label: string; aria?: string; value: string; onChange: (v: string) => void; sufixo: string }> = ({ label, aria, value, onChange, sufixo }) => (
  <label className="flex items-center gap-1.5 text-xs text-slate-600">
    <span className="whitespace-nowrap">{label}</span>
    <input value={value} onChange={e => onChange(e.target.value)} inputMode="decimal" aria-label={aria ?? label} className={inputClass} />
    <span className="text-slate-400">{sufixo}</span>
  </label>
);

export const LimitesPage: React.FC = () => {
  const [salvo, setSalvo] = useState<Limites>(LIMITES_PADRAO);
  const [draft, setDraft] = useState<Draft>(toDraft(LIMITES_PADRAO));
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [tentouSalvar, setTentouSalvar] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const l = await recarregarLimites();
      setSalvo(l);
      setDraft(toDraft(l));
      setLoadError(null);
      setTentouSalvar(false);
    } catch (err) {
      setLoadError(errorText(err, 'Não foi possível carregar os limites.'));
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

  const atual = useMemo(() => fromDraft(draft), [draft]);
  const erro = problemaLimites(atual);
  const alterado = JSON.stringify(draft) !== JSON.stringify(toDraft(salvo));
  const ehPadrao = JSON.stringify(draft) === JSON.stringify(toDraft(LIMITES_PADRAO));
  const set = (k: keyof Draft) => (v: string) => setDraft(d => ({ ...d, [k]: v }));

  const salvar = async () => {
    setTentouSalvar(true);
    if (erro) return;
    setSaving(true);
    try {
      await salvarLimites(atual);
      setSalvo(atual);
      setTentouSalvar(false);
      setToast({ text: 'Limites salvos. Já valem para você; para os demais, na próxima vez que abrirem o site.' });
    } catch (err) {
      setToast({ text: errorText(err, 'Não foi possível salvar os limites.'), error: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-200 max-w-3xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 font-['Space_Grotesk'] flex items-center gap-2">
            <Gauge className="w-5 h-5 text-amber-600" /> Limites e Alertas
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">Quando cada número fica verde, amarelo ou vermelho, e outros limites do site.</p>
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

      {loadError && (
        <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {loadError} Mostrando os últimos valores conhecidos.
        </div>
      )}

      <section className="rounded-2xl bg-white border border-slate-200 shadow-2xs">
        <div className="px-4 sm:px-5 py-3 border-b border-slate-100">
          <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Cores pelo % da meta</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">Verde a partir do primeiro número; amarelo a partir do segundo; vermelho abaixo dele.</p>
        </div>
        <div className="divide-y divide-slate-100">
          {FAIXAS.map(f => {
            const verde = draft[`${f.key}_verde`];
            const amarelo = draft[`${f.key}_amarelo`];
            return (
              <div key={f.key} className="px-4 sm:px-5 py-3 flex flex-col md:flex-row md:items-center gap-3">
                <div className="md:w-48 shrink-0">
                  <p className="text-xs font-bold text-slate-800">{f.titulo}</p>
                  <p className="text-[11px] text-slate-500">{f.onde}</p>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <Numero label="Verde a partir de" aria={`Verde a partir de (${f.titulo})`} value={verde} onChange={set(`${f.key}_verde`)} sufixo="%" />
                  <Numero label="Amarelo a partir de" aria={`Amarelo a partir de (${f.titulo})`} value={amarelo} onChange={set(`${f.key}_amarelo`)} sufixo="%" />
                </div>
                <div className="flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap md:ml-auto" aria-hidden>
                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">≥ {verde || '?'}%</span>
                  <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">≥ {amarelo || '?'}%</span>
                  <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700">&lt; {amarelo || '?'}%</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl bg-white border border-slate-200 shadow-2xs">
        <div className="px-4 sm:px-5 py-3 border-b border-slate-100">
          <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Outros limites</h3>
        </div>
        <div className="divide-y divide-slate-100">
          <div className="px-4 sm:px-5 py-3 flex flex-col md:flex-row md:items-center gap-3">
            <div className="md:w-48 shrink-0">
              <p className="text-xs font-bold text-slate-800">Saída automática</p>
              <p className="text-[11px] text-slate-500">Encerra a sessão depois desse tempo sem usar o site (1 a 24 horas).</p>
            </div>
            <Numero label="Saída automática depois de" value={draft.logoutHoras} onChange={set('logoutHoras')} sufixo="horas sem uso" />
          </div>
          <div className="px-4 sm:px-5 py-3 flex flex-col md:flex-row md:items-center gap-3">
            <div className="md:w-48 shrink-0">
              <p className="text-xs font-bold text-slate-800">Atraso no Relatório Semanal</p>
              <p className="text-[11px] text-slate-500">Importação mais velha que isso (antes da data da reunião) não entra nos slides (1 a 30 dias).</p>
            </div>
            <Numero label="Aceitar importação de até" value={draft.atrasoRelatorioDias} onChange={set('atrasoRelatorioDias')} sufixo="dias antes" />
          </div>
        </div>
      </section>

      {tentouSalvar && erro && (
        <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs text-red-700 flex items-center gap-1.5" role="alert">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {erro}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {alterado && <span className="mr-auto text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">Alterações não salvas</span>}
        <button onClick={() => setDraft(toDraft(LIMITES_PADRAO))} disabled={ehPadrao || saving} className="px-4 py-2 border border-slate-200 bg-white rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-40">
          Restaurar padrão
        </button>
        <button onClick={() => setDraft(toDraft(salvo))} disabled={!alterado || saving} className="px-4 py-2 border border-slate-200 bg-white rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-40">
          Descartar
        </button>
        <button onClick={salvar} disabled={!alterado || saving} className="px-4 py-2 bg-[#0052cc] hover:bg-[#00478f] text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-40">
          {saving ? 'Salvando...' : 'Salvar limites'}
        </button>
      </div>
    </div>
  );
};
