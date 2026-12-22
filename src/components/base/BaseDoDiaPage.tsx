import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Check, Copy, Download, FileCheck2, History, Inbox, Loader2, MessageSquare, RefreshCw, Search, ShoppingCart, UserX } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { errorText } from '../../lib/errors';
import { daysBetween, isoToBr, todayLocalIso } from '../../lib/dates';
import { stripAccents } from '../../lib/text';
import { downloadBlob } from '../../lib/download';
import { buildXlsx } from '../../lib/simpleXlsx';
import { planilhaDaBase, resumoDocumentos, telefones } from '../../lib/baseColunas';
import { basesDoDia } from '../../lib/baseBackup';
import { basesAtivas, definicaoDaBase, nomeDaBase, nomeDaColuna, opcoesEmUso, type BaseDef, type ColunaId, type ConfigBases } from '../../lib/baseDefinicoes';
import { useConfigBases } from '../../hooks/useConfigBases';
import { whatsappLink } from '../../lib/paymentPromises';
import { fdiDaVenda, modalidadeDaVenda, turnoDaVenda } from '../../lib/baseContatos';
import type { Profile, Sale } from '../../types';
import { NewSaleModal } from '../sales/NewSaleModal';
import { useBaseDoDia, type BaseDoDiaState, type CandidatoDoDia } from './useBaseDoDia';
import { AcaoSelo, DesistenciaModal, DocumentosModal, HistoricoModal, PromessaRapida, WhatsappLink, resumoContato } from './BaseModais';
import { Banner } from './ui';

type Escopo = 'minha' | 'equipe' | 'sem_consultor' | string;
type Situacao = 'todos' | 'sem_contato' | 'contatados';
type Janela = { tipo: 'historico' | 'documentos' | 'desistencia' | 'promessa' | 'venda'; c: CandidatoDoDia };

const PAGINA = 60;
const chaveBusca = (v: string) => stripAccents(v).toLowerCase();
/** Houve contato de fato (mensagem ou ligação). */
const falou = (c: { mensagem: boolean; ligacao: string }) => c.mensagem || !!c.ligacao;

/** Menu Base → Base do dia: a lista de cada consultor, com contatos, histórico e ações rápidas. */
export const BaseDoDiaPage: React.FC = () => {
  const { currentUser, profiles } = useAuth();
  const userId = currentUser?.id ?? '';
  const st = useBaseDoDia(userId);
  const config = useConfigBases();
  const [escolhida, setBase] = useState<string | null>(null);
  const [escopo, setEscopo] = useState<Escopo>('minha');
  const [situacao, setSituacao] = useState<Situacao>('todos');
  const [busca, setBusca] = useState('');
  const [limite, setLimite] = useState(PAGINA);
  const [janela, setJanela] = useState<Janela | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  // As bases ligadas e as que têm candidato neste dia (uma base desligada depois não some da lista).
  const abas = useMemo(() => {
    const doDia = basesDoDia(st.candidatos.flatMap(c => c.linhas), config);
    const ligadas = basesAtivas(config).map(b => b.id);
    return [...config.bases.map(b => b.id).filter(id => ligadas.includes(id) || doDia.includes(id)), ...doDia.filter(id => !config.bases.some(b => b.id === id))];
  }, [st.candidatos, config]);
  const base = escolhida && abas.includes(escolhida) ? escolhida : abas[0] ?? '';
  const def = useMemo(() => definicaoDaBase(config, base), [config, base]);

  const consultores = useMemo(() => {
    const list: Profile[] = [...profiles];
    if (currentUser && !list.some(p => p.id === currentUser.id)) list.push(currentUser);
    return list.filter(p => p.status !== 'inactive' || p.id === currentUser?.id).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [profiles, currentUser]);

  // Quem não tem nada na base do dia começa vendo a equipe.
  const tenhoBase = st.candidatos.some(c => c.linhas.some(l => l.consultor_id === userId));
  useEffect(() => { if (!st.loading && !tenhoBase) setEscopo('equipe'); }, [st.loading, tenhoBase]);

  const linhaDaBase = (c: CandidatoDoDia) => c.linhas.find(l => l.base === base);

  const noEscopo = useMemo(() => st.candidatos.filter(c => {
    const l = c.linhas.find(x => x.base === base);
    if (!l) return false;
    if (escopo === 'equipe') return true;
    if (escopo === 'minha') return l.consultor_id === userId;
    if (escopo === 'sem_consultor') return !l.consultor_id;
    return l.consultor_id === escopo;
  }), [st.candidatos, base, escopo, userId]);

  const contagemPorBase = useMemo(() => {
    const out: Record<string, number> = {};
    for (const c of st.candidatos) for (const l of c.linhas) {
      if (escopo === 'equipe' || (escopo === 'minha' && l.consultor_id === userId) || (escopo === 'sem_consultor' && !l.consultor_id) || l.consultor_id === escopo) out[l.base] = (out[l.base] ?? 0) + 1;
    }
    return out;
  }, [st.candidatos, escopo, userId]);

  const visiveis = useMemo(() => {
    const q = chaveBusca(busca.trim());
    return noEscopo.filter(c => {
      const contatou = c.contatosHoje.some(falou);
      if (situacao === 'sem_contato' && contatou) return false;
      if (situacao === 'contatados' && !contatou) return false;
      if (!q) return true;
      const cad = c.linhas.find(l => l.base === base)?.candidato;
      return chaveBusca(`${cad?.nome ?? ''} ${c.oportunidade} ${cad?.celular ?? ''} ${cad?.curso ?? ''}`).includes(q);
    });
  }, [noEscopo, situacao, busca, base]);

  // Em "Minha base" o consultor é sempre a própria pessoa: a coluna só ocuparia espaço.
  const colunas = useMemo(() => def.colunas.filter(c => c !== 'consultor' || escopo !== 'minha'), [def, escopo]);

  const feitos = noEscopo.filter(c => c.contatosHoje.some(falou)).length;
  useEffect(() => setLimite(PAGINA), [base, escopo, situacao, busca]);

  const rodar = async (acao: () => Promise<unknown>, ok?: string) => {
    setErro(null);
    try {
      await acao();
      if (ok) setAviso(ok);
    } catch (err) {
      setErro(errorText(err, 'Não foi possível salvar.'));
    }
  };

  const listaTelefones = useMemo(() => telefones(visiveis), [visiveis]);
  const copiarTelefones = () => rodar(
    () => navigator.clipboard.writeText(listaTelefones.join('\n')),
    `${listaTelefones.length} telefone(s) copiado(s), um por linha.`,
  );

  const imp = st.importacao;
  // Vai a lista filtrada inteira, não só as linhas que já apareceram na tela.
  const exportar = () => rodar(async () => {
    const xlsx = buildXlsx({ name: def.nome.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), ...planilhaDaBase(visiveis, def, config.listas) });
    downloadBlob(
      new Blob([xlsx as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      `base-${base.replace(/_/g, '-')}-${imp?.data_base ?? ''}.xlsx`,
    );
  }, `${visiveis.length} candidato(s) exportado(s).`);
  const atrasada = imp && imp.data_base !== todayLocalIso();

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-gray-900 font-['Space_Grotesk']">Base do dia</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            {imp ? <>Base de <b>{isoToBr(imp.data_base)}</b> · período {imp.periodo || '—'}</> : 'Candidatos para contato, divididos entre a equipe.'}
          </p>
        </div>
        <button onClick={() => void st.reload()} disabled={st.loading} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60 cursor-pointer">
          <RefreshCw className={`w-3.5 h-3.5 ${st.loading ? 'animate-spin' : ''}`} /> Atualizar
        </button>
      </div>

      {st.error && <Banner tone="red">{st.error}</Banner>}
      {erro && <Banner tone="red" onClose={() => setErro(null)}>{erro}</Banner>}
      {aviso && <Banner tone="green" onClose={() => setAviso(null)}>{aviso}</Banner>}
      {atrasada && <Banner tone="amber">A base de hoje ainda não foi publicada. Você está vendo a de {isoToBr(imp.data_base)}.</Banner>}

      {!st.loading && !imp && !st.error && (
        <div className="bg-white rounded-2xl border border-gray-200 py-16 text-center">
          <Inbox className="w-8 h-8 text-gray-300 mx-auto" />
          <p className="text-sm font-semibold text-gray-600 mt-2">Nenhuma base publicada ainda</p>
          <p className="text-xs text-gray-400 mt-1">Um administrador publica a base em Base → Atualizar base.</p>
        </div>
      )}

      {imp && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm">
          <div className="p-3 border-b border-gray-100 space-y-2">
            <div className="flex gap-1 overflow-x-auto pb-1">
              {abas.map(id => (
                <button key={id} onClick={() => setBase(id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${base === id ? 'bg-[#0052cc] text-white' : 'bg-gray-100 text-gray-600 hover:text-gray-900'}`}>
                  {nomeDaBase(config, id)} <span className={base === id ? 'text-blue-100' : 'text-gray-400'}>{contagemPorBase[id] ?? 0}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select value={escopo} onChange={e => setEscopo(e.target.value)} className="h-9 px-3 rounded-xl border border-gray-200 text-xs bg-white">
                <option value="minha">Minha base</option>
                <option value="equipe">Toda a equipe</option>
                <option value="sem_consultor">Sem consultor</option>
                {consultores.filter(p => p.id !== userId).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <div className="flex bg-gray-100 rounded-xl p-1">
                {([['todos', 'Todos'], ['sem_contato', 'Sem contato hoje'], ['contatados', 'Contatados hoje']] as const).map(([id, label]) => (
                  <button key={id} onClick={() => setSituacao(id)} className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${situacao === id ? 'bg-white text-[#0052cc] shadow-sm' : 'text-gray-600'}`}>{label}</button>
                ))}
              </div>
              <div className="relative flex-1 min-w-[140px]">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar nome, oportunidade, celular ou curso"
                  className="w-full h-9 pl-9 pr-3 rounded-xl border border-gray-200 text-xs outline-none focus:ring-2 focus:ring-blue-100 focus:border-[#0052cc]" />
              </div>
              <span className="text-[11px] text-gray-500 font-semibold">{feitos} de {noEscopo.length} contatados</span>
              <button onClick={() => void copiarTelefones()} disabled={st.loading || !listaTelefones.length} title="Copia os telefones da lista filtrada, um por linha" className={botaoLista}>
                <Copy className="w-3.5 h-3.5" /> Copiar telefones ({listaTelefones.length})
              </button>
              <button onClick={() => void exportar()} disabled={st.loading || !visiveis.length} title="Baixa a lista filtrada em Excel" className={botaoLista}>
                <Download className="w-3.5 h-3.5" /> Exportar Excel
              </button>
            </div>
          </div>

          {st.loading || config.loading ? (
            <p className="py-16 text-center text-xs text-gray-400"><Loader2 className="w-4 h-4 animate-spin inline mr-1" /> Carregando a base...</p>
          ) : visiveis.length === 0 ? (
            <p className="py-16 text-center text-xs text-gray-400">Nenhum candidato aqui. Troque a base ou o filtro.</p>
          ) : (
            <TabelaBase colunas={colunas}>
              {visiveis.slice(0, limite).map(c => (
                <CandidatoLinha key={c.oportunidade} c={c} def={def} colunas={colunas} config={config} st={st} userId={userId}
                  onJanela={tipo => setJanela({ tipo, c })} onErro={setErro} />
              ))}
            </TabelaBase>
          )}
          {visiveis.length > limite && (
            <div className="p-3 text-center border-t border-gray-100">
              <button onClick={() => setLimite(l => l + PAGINA)} className="px-4 py-2 rounded-xl bg-gray-100 text-xs font-semibold text-gray-700 hover:bg-gray-200 cursor-pointer">
                Mostrar mais ({visiveis.length - limite} restantes)
              </button>
            </div>
          )}
        </div>
      )}

      {janela && (() => {
        const { c, tipo } = janela;
        const cad = c.linhas[0]?.candidato;
        const nome = cad?.nome || c.oportunidade;
        const fechar = () => setJanela(null);
        const baseDaAcao = linhaDaBase(c)?.base ?? c.bases[0];
        if (tipo === 'historico') return <HistoricoModal oportunidade={c.oportunidade} nome={nome} documentos={c.documentos} desistencia={c.desistencia} onClose={fechar} />;
        if (tipo === 'documentos') return (
          <DocumentosModal nome={nome} documentos={c.documentos} onClose={fechar}
            onSave={(p, a, o) => st.gravarDocumentos(c.oportunidade, p, a, o)} />
        );
        if (tipo === 'desistencia') return (
          <DesistenciaModal oportunidade={c.oportunidade} nome={nome} userId={userId} onClose={fechar}
            onDone={async row => {
              st.registrarDesistencia(row);
              await rodar(() => st.gravarContato(c, baseDaAcao, { acao: 'desistente', acao_ref: row.id }), `${nome} foi para a lista de desistências.`);
            }} />
        );
        if (tipo === 'promessa') return (
          <PromessaRapida oportunidade={c.oportunidade} nome={nome} celular={cad?.celular ?? ''} consultants={consultores} userId={userId} onClose={fechar}
            onDone={id => rodar(() => st.gravarContato(c, baseDaAcao, { acao: 'promessa', acao_ref: id, parecer: 'vai_pagar' }), `Promessa de ${nome} cadastrada.`)} />
        );
        const dados = c.linhas[0]?.dados ?? {};
        return (
          <NewSaleModal
            isOpen
            title="Lançar venda da base"
            initialProduct="Graduação"
            prefill={{
              sellerId: userId,
              opportunityNumber: c.oportunidade,
              candidateName: cad?.nome ?? '',
              modality: modalidadeDaVenda(cad?.modelo_ensino ?? ''),
              shift: turnoDaVenda(cad?.turno ?? ''),
              fdi: fdiDaVenda(dados.forma_ingresso ?? ''),
            }}
            onClose={fechar}
            onSuccess={(sale?: Sale) => { void rodar(() => st.gravarContato(c, baseDaAcao, { acao: 'venda', acao_ref: sale?.id ?? '' }), `Venda de ${nome} lançada.`); }}
          />
        );
      })()}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Tabela no estilo planilha

const botaoLista = 'h-9 px-3 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const celula = 'border-b border-r border-gray-200 px-1.5 py-1 align-middle';
/** A coluna do nome fica parada quando a tabela rola para o lado. */
const fixa = 'md:sticky md:left-0';
/** As ações também ficam sempre à vista, do lado direito. */
const fixaDireita = 'md:sticky md:right-0 border-l';

const TITULO_CURTO: Partial<Record<ColunaId, string>> = { vencimento: 'Vence P1', inscricao: 'Inscrição', mensagem: 'Msg' };
const CLASSE_TITULO: Partial<Record<ColunaId, string>> = { consultor: 'min-w-[110px]', mensagem: 'text-center', observacao: 'min-w-[130px]' };

/**
 * Seleção por coluna, como no Excel: quem arrasta o mouse a partir de um telefone
 * seleciona (e copia) só telefones. O navegador, sozinho, pegaria as linhas inteiras.
 */
const TabelaBase: React.FC<{ colunas: ColunaId[]; children: React.ReactNode }> = ({ colunas, children }) => {
  const ref = useRef<HTMLTableElement>(null);
  const [coluna, setColuna] = useState<string | null>(null);

  const aoApertar = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setColuna((e.target as HTMLElement).closest<HTMLElement>('td[data-col]')?.dataset.col ?? null);
  };

  const aoCopiar = (e: React.ClipboardEvent) => {
    if ((e.target as HTMLElement).closest('input, select, textarea')) return;
    const sel = window.getSelection();
    if (!coluna || !sel || sel.isCollapsed || !ref.current) return;
    const celulas = [...ref.current.querySelectorAll<HTMLElement>(`td[data-col="${coluna}"]`)].filter(td => sel.containsNode(td, true));
    // Dentro de uma célula só, vale o trecho que a pessoa selecionou.
    if (celulas.length < 2) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', celulas.map(td => td.dataset.valor ?? '').join('\n'));
  };

  const titulos: [string, string][] = [
    ['Nome', `min-w-[170px] ${fixa} z-20`],
    ...colunas.map((c): [string, string] => [TITULO_CURTO[c] ?? nomeDaColuna(c), CLASSE_TITULO[c] ?? '']),
    ['Ações', `${fixaDireita} z-20`],
  ];

  return (
    <div className="overflow-auto max-h-[calc(100vh-220px)] min-h-[320px]">
      {/* Só a coluna em uso pode ser selecionada. */}
      {coluna && <style>{`#tabela-base td[data-col]:not([data-col="${coluna}"]), #tabela-base td:not([data-col]), #tabela-base td:not([data-col]) * { user-select: none; -webkit-user-select: none; }`}</style>}
      <table id="tabela-base" ref={ref} onMouseDown={aoApertar} onCopy={aoCopiar} className="w-full border-separate border-spacing-0 text-[11px] text-gray-700">
        <thead>
          <tr>
            {titulos.map(([t, cls]) => (
              <th key={t} scope="col" className={`sticky top-0 z-10 bg-slate-100 border-b border-r border-gray-300 px-1.5 py-2 text-left font-bold text-gray-700 whitespace-nowrap select-none ${cls}`}>{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
};

const CandidatoLinha: React.FC<{
  c: CandidatoDoDia;
  def: BaseDef;
  colunas: ColunaId[];
  config: ConfigBases;
  st: BaseDoDiaState;
  userId: string;
  onJanela: (tipo: Janela['tipo']) => void;
  onErro: (msg: string) => void;
}> = ({ c, def, colunas, config, st, userId, onJanela, onErro }) => {
  const base = def.id;
  const { listas } = config;
  const linha = c.linhas.find(l => l.base === base) ?? c.linhas[0];
  const cad = linha.candidato;
  const dados = linha.dados ?? {};
  const meu = st.meuContato(c);
  const outros = c.contatosHoje.filter(x => x.consultor_id !== userId && (falou(x) || x.acao));
  const [obs, setObs] = useState(meu?.observacao ?? '');
  const [salvando, setSalvando] = useState(false);
  useEffect(() => setObs(meu?.observacao ?? ''), [meu?.observacao]);

  const gravar = async (m: Parameters<BaseDoDiaState['gravarContato']>[2]) => {
    setSalvando(true);
    try {
      await st.gravarContato(c, base, m);
    } catch (err) {
      onErro(errorText(err, 'Não foi possível salvar o contato.'));
    } finally {
      setSalvando(false);
    }
  };

  const desistiu = !!c.desistencia && c.desistencia.status !== 'confirmada';
  const acaoFeita = c.contatosHoje.find(x => x.acao)?.acao ?? '';
  const venc = dados.vencimento_p1 ? daysBetween(linha.data_base, dados.vencimento_p1) : null;
  const docs = c.documentos;
  const textoDocs = resumoDocumentos(docs, listas);
  const campo = 'w-full h-7 px-1 rounded border border-transparent bg-transparent text-[11px] outline-none hover:border-gray-300 focus:border-[#0052cc] focus:bg-white disabled:opacity-60';
  const fundo = meu && falou(meu) ? 'bg-emerald-50' : 'bg-white group-hover:bg-blue-50';
  const td = `${celula} ${fundo}`;
  /** Célula de texto que entra na seleção por coluna. */
  const dado = (col: string, valor: string, cls = '') => (
    <td data-col={col} data-valor={valor} className={`${td} whitespace-nowrap ${cls}`}>{valor || '—'}</td>
  );

  /** Texto comprido: corta na tela, copia inteiro. */
  const longo = (col: string, valor: string) => (
    <td data-col={col} data-valor={valor} title={valor} className={td}><div className="min-w-[90px] max-w-[130px] 2xl:max-w-[260px] truncate">{valor || '—'}</div></td>
  );

  const celulas: Record<ColunaId, () => React.ReactNode> = {
    oportunidade: () => dado('oportunidade', c.oportunidade, 'tabular-nums'),
    curso: () => longo('curso', cad?.curso ?? ''),
    modelo: () => dado('modelo', cad?.modelo_ensino ?? ''),
    turno: () => dado('turno', cad?.turno ?? ''),
    telefone: () => (
      <td data-col="telefone" data-valor={cad?.celular ?? ''} className={`${td} whitespace-nowrap`}>
        <div className="flex items-center justify-between gap-1.5">
          <span className="font-semibold text-xs tabular-nums">{cad?.celular || '—'}</span>
          {cad?.celular && <WhatsappLink href={whatsappLink(cad.celular)} />}
        </div>
      </td>
    ),
    vencimento: () => (
      <td className={`${td} whitespace-nowrap font-semibold ${venc !== null && venc <= 1 ? 'text-red-600' : 'text-amber-700'}`}>
        {venc === null ? '—' : venc === 0 ? 'Hoje' : venc === 1 ? 'Amanhã' : isoToBr(dados.vencimento_p1 ?? '').slice(0, 5)}
      </td>
    ),
    inscricao: () => dado('inscricao', dados.inscricao ? isoToBr(dados.inscricao) : ''),
    fase: () => dado('fase', dados.fase ?? ''),
    forma_ingresso: () => longo('forma_ingresso', dados.forma_ingresso ?? ''),
    agente: () => longo('agente', dados.agente ?? ''),
    canal: () => longo('canal', dados.canal ?? ''),
    valor_pago: () => dado('valor_pago', dados.valor_pago ? dados.valor_pago.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '', 'text-right tabular-nums'),
    documentos: () => longo('documentos', textoDocs),
    consultor: () => <td data-col="consultor" data-valor={linha.consultor_nome} className={td}>{linha.consultor_nome || 'Sem consultor'}</td>,
    mensagem: () => (
      <td className={`${td} text-center`}>
        <button onClick={() => void gravar({ mensagem: !meu?.mensagem })} disabled={salvando} aria-pressed={!!meu?.mensagem}
          title={meu?.mensagem ? 'Mensagem enviada (clique para desmarcar)' : 'Marcar mensagem enviada'} aria-label="Mensagem enviada"
          className={`w-7 h-7 rounded border inline-flex items-center justify-center cursor-pointer ${meu?.mensagem ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-gray-300 text-gray-500 hover:bg-gray-50'}`}>
          {salvando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : meu?.mensagem ? <Check className="w-3.5 h-3.5" /> : <MessageSquare className="w-3.5 h-3.5" />}
        </button>
      </td>
    ),
    ligacao: () => (
      <td className={td}>
        <select value={meu?.ligacao ?? ''} onChange={e => void gravar({ ligacao: e.target.value })} disabled={salvando} className={`${campo} min-w-[84px] cursor-pointer`} aria-label="Ligação">
          <option value="">Não liguei</option>
          {opcoesEmUso(listas.ligacao, [meu?.ligacao ?? '']).map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </td>
    ),
    parecer: () => (
      <td className={td}>
        <select value={meu?.parecer ?? ''} onChange={e => void gravar({ parecer: e.target.value })} disabled={salvando} className={`${campo} min-w-[84px] cursor-pointer`} aria-label="Parecer">
          <option value="">—</option>
          {opcoesEmUso(listas.parecer, [meu?.parecer ?? '']).map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </td>
    ),
    observacao: () => (
      <td className={td}>
        <input value={obs} onChange={e => setObs(e.target.value)} onBlur={() => { if (obs.trim() !== (meu?.observacao ?? '')) void gravar({ observacao: obs }); }}
          title={obs} placeholder="Escrever..." aria-label="Observação" className={campo} />
      </td>
    ),
  };

  return (
    <tr className={`group ${desistiu ? 'text-gray-400' : ''}`}>
      <td data-col="nome" data-valor={cad?.nome ?? ''} className={`${td} ${fixa} z-[5]`}>
        <span className={`font-semibold text-xs ${desistiu ? '' : 'text-gray-900'}`}>{cad?.nome || '—'}</span>
        <div className="flex flex-wrap items-center gap-1 select-none empty:hidden">
          {c.bases.filter(b => b !== base).map(b => (
            <span key={b} className="px-1 rounded bg-blue-50 text-[#0052cc] text-[10px] font-bold">{nomeDaBase(config, b)}</span>
          ))}
          {desistiu && <span className="px-1 rounded bg-red-50 text-red-700 border border-red-200 text-[10px] font-bold">Desistência marcada</span>}
          {acaoFeita && <AcaoSelo acao={acaoFeita} />}
          {outros.map(o => (
            <span key={o.id} className="px-1 rounded text-[10px] text-amber-800 bg-amber-50 border border-amber-200">
              Hoje: {o.consultor_nome} · {resumoContato(o, listas) || 'ação rápida'}
            </span>
          ))}
          {def.acoes.includes('documentos') && !colunas.includes('documentos') && textoDocs && (
            <span className="text-[10px] text-gray-600">{docs?.em_analise ? textoDocs : `Faltam: ${textoDocs}`}</span>
          )}
        </div>
      </td>
      {colunas.map(id => <React.Fragment key={id}>{celulas[id]()}</React.Fragment>)}
      <td className={`${td} ${fixaDireita} z-[5]`}>
        <div className="flex items-center gap-1">
          <Acao title={`Histórico${c.historico ? ` (${c.historico} contatos antes)` : ''}`} onClick={() => onJanela('historico')}>
            <History className="w-3.5 h-3.5" />{c.historico > 0 && <span className="text-[10px] font-bold">{c.historico}</span>}
          </Acao>
          {def.acoes.includes('documentos') && <Acao title="Documentos pendentes" onClick={() => onJanela('documentos')}><FileCheck2 className="w-3.5 h-3.5" /></Acao>}
          {def.acoes.includes('venda') && <Acao title="Lançar venda" tone="green" disabled={desistiu} onClick={() => onJanela('venda')}><ShoppingCart className="w-3.5 h-3.5" /></Acao>}
          {def.acoes.includes('promessa') && <Acao title="Promessa de pagamento" tone="amber" disabled={desistiu} onClick={() => onJanela('promessa')}><CalendarClock className="w-3.5 h-3.5" /></Acao>}
          {def.acoes.includes('desistencia') && <Acao title="Marcar desistência" tone="red" disabled={!!c.desistencia} onClick={() => onJanela('desistencia')}><UserX className="w-3.5 h-3.5" /></Acao>}
        </div>
      </td>
    </tr>
  );
};

const Acao: React.FC<{ title: string; onClick: () => void; tone?: 'green' | 'amber' | 'red'; disabled?: boolean; children: React.ReactNode }> = ({ title, onClick, tone, disabled, children }) => {
  const cls = {
    green: 'text-emerald-700 hover:bg-emerald-50 border-emerald-200',
    amber: 'text-amber-700 hover:bg-amber-50 border-amber-200',
    red: 'text-red-600 hover:bg-red-50 border-red-200',
  }[tone ?? 'green'];
  return (
    <button title={title} aria-label={title} onClick={onClick} disabled={disabled}
      className={`h-7 px-1.5 rounded border bg-white inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${tone ? cls : 'text-gray-500 hover:bg-gray-50 border-gray-200'}`}>
      {children}
    </button>
  );
};

export default BaseDoDiaPage;
