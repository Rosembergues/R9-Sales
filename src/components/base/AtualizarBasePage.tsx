import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, RefreshCw, Send, Settings2, Users, UserCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAcademicPeriods } from '../../hooks/useAcademicPeriods';
import { activePeriodCodes } from '../../lib/academicPeriods';
import { readSheetRows } from '../../lib/readSheetRows';
import { errorText } from '../../lib/errors';
import { isoToBr, todayLocalIso } from '../../lib/dates';
import {
  SEM_VALORES, agentesDoRelatorio, chaveAgente, dadosDoDia, isDesistente, lerClassificados, periodosDoRelatorio, separarBases, valoresDoRelatorio,
  type CandidatoSf, type LeituraClassificados,
} from '../../lib/baseContatos';
import { basesAtivas, descreverRegra, type ConfigBases } from '../../lib/baseDefinicoes';
import { gerarBackup, guardarBackup, listarBackups, type BackupGerado } from '../../lib/baseBackupService';
import { tamanhoLegivel } from '../../lib/baseBackup';
import { dividirBase, type ResultadoDivisao } from '../../lib/baseDivisao';
import {
  desistenciasAbertas, lerConfiguracoes, publicarBaseDoDia, quemFalouNoDia, salvarAgentes, salvarConfigBase, ultimaImportacao, ultimoDiaAntes,
  type BaseConfig, type ImportacaoRow,
} from '../../lib/baseContatosService';
import { FileDrop } from '../tools/coordenacao/FileDrop';
import { Banner } from './ui';
import { BackupsBase, baixarZip } from './BackupsBase';
import type { Profile } from '../../types';

/** Menu Base → Atualizar base (só admin): upload do Salesforce, separação, divisão e publicação. */
export const AtualizarBasePage: React.FC<{ onAbrirBase: () => void; onConfigurar: () => void }> = ({ onAbrirBase, onConfigurar }) => {
  const { profiles, currentUser } = useAuth();
  const { periods } = useAcademicPeriods();

  const [file, setFile] = useState<File | null>(null);
  const [lendo, setLendo] = useState(false);
  const [leitura, setLeitura] = useState<LeituraClassificados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [dataBase, setDataBase] = useState(todayLocalIso());
  const [periodo, setPeriodo] = useState('');
  const [config, setConfig] = useState<BaseConfig>({ agentes_fdv: [], consultores_por_base: {}, valores_vistos: SEM_VALORES });
  /** null = a configuração ainda não chegou (ou falhou): sem ela não se separa nem se publica. */
  const [definicoes, setDefinicoes] = useState<ConfigBases | null>(null);
  /** Base → agentes escolhidos aqui (só bases por agente). */
  const [agentes, setAgentes] = useState<Record<string, string[]>>({});
  const [consultoresPorBase, setConsultoresPorBase] = useState<Record<string, string[]>>({});

  const [desistentesHub, setDesistentesHub] = useState<Set<string>>(new Set());
  const [diaAnterior, setDiaAnterior] = useState<string | null>(null);
  const [falaram, setFalaram] = useState<Map<string, Set<string>>>(new Map());
  const [existente, setExistente] = useState<ImportacaoRow | null>(null);
  /** O que está sendo feito ('' = nada). */
  const [etapa, setEtapa] = useState('');
  const publicando = etapa !== '';
  /** Resultado do backup do dia anterior, mostrado depois de publicar. */
  const [backup, setBackup] = useState<{ gerado: BackupGerado | null; erro: string | null } | null>(null);
  const [versaoBackups, setVersaoBackups] = useState(0);

  const consultores = useMemo(() => {
    const list: Profile[] = [...profiles];
    if (currentUser && !list.some(p => p.id === currentUser.id)) list.push(currentUser);
    return list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [profiles, currentUser]);
  const nomeDe = (id: string) => consultores.find(p => p.id === id)?.name ?? 'Sem consultor';

  // Bases configuradas e os consultores do último upload.
  useEffect(() => {
    lerConfiguracoes()
      .then(({ definicoes: d, upload }) => {
        setDefinicoes(d);
        setAgentes(Object.fromEntries(d.bases.filter(b => b.por_agente).map(b => [b.id, b.agentes])));
        setConfig(upload);
        setConsultoresPorBase(upload.consultores_por_base);
      })
      .catch(err => setErro(errorText(err, 'Erro ao ler a configuração da Base.')));
  }, []);

  // Contexto do dia: desistências do hub, quem falou no último dia e se já existe base hoje.
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const [des, anterior, ultima] = await Promise.all([desistenciasAbertas(), ultimoDiaAntes(dataBase), ultimaImportacao(dataBase)]);
        const mapa = anterior ? await quemFalouNoDia(anterior) : new Map<string, Set<string>>();
        if (!vivo) return;
        setDesistentesHub(des);
        setDiaAnterior(anterior);
        setFalaram(mapa);
        setExistente(ultima && ultima.data_base === dataBase ? ultima : null);
      } catch (err) {
        if (vivo) setErro(errorText(err, 'Erro ao ler os dados da Base.'));
      }
    })();
    return () => { vivo = false; };
  }, [dataBase]);

  const lerArquivo = async (f: File) => {
    setFile(f);
    setLeitura(null);
    setErro(null);
    setAviso(null);
    setLendo(true);
    try {
      const r = lerClassificados(await readSheetRows(f), f.name);
      setLeitura(r);
      // Período padrão: o mais novo em captação que veio no arquivo (senão, o mais novo do arquivo).
      const doArquivo = periodosDoRelatorio(r.candidatos).map(p => p.periodo);
      const ativos = activePeriodCodes(periods).filter(p => doArquivo.includes(p));
      setPeriodo(ativos[ativos.length - 1] ?? doArquivo[0] ?? '');
    } catch (err) {
      setErro(errorText(err, `Não foi possível ler "${f.name}".`));
    } finally {
      setLendo(false);
    }
  };

  const candidatos: CandidatoSf[] = leitura?.candidatos ?? [];
  const periodosArq = useMemo(() => periodosDoRelatorio(candidatos), [candidatos]);
  const agentesArq = useMemo(() => agentesDoRelatorio(candidatos, periodo), [candidatos, periodo]);

  const bases = useMemo(
    () => (definicoes ? basesAtivas(definicoes).map(b => (b.por_agente ? { ...b, agentes: agentes[b.id] ?? b.agentes } : b)) : []),
    [definicoes, agentes],
  );
  const separacao = useMemo(
    () => (leitura && periodo && bases.length ? separarBases(candidatos, periodo, { hoje: dataBase, bases }, desistentesHub) : null),
    [leitura, candidatos, periodo, dataBase, bases, desistentesHub],
  );

  const divisoes = useMemo(() => {
    const out: Record<string, ResultadoDivisao> = {};
    if (!separacao) return out;
    // A sobra de cada base (quem fica com 1 a mais) vai para os primeiros da lista.
    // Ordenar por quem tem menos no dia até aqui espalha essas sobras entre as bases.
    const totalNoDia = new Map<string, number>();
    for (const b of bases) {
      const marcados = (consultoresPorBase[b.id] ?? [])
        .filter(id => consultores.some(p => p.id === id))
        .map((id, i) => ({ id, i }))
        .sort((a, b2) => (totalNoDia.get(a.id) ?? 0) - (totalNoDia.get(b2.id) ?? 0) || a.i - b2.i)
        .map(x => x.id);
      const r = dividirBase(separacao.porBase[b.id].map(c => c.oportunidade), marcados, b.evitar_repetir ? falaram : new Map());
      for (const [id, q] of r.porConsultor) totalNoDia.set(id, (totalNoDia.get(id) ?? 0) + q);
      out[b.id] = r;
    }
    return out;
  }, [separacao, bases, consultoresPorBase, consultores, falaram]);

  const toggleConsultor = (base: string, id: string) =>
    setConsultoresPorBase(prev => {
      const atual = prev[base] ?? [];
      return { ...prev, [base]: atual.includes(id) ? atual.filter(x => x !== id) : [...atual, id] };
    });
  const marcarTodos = (base: string, todos: boolean) =>
    setConsultoresPorBase(prev => ({ ...prev, [base]: todos ? consultores.map(p => p.id) : [] }));
  const copiarDe = (base: string, de: string) =>
    setConsultoresPorBase(prev => ({ ...prev, [base]: [...(prev[de] ?? [])] }));

  const toggleAgente = (base: string, nome: string) =>
    setAgentes(prev => {
      const atual = prev[base] ?? [];
      const outros = atual.filter(a => chaveAgente(a) !== chaveAgente(nome));
      return { ...prev, [base]: outros.length < atual.length ? outros : [...atual, nome] };
    });

  const basesSemConsultor = separacao ? bases.filter(b => separacao.porBase[b.id].length > 0 && !(consultoresPorBase[b.id]?.length)) : [];

  const publicar = async () => {
    if (!separacao || !file || publicando) return;
    if (basesSemConsultor.length && !window.confirm(
      `${basesSemConsultor.map(b => b.nome).join(', ')} ${basesSemConsultor.length > 1 ? 'estão' : 'está'} sem consultor marcado. Esses candidatos ficam como "Sem consultor". Publicar mesmo assim?`,
    )) return;
    if (existente && !window.confirm(`Já existe uma base de ${isoToBr(dataBase)}. Publicar de novo troca a divisão do dia (os contatos já registrados ficam). Continuar?`)) return;

    setErro(null);
    setAviso(null);
    setBackup(null);
    // Antes de publicar: o upload atualiza o cadastro dos candidatos, e o backup guarda o de ontem.
    if (diaAnterior) {
      setEtapa(`Guardando o backup de ${isoToBr(diaAnterior)}...`);
      let gerado: BackupGerado | null = null;
      try {
        // Publicar de novo o mesmo dia não refaz o backup que já foi guardado.
        const jaTem = !!existente && (await listarBackups()).some(b => b.data_base === diaAnterior);
        if (!jaTem && definicoes) {
          gerado = await gerarBackup(diaAnterior, definicoes);
          await guardarBackup(gerado);
          setBackup({ gerado, erro: null });
          setVersaoBackups(v => v + 1);
        }
      } catch (err) {
        // Sem backup a base sai do mesmo jeito: o dia anterior continua no banco e dá para baixar depois.
        setBackup({ gerado, erro: errorText(err, 'Não foi possível guardar o backup.') });
      }
    }
    setEtapa('Publicando...');
    try {
      const unicos = new Map<string, CandidatoSf>();
      const linhas: Parameters<typeof publicarBaseDoDia>[0]['linhas'] = [];
      const contagens: Record<string, number> = {};
      for (const b of bases) {
        const lista = separacao.porBase[b.id];
        contagens[b.id] = lista.length;
        for (const c of lista) {
          unicos.set(c.oportunidade, c);
          linhas.push({ base: b.id, oportunidade: c.oportunidade, consultor_id: divisoes[b.id]?.atribuicao.get(c.oportunidade) ?? '', dados: dadosDoDia(c) });
        }
      }
      await salvarAgentes(agentes);
      const novaConfig: BaseConfig = { ...config, consultores_por_base: consultoresPorBase, valores_vistos: valoresDoRelatorio(candidatos, periodo) };
      await salvarConfigBase(novaConfig);
      setConfig(novaConfig);
      await publicarBaseDoDia({
        data: dataBase,
        arquivo: file.name,
        periodo,
        totalLinhas: candidatos.length,
        contagens,
        candidatos: [...unicos.values()].map(c => ({
          oportunidade: c.oportunidade, nome: c.nome, celular: c.celular, modelo_ensino: c.modeloEnsino, curso: c.curso, turno: c.turno,
        })),
        linhas,
        desistentesSf: candidatos.filter(isDesistente).map(c => c.oportunidade),
      });
      setAviso(`Base de ${isoToBr(dataBase)} publicada: ${unicos.size} candidatos em ${linhas.length} linhas.`);
      setExistente(await ultimaImportacao(dataBase));
    } catch (err) {
      setErro(errorText(err, 'Não foi possível publicar a base do dia.'));
    } finally {
      setEtapa('');
    }
  };

  // Prévia: consultor × base.
  const consultoresNaPrevia = useMemo(() => {
    const ids = new Set<string>();
    for (const b of bases) for (const [id, n] of divisoes[b.id]?.porConsultor ?? []) if (n > 0) ids.add(id);
    return consultores.filter(p => ids.has(p.id));
  }, [bases, divisoes, consultores]);

  const card = 'bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5';

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-gray-900 font-['Space_Grotesk']">Atualizar base do dia</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Suba o relatório "Classificados" do Salesforce. O hub separa as bases, divide entre os consultores marcados e publica.
          </p>
        </div>
        <button onClick={onConfigurar} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer">
          <Settings2 className="w-3.5 h-3.5" /> Configurar bases
        </button>
      </div>

      {erro && <Banner tone="red" onClose={() => setErro(null)}>{erro}</Banner>}
      {aviso && (
        <Banner tone="green" onClose={() => setAviso(null)}>
          {aviso} <button onClick={onAbrirBase} className="underline font-semibold ml-1 cursor-pointer">Abrir a base do dia</button>
        </Banner>
      )}
      {backup && !publicando && (
        <Banner tone={backup.erro ? 'amber' : 'green'} onClose={() => setBackup(null)}>
          {backup.erro
            ? `O backup do dia anterior não foi guardado: ${backup.erro}`
            : `Backup de ${isoToBr(backup.gerado?.data ?? '')} guardado (${tamanhoLegivel(backup.gerado?.bytes.length ?? 0)}).`}
          {backup.gerado && (
            <button onClick={() => backup.gerado && baixarZip(backup.gerado)} className="underline font-semibold ml-1 cursor-pointer">Baixar o .zip</button>
          )}
        </Banner>
      )}

      <div className={`${card} grid gap-4 md:grid-cols-[1fr_auto]`}>
        <FileDrop
          label="Relatório do Salesforce"
          hint=".xlsx exportado do relatório Classificados"
          accept=".xlsx,.xls,.csv"
          file={file}
          busy={lendo}
          summary={leitura && (
            <>
              {leitura.candidatos.length} oportunidades
              {leitura.repetidas > 0 && ` · ${leitura.repetidas} repetidas ignoradas`}
              {leitura.ignoradas.length > 0 && ` · ${leitura.ignoradas.length} linhas sem número de oportunidade ignoradas`}
            </>
          )}
          onFile={lerArquivo}
          onClear={() => { setFile(null); setLeitura(null); }}
        />
        <div className="space-y-3 md:w-56">
          <label className="block">
            <span className="text-[11px] font-black uppercase tracking-wide text-slate-700">Dia da base</span>
            <input type="date" value={dataBase} onChange={e => e.target.value && setDataBase(e.target.value)} className="mt-1.5 w-full h-10 px-3 rounded-xl border border-gray-200 text-sm" />
          </label>
          <label className="block">
            <span className="text-[11px] font-black uppercase tracking-wide text-slate-700">Período</span>
            <select value={periodo} onChange={e => setPeriodo(e.target.value)} disabled={!periodosArq.length} className="mt-1.5 w-full h-10 px-3 rounded-xl border border-gray-200 text-sm bg-white disabled:bg-gray-50">
              {!periodosArq.length && <option value="">Suba o arquivo</option>}
              {periodosArq.map(p => <option key={p.periodo} value={p.periodo}>{p.periodo} ({p.total})</option>)}
            </select>
          </label>
        </div>
      </div>

      {existente && (
        <Banner tone="amber">
          Já existe uma base de {isoToBr(dataBase)} ({existente.arquivo || 'sem nome'}). Publicar de novo troca a divisão do dia; os contatos já registrados ficam.
        </Banner>
      )}

      {separacao && (
        <>
          <div className={card}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-bold text-gray-900">Bases de {isoToBr(dataBase)} · período {periodo}</h3>
              <p className="text-[11px] text-gray-500">
                {separacao.doPeriodo} oportunidades no período · {separacao.semBase} fora das bases (desistentes, matrícula acadêmica, outras fases)
                {separacao.desistentesHub > 0 && ` · ${separacao.desistentesHub} tirados por desistência marcada no hub`}
              </p>
            </div>
            <p className="text-[11px] text-gray-500 mt-1">
              {diaAnterior
                ? `A divisão evita entregar o candidato a quem falou com ele em ${isoToBr(diaAnterior)} (último dia de base).`
                : 'Primeira base: ainda não há contatos anteriores para evitar.'}
            </p>
          </div>

          {bases.filter(b => b.por_agente).map(b => (
            <div key={b.id} className={card}>
              <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2"><UserCheck className="w-4 h-4 text-[#0052cc]" /> Agentes · {b.nome}</h3>
              <p className="text-[11px] text-gray-500 mt-0.5">Marque os agentes cujos candidatos vão para esta base. A lista fica guardada para os próximos dias.</p>
              <div className="flex flex-wrap gap-1.5 mt-3 max-h-40 overflow-y-auto">
                {[...agentesArq, ...b.agentes.filter(a => !agentesArq.some(x => chaveAgente(x.agente) === chaveAgente(a))).map(a => ({ agente: a, total: 0 }))].map(a => {
                  const on = b.agentes.some(x => chaveAgente(x) === chaveAgente(a.agente));
                  return (
                    <button key={a.agente} onClick={() => toggleAgente(b.id, a.agente)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${on ? 'bg-[#0052cc] border-[#0052cc] text-white' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                      {a.agente} <span className={on ? 'text-blue-100' : 'text-gray-400'}>{a.total}</span>
                    </button>
                  );
                })}
                {!agentesArq.length && !b.agentes.length && <p className="text-[11px] text-gray-400">Nenhum agente no período.</p>}
              </div>
            </div>
          ))}

          <div className="grid gap-3 lg:grid-cols-2">
            {bases.map((b, i) => {
              const total = separacao.porBase[b.id].length;
              const marcados = consultoresPorBase[b.id] ?? [];
              const div = divisoes[b.id];
              return (
                <div key={b.id} className={card}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-gray-900">{b.nome} <span className="text-[#0052cc]">{total}</span></h3>
                      <p className="text-[11px] text-gray-500">{descreverRegra(b)}</p>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <button onClick={() => marcarTodos(b.id, marcados.length < consultores.length)} className="px-2 py-1 rounded-lg text-[11px] font-semibold text-gray-600 hover:bg-gray-100 cursor-pointer">
                        {marcados.length < consultores.length ? 'Todos' : 'Nenhum'}
                      </button>
                      {i > 0 && (
                        <button onClick={() => copiarDe(b.id, bases[0].id)} className="px-2 py-1 rounded-lg text-[11px] font-semibold text-gray-600 hover:bg-gray-100 cursor-pointer" title={`Mesmos consultores de ${bases[0].nome}`}>
                          = {bases[0].nome}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-3">
                    {consultores.map(p => {
                      const on = marcados.includes(p.id);
                      const n = div?.porConsultor.get(p.id) ?? 0;
                      return (
                        <label key={p.id} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${on ? 'bg-blue-50 border-blue-300 text-[#0052cc]' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                          <input type="checkbox" checked={on} onChange={() => toggleConsultor(b.id, p.id)} className="accent-[#0052cc]" />
                          {p.name}
                          {on && total > 0 && <span className="text-gray-400">{n}</span>}
                        </label>
                      );
                    })}
                  </div>
                  {total > 0 && !marcados.length && <p className="mt-2 text-[11px] text-amber-700 font-semibold">Ninguém marcado: os {total} ficam sem consultor.</p>}
                  {div && div.repetidos.length > 0 && (
                    <p className="mt-2 text-[11px] text-amber-700">{div.repetidos.length} candidatos ficaram com quem já falou com eles (não deu para evitar).</p>
                  )}
                </div>
              );
            })}
          </div>

          {consultoresNaPrevia.length > 0 && (
            <div className={`${card} overflow-x-auto`}>
              <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2 mb-3"><Users className="w-4 h-4 text-[#0052cc]" /> Prévia da divisão</h3>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-gray-400 border-b border-gray-100">
                    <th className="py-2 pr-3 font-semibold">Consultor</th>
                    {bases.map(b => <th key={b.id} className="py-2 px-2 font-semibold text-right whitespace-nowrap">{b.nome}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {consultoresNaPrevia.map(p => (
                    <tr key={p.id} className="border-b border-gray-50 last:border-0">
                      <td className="py-2 pr-3 font-semibold text-gray-800 whitespace-nowrap">{nomeDe(p.id)}</td>
                      {bases.map(b => <td key={b.id} className="py-2 px-2 text-right text-gray-700">{divisoes[b.id]?.porConsultor.get(p.id) || '—'}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3">
            {diaAnterior && !existente && <span className="text-[11px] text-gray-500">Ao publicar, o backup de {isoToBr(diaAnterior)} é guardado sozinho.</span>}
            <button
              onClick={publicar}
              disabled={publicando}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0052cc] text-white text-xs font-bold hover:bg-[#0045ad] disabled:opacity-60 cursor-pointer"
            >
              {publicando ? <Loader2 className="w-4 h-4 animate-spin" /> : existente ? <RefreshCw className="w-4 h-4" /> : <Send className="w-4 h-4" />}
              {publicando ? etapa : existente ? 'Publicar de novo' : `Publicar base de ${isoToBr(dataBase)}`}
            </button>
          </div>
        </>
      )}

      {definicoes && <BackupsBase config={definicoes} versao={versaoBackups} />}
    </div>
  );
};
