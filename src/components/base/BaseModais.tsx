import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, MessageCircle, CheckCircle2, ShoppingCart, CalendarClock, UserX, FileCheck2 } from 'lucide-react';
import { errorText } from '../../lib/errors';
import { isoToBr } from '../../lib/dates';
import { labelDe, nomeDaBase, opcoesEmUso, type Listas } from '../../lib/baseDefinicoes';
import { useConfigBases } from '../../hooks/useConfigBases';
import { historicoDoCandidato, marcarDesistencia, type ContatoRow, type DesistenciaRow, type DocumentosRow } from '../../lib/baseContatosService';
import { usePaymentPromises } from '../../hooks/usePaymentPromises';
import { PromiseFormModal } from '../sales/PaymentPromisesPage';
import type { Profile } from '../../types';
import { Banner, Modal } from './ui';

const ACAO_LABEL: Record<string, { label: string; icon: React.ReactNode; cls: string }> = {
  venda: { label: 'Virou venda', icon: <ShoppingCart className="w-3 h-3" />, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  promessa: { label: 'Promessa de pagamento', icon: <CalendarClock className="w-3 h-3" />, cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  desistente: { label: 'Desistente', icon: <UserX className="w-3 h-3" />, cls: 'bg-red-50 text-red-700 border-red-200' },
};

export const AcaoSelo: React.FC<{ acao: string }> = ({ acao }) => {
  const a = ACAO_LABEL[acao];
  if (!a) return null;
  return <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${a.cls}`}>{a.icon}{a.label}</span>;
};

/** Resumo de um contato em uma linha: "Mensagem · Ligou: caixa postal · Parecer". */
export const resumoContato = (c: Pick<ContatoRow, 'mensagem' | 'ligacao' | 'parecer'>, listas: Listas) =>
  [c.mensagem && 'Mensagem enviada', c.ligacao && `Ligação: ${labelDe(listas.ligacao, c.ligacao)}`, c.parecer && labelDe(listas.parecer, c.parecer)].filter(Boolean).join(' · ');

// ---------------------------------------------------------------------------

export const HistoricoModal: React.FC<{ oportunidade: string; nome: string; documentos: DocumentosRow | null; desistencia: DesistenciaRow | null; onClose: () => void }> = ({ oportunidade, nome, documentos, desistencia, onClose }) => {
  const config = useConfigBases();
  const [rows, setRows] = useState<ContatoRow[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    historicoDoCandidato(oportunidade).then(setRows).catch(err => setErro(errorText(err, 'Erro ao carregar o histórico.')));
  }, [oportunidade]);

  return (
    <Modal title={`Histórico · ${nome || oportunidade}`} subtitle={`Oportunidade ${oportunidade}`} onClose={onClose} wide>
      {erro && <Banner tone="red">{erro}</Banner>}
      {desistencia && (
        <div className="mb-3"><Banner tone="amber">
          Desistência marcada por {desistencia.marcado_por_nome || 'alguém'} em {isoToBr(desistencia.marcado_em.slice(0, 10))}: {labelDe(config.listas.motivos, desistencia.motivo)}
          {desistencia.observacao && ` (${desistencia.observacao})`}
          {desistencia.status === 'lancada' && ' · lançada no Salesforce'}
          {desistencia.status === 'confirmada' && ' · confirmada pelo Salesforce'}
        </Banner></div>
      )}
      {documentos && (documentos.pendentes.length > 0 || documentos.em_analise) && (
        <p className="mb-3 text-xs text-gray-600">
          <FileCheck2 className="w-3.5 h-3.5 inline mr-1 text-[#0052cc]" />
          {documentos.em_analise ? 'Documentação em análise' : `Faltam: ${documentos.pendentes.map(d => labelDe(config.listas.documentos, d)).join(', ')}`}
          <span className="text-gray-400"> · atualizado por {documentos.atualizado_por_nome || '—'} em {isoToBr(documentos.atualizado_em.slice(0, 10))}</span>
        </p>
      )}
      {!rows && !erro && <p className="py-8 text-center text-xs text-gray-400"><Loader2 className="w-4 h-4 animate-spin inline mr-1" /> Carregando...</p>}
      {rows && rows.length === 0 && <p className="py-8 text-center text-xs text-gray-400">Ninguém registrou contato com este candidato ainda.</p>}
      {rows && rows.length > 0 && (
        <ol className="space-y-2">
          {rows.map(r => (
            <li key={r.id} className="rounded-xl border border-gray-200 p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-gray-900">{isoToBr(r.data_base)}</span>
                <span className="text-gray-600">{r.consultor_nome || '—'}</span>
                {r.base && <span className="px-1.5 py-0.5 rounded-md bg-gray-100 text-gray-600 text-[10px] font-semibold">{nomeDaBase(config, r.base)}</span>}
                <AcaoSelo acao={r.acao} />
              </div>
              <p className="text-xs text-gray-700 mt-1">{resumoContato(r, config.listas) || <span className="text-gray-400">Sem mensagem nem ligação</span>}</p>
              {r.observacao && <p className="text-xs text-gray-500 mt-0.5 italic">"{r.observacao}"</p>}
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
};

// ---------------------------------------------------------------------------

export const DocumentosModal: React.FC<{
  nome: string;
  documentos: DocumentosRow | null;
  onClose: () => void;
  onSave: (pendentes: string[], emAnalise: boolean, observacao: string) => Promise<void>;
}> = ({ nome, documentos, onClose, onSave }) => {
  const { listas } = useConfigBases();
  const [pendentes, setPendentes] = useState<string[]>(documentos?.pendentes ?? []);
  const opcoes = opcoesEmUso(listas.documentos, documentos?.pendentes);
  const [emAnalise, setEmAnalise] = useState(documentos?.em_analise ?? false);
  const [obs, setObs] = useState(documentos?.observacao ?? '');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const toggle = (id: string) => setPendentes(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));
  const salvar = async () => {
    setSalvando(true);
    setErro(null);
    try {
      await onSave(opcoes.map(d => d.id).filter(id => pendentes.includes(id)), emAnalise, obs);
      onClose();
    } catch (err) {
      setErro(errorText(err, 'Não foi possível salvar os documentos.'));
      setSalvando(false);
    }
  };

  return (
    <Modal
      title={`Documentos pendentes · ${nome}`}
      subtitle="Marque o que ainda falta. Fica guardado para os próximos dias."
      onClose={onClose}
      footer={<>
        <button onClick={onClose} className="px-4 py-2.5 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-200 cursor-pointer">Cancelar</button>
        <button onClick={salvar} disabled={salvando} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0052cc] text-white text-xs font-bold hover:bg-[#0045ad] disabled:opacity-60 cursor-pointer">
          {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Salvar
        </button>
      </>}
    >
      {erro && <div className="mb-3"><Banner tone="red">{erro}</Banner></div>}
      <div className="flex gap-2 mb-3">
        <button onClick={() => setPendentes(opcoesEmUso(listas.documentos).map(d => d.id))} className="px-2.5 py-1 rounded-lg border border-gray-200 text-[11px] font-semibold text-gray-600 hover:bg-gray-50 cursor-pointer">Falta tudo</button>
        <button onClick={() => setPendentes([])} className="px-2.5 py-1 rounded-lg border border-gray-200 text-[11px] font-semibold text-gray-600 hover:bg-gray-50 cursor-pointer">Limpar</button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {opcoes.map(d => (
          <label key={d.id} className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer ${pendentes.includes(d.id) ? 'border-amber-300 bg-amber-50 text-amber-900 font-semibold' : 'border-gray-200 text-gray-700'}`}>
            <input type="checkbox" checked={pendentes.includes(d.id)} onChange={() => toggle(d.id)} className="accent-amber-600" />
            {d.label}
          </label>
        ))}
      </div>
      <label className="mt-3 flex items-center gap-2 px-3 py-2 rounded-xl border border-gray-200 text-xs cursor-pointer">
        <input type="checkbox" checked={emAnalise} onChange={e => setEmAnalise(e.target.checked)} className="accent-[#0052cc]" />
        Documentação entregue, <b>em análise</b>
      </label>
      <textarea value={obs} onChange={e => setObs(e.target.value)} rows={2} placeholder="Observação (opcional)"
        className="mt-3 w-full px-3 py-2 rounded-xl border border-gray-200 text-xs outline-none resize-none focus:ring-2 focus:ring-blue-100 focus:border-[#0052cc]" />
    </Modal>
  );
};

// ---------------------------------------------------------------------------

export const DesistenciaModal: React.FC<{
  oportunidade: string;
  nome: string;
  userId: string;
  onClose: () => void;
  onDone: (row: DesistenciaRow) => Promise<void>;
}> = ({ oportunidade, nome, userId, onClose, onDone }) => {
  const { listas } = useConfigBases();
  const [motivo, setMotivo] = useState('');
  const [obs, setObs] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const salvar = async () => {
    if (!motivo) return setErro('Escolha o motivo da desistência.');
    if (motivo === 'outro' && !obs.trim()) return setErro('Escreva o motivo na observação.');
    setSalvando(true);
    setErro(null);
    try {
      const row = await marcarDesistencia(oportunidade, nome, motivo, obs, userId);
      await onDone(row);
      onClose();
    } catch (err) {
      setErro(errorText(err, 'Não foi possível marcar a desistência.'));
      setSalvando(false);
    }
  };

  return (
    <Modal
      title={`Desistência · ${nome}`}
      subtitle="Vai para a lista de desistências a lançar no Salesforce e sai das próximas divisões."
      onClose={onClose}
      footer={<>
        <button onClick={onClose} className="px-4 py-2.5 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-200 cursor-pointer">Cancelar</button>
        <button onClick={salvar} disabled={salvando} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-60 cursor-pointer">
          {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserX className="w-4 h-4" />} Marcar desistência
        </button>
      </>}
    >
      {erro && <div className="mb-3"><Banner tone="red">{erro}</Banner></div>}
      <p className="text-xs font-bold text-gray-800 mb-2">Motivo</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {opcoesEmUso(listas.motivos).map(m => (
          <button key={m.id} onClick={() => setMotivo(m.id)}
            className={`px-3 py-2 rounded-xl border text-xs text-left cursor-pointer ${motivo === m.id ? 'border-red-300 bg-red-50 text-red-800 font-semibold' : 'border-gray-200 text-gray-700 hover:bg-gray-50'}`}>
            {m.label}
          </button>
        ))}
      </div>
      <textarea value={obs} onChange={e => setObs(e.target.value)} rows={2} placeholder="Observação (opcional)"
        className="mt-3 w-full px-3 py-2 rounded-xl border border-gray-200 text-xs outline-none resize-none focus:ring-2 focus:ring-blue-100 focus:border-[#0052cc]" />
    </Modal>
  );
};

// ---------------------------------------------------------------------------

/** Promessa de Pagamento já preenchida com o candidato da base. */
export const PromessaRapida: React.FC<{
  oportunidade: string;
  nome: string;
  celular: string;
  consultants: Profile[];
  userId: string;
  onClose: () => void;
  onDone: (promiseId: string) => Promise<void>;
}> = ({ oportunidade, nome, celular, consultants, userId, onClose, onDone }) => {
  const { save } = usePaymentPromises();
  const initial = useMemo(() => ({
    seller_id: userId, opportunity_number: oportunidade, candidate_name: nome, candidate_phone: celular, main_product: 'Graduação' as const,
  }), [userId, oportunidade, nome, celular]);
  return (
    <PromiseFormModal
      promise={null}
      initial={initial}
      consultants={consultants}
      currentUserId={userId}
      onClose={onClose}
      onSave={async input => {
        const res = await save(input);
        if (res.ok) {
          await onDone(res.row.id);
          onClose();
        }
        return res;
      }}
    />
  );
};

export const WhatsappLink: React.FC<{ href: string | null }> = ({ href }) =>
  href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" title="Abrir no WhatsApp" aria-label="Abrir no WhatsApp" className="text-emerald-600 hover:text-emerald-700">
      <MessageCircle className="w-3.5 h-3.5" />
    </a>
  ) : null;
