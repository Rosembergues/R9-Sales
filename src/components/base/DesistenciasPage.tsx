import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ClipboardCopy, Loader2, RotateCcw, Search, Trash2, UserX } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { errorText } from '../../lib/errors';
import { isoToBr, todayLocalIso } from '../../lib/dates';
import { stripAccents } from '../../lib/text';
import { labelDe } from '../../lib/baseDefinicoes';
import { useConfigBases } from '../../hooks/useConfigBases';
import {
  desfazerDesistencia, listarDesistencias, mudarStatusDesistencia, ultimaImportacao,
  type DesistenciaRow, type DesistenciaStatus, type ImportacaoRow,
} from '../../lib/baseContatosService';
import { Banner } from './ui';

type Filtro = DesistenciaStatus | 'todas';

const ABAS: { id: Filtro; label: string }[] = [
  { id: 'pendente', label: 'A lançar' },
  { id: 'lancada', label: 'Lançadas' },
  { id: 'confirmada', label: 'Confirmadas pelo Salesforce' },
  { id: 'todas', label: 'Todas' },
];

const dataHora = (iso: string | null) => (iso ? `${isoToBr(iso.slice(0, 10))} ${new Date(iso).toTimeString().slice(0, 5)}` : '—');

/** Menu Base → Desistências: o que foi marcado no hub e precisa ser lançado no Salesforce. */
export const DesistenciasPage: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const { currentUser } = useAuth();
  const { listas } = useConfigBases();
  const [rows, setRows] = useState<DesistenciaRow[]>([]);
  const [ultima, setUltima] = useState<ImportacaoRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [filtro, setFiltro] = useState<Filtro>('pendente');
  const [busca, setBusca] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([listarDesistencias(), ultimaImportacao(todayLocalIso())])
      .then(([d, u]) => { setRows(d); setUltima(u); })
      .catch(err => setErro(errorText(err, 'Erro ao carregar as desistências.')))
      .finally(() => setLoading(false));
  }, []);

  const contagem = useMemo(() => ({
    pendente: rows.filter(r => r.status === 'pendente').length,
    lancada: rows.filter(r => r.status === 'lancada').length,
  }), [rows]);

  const visiveis = useMemo(() => {
    const q = stripAccents(busca.trim()).toLowerCase();
    return rows.filter(r => (filtro === 'todas' || r.status === filtro)
      && (!q || stripAccents(`${r.nome} ${r.oportunidade} ${r.marcado_por_nome}`).toLowerCase().includes(q)));
  }, [rows, filtro, busca]);

  /** Lançada antes do último upload e o Salesforce ainda não mostra Desistente. */
  const naoConfirmou = (r: DesistenciaRow) => r.status === 'lancada' && !!ultima && !!r.lancado_em && r.lancado_em < ultima.criado_em;

  const trocar = (row: DesistenciaRow) => setRows(prev => prev.map(r => (r.id === row.id ? row : r)));
  const rodar = async (acao: () => Promise<void>, ok: string) => {
    setErro(null);
    setAviso(null);
    try {
      await acao();
      setAviso(ok);
    } catch (err) {
      setErro(errorText(err, 'Não foi possível atualizar.'));
    }
  };

  const copiar = async () => {
    const texto = visiveis.map(r => r.oportunidade).join('\n');
    try {
      await navigator.clipboard.writeText(texto);
      setAviso(`${visiveis.length} oportunidades copiadas.`);
    } catch {
      setErro('Não foi possível copiar. Selecione e copie a coluna Oportunidade.');
    }
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-gray-900 font-['Space_Grotesk']">Desistências</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Marcadas pela ação rápida da Base. Lance no Salesforce e marque aqui; no próximo upload, quem já aparece como Desistente é confirmado sozinho.
          </p>
        </div>
        <button onClick={copiar} disabled={!visiveis.length} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 cursor-pointer">
          <ClipboardCopy className="w-3.5 h-3.5" /> Copiar oportunidades
        </button>
      </div>

      {erro && <Banner tone="red" onClose={() => setErro(null)}>{erro}</Banner>}
      {aviso && <Banner tone="green" onClose={() => setAviso(null)}>{aviso}</Banner>}

      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm">
        <div className="p-3 border-b border-gray-100 flex flex-wrap items-center gap-2">
          <div className="flex bg-gray-100 rounded-xl p-1 overflow-x-auto">
            {ABAS.map(a => (
              <button key={a.id} onClick={() => setFiltro(a.id)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${filtro === a.id ? 'bg-white text-[#0052cc] shadow-sm' : 'text-gray-600'}`}>
                {a.label}
                {a.id === 'pendente' && contagem.pendente > 0 && <span className="ml-1.5 text-[11px] text-gray-400">{contagem.pendente}</span>}
                {a.id === 'lancada' && contagem.lancada > 0 && <span className="ml-1.5 text-[11px] text-gray-400">{contagem.lancada}</span>}
              </button>
            ))}
          </div>
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar candidato, oportunidade ou quem marcou"
              className="w-full h-9 pl-9 pr-3 rounded-xl border border-gray-200 text-xs outline-none focus:ring-2 focus:ring-blue-100 focus:border-[#0052cc]" />
          </div>
        </div>

        {loading ? (
          <p className="py-16 text-center text-xs text-gray-400"><Loader2 className="w-4 h-4 animate-spin inline mr-1" /> Carregando...</p>
        ) : visiveis.length === 0 ? (
          <div className="py-16 text-center">
            <UserX className="w-8 h-8 text-gray-300 mx-auto" />
            <p className="text-sm font-semibold text-gray-600 mt-2">{filtro === 'pendente' ? 'Nenhuma desistência para lançar' : 'Nada por aqui'}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-gray-400 border-b border-gray-100">
                  <th className="px-4 py-2.5 font-semibold">Candidato</th>
                  <th className="px-4 py-2.5 font-semibold">Oportunidade</th>
                  <th className="px-4 py-2.5 font-semibold">Motivo</th>
                  <th className="px-4 py-2.5 font-semibold">Marcado por</th>
                  <th className="px-4 py-2.5 font-semibold">Situação</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {visiveis.map(r => {
                  const meu = r.marcado_por === currentUser?.id;
                  return (
                    <tr key={r.id} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/60 align-top">
                      <td className="px-4 py-3 font-semibold text-gray-900">{r.nome || '—'}</td>
                      <td className="px-4 py-3 text-gray-700 whitespace-nowrap font-mono">{r.oportunidade}</td>
                      <td className="px-4 py-3 text-gray-700">
                        {labelDe(listas.motivos, r.motivo)}
                        {r.observacao && <div className="text-gray-400 mt-0.5 max-w-[260px]">{r.observacao}</div>}
                      </td>
                      <td className="px-4 py-3 text-gray-700 whitespace-nowrap">{r.marcado_por_nome || '—'}<div className="text-gray-400">{dataHora(r.marcado_em)}</div></td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {r.status === 'pendente' && <span className="px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-amber-50 text-amber-800 border-amber-200">A lançar</span>}
                        {r.status === 'lancada' && (
                          <>
                            <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${naoConfirmou(r) ? 'bg-red-50 text-red-700 border-red-200' : 'bg-blue-50 text-blue-700 border-blue-200'}`}>
                              {naoConfirmou(r) ? 'Salesforce ainda não mostra' : 'Lançada'}
                            </span>
                            <div className="text-gray-400 mt-0.5">{r.lancado_por_nome || '—'} · {dataHora(r.lancado_em)}</div>
                          </>
                        )}
                        {r.status === 'confirmada' && (
                          <>
                            <span className="px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-emerald-50 text-emerald-700 border-emerald-200">Confirmada</span>
                            <div className="text-gray-400 mt-0.5">{dataHora(r.confirmado_em)}</div>
                          </>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {canManage && r.status === 'pendente' && (
                            <button onClick={() => rodar(async () => trocar(await mudarStatusDesistencia(r.id, 'lancada')), `${r.nome} marcado como lançado no Salesforce.`)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0052cc] text-white text-[11px] font-bold hover:bg-[#0045ad] cursor-pointer whitespace-nowrap">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Lancei no Salesforce
                            </button>
                          )}
                          {canManage && r.status !== 'pendente' && (
                            <button title="Voltar para A lançar" aria-label="Voltar para A lançar" onClick={() => rodar(async () => trocar(await mudarStatusDesistencia(r.id, 'pendente')), `${r.nome} voltou para A lançar.`)}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-[#0052cc] hover:bg-blue-50 cursor-pointer"><RotateCcw className="w-3.5 h-3.5" /></button>
                          )}
                          {(canManage || meu) && r.status === 'pendente' && (
                            <button title="Desfazer (não desistiu)" aria-label="Desfazer desistência"
                              onClick={() => { if (window.confirm(`Desfazer a desistência de ${r.nome}? Ele volta a entrar nas próximas divisões.`)) void rodar(async () => { await desfazerDesistencia(r.id); setRows(prev => prev.filter(x => x.id !== r.id)); }, 'Desistência desfeita.'); }}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default DesistenciasPage;
