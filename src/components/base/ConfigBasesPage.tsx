import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Copy, Eye, EyeOff, PhoneCall, Plus, RotateCw, Trash2, X } from 'lucide-react';
import { MODALIDADES_GRADUACAO } from '../../lib/businessUnits';
import { errorText } from '../../lib/errors';
import { todayLocalIso } from '../../lib/dates';
import { readSheetRows } from '../../lib/readSheetRows';
import { useAcademicPeriods } from '../../hooks/useAcademicPeriods';
import { activePeriodCodes } from '../../lib/academicPeriods';
import {
  SEM_VALORES, lerClassificados, periodosDoRelatorio, separarBases, valoresDoRelatorio, type CandidatoSf, type ValoresVistos,
} from '../../lib/baseContatos';
import {
  ACOES_BASE, COLUNAS_BASE, FASES_BASE, FILTROS_LISTA, LISTAS_BASE, baseNova, chave, descreverRegra, isBasePadrao, nomeDaColuna, novoId, validarConfig,
  incluirColuna, type BaseDef, type ConfigBases, type ListaId, type Opcao,
} from '../../lib/baseDefinicoes';
import { lerConfiguracoes, salvarDefinicoes } from '../../lib/baseContatosService';
import { BACKUP_SQL_FALTANDO, bancoAceitaConfiguracao } from '../../lib/baseBackupService';
import { FileDrop } from '../tools/coordenacao/FileDrop';
import { Banner } from './ui';

const card = 'bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5';
const campo = 'h-9 px-3 rounded-xl border border-gray-200 text-xs bg-white outline-none focus:ring-2 focus:ring-blue-100 focus:border-[#0052cc]';
const icone = 'p-1.5 rounded-lg text-gray-400 hover:text-gray-800 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer';

const trocar = <T,>(lista: T[], i: number, delta: number): T[] => {
  const j = i + delta;
  if (j < 0 || j >= lista.length) return lista;
  const nova = [...lista];
  [nova[i], nova[j]] = [nova[j], nova[i]];
  return nova;
};
const alternar = <T,>(lista: T[], v: T): T[] => (lista.includes(v) ? lista.filter(x => x !== v) : [...lista, v]);

/** Configurações → Bases de Contato (só admin): quem entra em cada base, colunas, botões e listas. */
export const ConfigBasesPage: React.FC = () => {
  const { periods } = useAcademicPeriods();
  const [salva, setSalva] = useState<ConfigBases | null>(null);
  const [config, setConfig] = useState<ConfigBases | null>(null);
  const [vistos, setVistos] = useState<ValoresVistos>(SEM_VALORES);
  const [aba, setAba] = useState<'bases' | 'listas'>('bases');
  const [idAberta, setIdAberta] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [faltaSql, setFaltaSql] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);

  // Teste com um relatório: só no navegador, nada é gravado.
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [lendo, setLendo] = useState(false);
  const [candidatos, setCandidatos] = useState<CandidatoSf[]>([]);
  const [periodo, setPeriodo] = useState('');

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const { definicoes, upload } = await lerConfiguracoes();
      setSalva(definicoes);
      setConfig(definicoes);
      setVistos(upload.valores_vistos);
      setIdAberta(id => (definicoes.bases.some(b => b.id === id) ? id : definicoes.bases[0].id));
      setErro(null);
      setFaltaSql(!(await bancoAceitaConfiguracao()));
    } catch (err) {
      setErro(errorText(err, 'Não foi possível carregar a configuração das bases.'));
    } finally {
      setCarregando(false);
    }
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);

  const lerArquivo = async (f: File) => {
    setArquivo(f);
    setCandidatos([]);
    setLendo(true);
    setErro(null);
    try {
      const r = lerClassificados(await readSheetRows(f), f.name);
      const doArquivo = periodosDoRelatorio(r.candidatos).map(p => p.periodo);
      const ativos = activePeriodCodes(periods).filter(p => doArquivo.includes(p));
      setCandidatos(r.candidatos);
      setPeriodo(ativos[ativos.length - 1] ?? doArquivo[0] ?? '');
    } catch (err) {
      setArquivo(null);
      setErro(errorText(err, `Não foi possível ler "${f.name}".`));
    } finally {
      setLendo(false);
    }
  };

  const contagens = useMemo(() => {
    if (!config || !candidatos.length) return null;
    // Conta também as desligadas, para testar antes de ligar. Uma por vez: a exclusiva de uma não esconde a outra.
    const hoje = todayLocalIso();
    const ligadas = separarBases(candidatos, periodo, { hoje, bases: config.bases.filter(b => b.ativa) });
    return Object.fromEntries(config.bases.map(b =>
      [b.id, (b.ativa ? ligadas : separarBases(candidatos, periodo, { hoje, bases: [b] })).porBase[b.id].length]));
  }, [config, candidatos, periodo]);

  const sugestoes = useMemo<ValoresVistos>(() => {
    if (!candidatos.length) return vistos;
    const doArquivo = valoresDoRelatorio(candidatos, periodo);
    const juntar = (a: string[], b: string[]) => [...new Map([...b, ...a].map(v => [chave(v), v])).values()].sort((x, y) => x.localeCompare(y, 'pt-BR'));
    return Object.fromEntries(Object.keys(SEM_VALORES).map(k =>
      [k, juntar(doArquivo[k as keyof ValoresVistos], vistos[k as keyof ValoresVistos])])) as unknown as ValoresVistos;
  }, [candidatos, periodo, vistos]);

  if (!config || !salva) {
    return erro ? <Banner tone="red">{erro}</Banner> : <p className="py-16 text-center text-xs text-gray-400">Carregando...</p>;
  }

  const mudou = JSON.stringify(config) !== JSON.stringify(salva);
  const aberta = config.bases.find(b => b.id === idAberta) ?? config.bases[0];
  const mudarBases = (f: (bases: BaseDef[]) => BaseDef[]) => { setAviso(null); setConfig(c => c && { ...c, bases: f(c.bases) }); };
  const mudar = (patch: Partial<BaseDef>) => mudarBases(bs => bs.map(b => (b.id === aberta.id ? { ...b, ...patch } : b)));
  const isNova = (id: string) => !salva.bases.some(b => b.id === id);

  const criar = (modelo?: BaseDef) => {
    const nomes = new Set(config.bases.map(b => chave(b.nome)));
    const raiz = modelo ? `${modelo.nome} (cópia)` : 'Nova base';
    let nome = raiz;
    for (let n = 2; nomes.has(chave(nome)); n++) nome = `${raiz} ${n}`;
    // O id definitivo sai do nome na hora de salvar.
    const id = novoId('nova_base', [...config.bases, ...salva.bases].map(b => b.id));
    mudarBases(bs => [...bs, { ...(modelo ?? baseNova()), id, nome, ativa: true }]);
    setIdAberta(id);
  };

  const excluir = (b: BaseDef) => {
    if (!isNova(b.id) && !window.confirm(`Excluir a base "${b.nome}"? Os dias já publicados continuam guardados. Para só parar de usar, desligue a base.`)) return;
    mudarBases(bs => bs.filter(x => x.id !== b.id));
  };

  const salvar = async () => {
    setErro(null);
    setAviso(null);
    const limpa: ConfigBases = {
      bases: config.bases.map(b => ({ ...b, nome: b.nome.trim() })),
      listas: Object.fromEntries(LISTAS_BASE.map(l => [l.id, config.listas[l.id].map(o => ({ ...o, label: o.label.trim() }))])) as ConfigBases['listas'],
    };
    const problema = validarConfig(limpa);
    if (problema) return setErro(problema);
    // Ids novos a partir do nome final (os gravados nunca mudam: os dias publicados dependem deles).
    let abrir = aberta.id;
    const usados = new Set(limpa.bases.filter(b => !isNova(b.id)).map(b => b.id));
    limpa.bases = limpa.bases.map(b => {
      if (!isNova(b.id)) return b;
      const id = novoId(b.nome, usados);
      usados.add(id);
      if (b.id === abrir) abrir = id;
      return { ...b, id };
    });
    for (const l of LISTAS_BASE) {
      const gravadas = new Set(salva.listas[l.id].map(o => o.id));
      const ids = new Set(gravadas);
      limpa.listas[l.id] = limpa.listas[l.id].map(o => {
        if (gravadas.has(o.id)) return o;
        const id = novoId(o.label, ids);
        ids.add(id);
        return { ...o, id };
      });
    }
    setSalvando(true);
    try {
      await salvarDefinicoes(limpa);
      setSalva(limpa);
      setConfig(limpa);
      setIdAberta(abrir);
      setAviso('Configuração salva. Colunas, botões e listas já valem; quem entra em cada base muda no próximo upload.');
    } catch (err) {
      setErro(errorText(err, 'Não foi possível salvar as bases.'));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 font-['Space_Grotesk'] flex items-center gap-2"><PhoneCall className="w-5 h-5 text-emerald-600" /> Bases de Contato</h2>
          <p className="text-xs text-slate-500 mt-0.5">Quem entra em cada base, as colunas e os botões que aparecem e as listas de ligação, parecer e documentos.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex bg-gray-100 rounded-xl p-1">
            {([['bases', 'Bases'], ['listas', 'Listas']] as const).map(([id, label]) => (
              <button key={id} onClick={() => setAba(id)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${aba === id ? 'bg-white text-[#0052cc] shadow-sm' : 'text-gray-600'}`}>{label}</button>
            ))}
          </div>
          <button onClick={() => { if (!mudou || window.confirm('Descartar o que não foi salvo?')) void carregar(); }} disabled={carregando || salvando}
            title="Recarregar do banco" aria-label="Recarregar do banco" className="p-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 cursor-pointer">
            <RotateCw className={`w-4 h-4 ${carregando ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {faltaSql && <Banner tone="amber">{BACKUP_SQL_FALTANDO} Sem isso, uma base criada aqui dá erro ao publicar.</Banner>}

      {aba === 'bases' ? (
        <div className="grid gap-4 lg:grid-cols-[270px_1fr] items-start">
          <div className="space-y-4">
            <div className={`${card} !p-2`}>
              <ul>
                {config.bases.map((b, i) => (
                  <li key={b.id} className={`flex items-center rounded-xl ${b.id === aberta.id ? 'bg-blue-50' : 'hover:bg-gray-50'}`}>
                    <button onClick={() => setIdAberta(b.id)} className="flex-1 min-w-0 text-left px-3 py-2 cursor-pointer">
                      <span className={`block text-xs font-bold truncate ${b.ativa ? (b.id === aberta.id ? 'text-[#0052cc]' : 'text-gray-900') : 'text-gray-400'}`}>
                        {b.nome.trim() || 'Sem nome'} {contagens && <span className="font-semibold text-gray-500">{contagens[b.id]}</span>}
                      </span>
                      {!b.ativa && <span className="text-[10px] text-gray-400">Desligada</span>}
                    </button>
                    <button onClick={() => mudarBases(bs => trocar(bs, i, -1))} disabled={i === 0} aria-label={`Subir ${b.nome}`} className={icone}><ArrowUp className="w-3 h-3" /></button>
                    <button onClick={() => mudarBases(bs => trocar(bs, i, 1))} disabled={i === config.bases.length - 1} aria-label={`Descer ${b.nome}`} className={icone}><ArrowDown className="w-3 h-3" /></button>
                  </li>
                ))}
              </ul>
              <button onClick={() => criar()} className="mt-1 w-full px-3 py-2 rounded-xl text-xs font-bold text-[#0052cc] hover:bg-blue-50 inline-flex items-center gap-1.5 cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Nova base
              </button>
            </div>
            <div className={card}>
              <FileDrop label="Testar com um relatório" hint="Mostra quantos entrariam hoje em cada base. Nada é gravado." accept=".xlsx,.xls,.csv"
                file={arquivo} busy={lendo} summary={candidatos.length > 0 && <>{candidatos.length} oportunidades</>}
                onFile={f => void lerArquivo(f)} onClear={() => { setArquivo(null); setCandidatos([]); }} />
              {candidatos.length > 0 && (
                <select value={periodo} onChange={e => setPeriodo(e.target.value)} aria-label="Período do teste" className={`${campo} w-full mt-2`}>
                  {periodosDoRelatorio(candidatos).map(p => <option key={p.periodo} value={p.periodo}>{p.periodo} ({p.total})</option>)}
                </select>
              )}
            </div>
          </div>

          <EditorBase key={aberta.id} b={aberta} total={contagens?.[aberta.id] ?? null} sugestoes={sugestoes} mudar={mudar}
            onDuplicar={() => criar(aberta)} onExcluir={isBasePadrao(aberta.id) ? undefined : () => excluir(aberta)} />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 items-start">
          {LISTAS_BASE.map(l => (
            <EditorLista key={l.id} id={l.id} nome={l.nome} dica={l.dica} itens={config.listas[l.id]} gravados={salva.listas[l.id].map(o => o.id)}
              onChange={itens => { setAviso(null); setConfig(c => c && { ...c, listas: { ...c.listas, [l.id]: itens } }); }} />
          ))}
        </div>
      )}

      <div className="sticky bottom-3 z-20 space-y-2">
        {erro && <Banner tone="red" onClose={() => setErro(null)}>{erro}</Banner>}
        {aviso && <Banner tone="green" onClose={() => setAviso(null)}>{aviso}</Banner>}
        {mudou && (
          <div className="flex items-center justify-end gap-2 bg-white border border-gray-200 rounded-2xl shadow-lg p-2.5">
            <span className="mr-auto pl-2 text-[11px] font-semibold text-amber-700">Alterações não salvas</span>
            <button onClick={() => { setConfig(salva); setErro(null); }} disabled={salvando} className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-100 cursor-pointer">Descartar</button>
            <button onClick={() => void salvar()} disabled={salvando} className="px-5 py-2 rounded-xl bg-[#0052cc] hover:bg-[#0045ad] text-white text-xs font-bold cursor-pointer disabled:opacity-60">{salvando ? 'Salvando...' : 'Salvar'}</button>
          </div>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------

const Secao: React.FC<{ titulo: string; dica?: string; children: React.ReactNode }> = ({ titulo, dica, children }) => (
  <section className={card}>
    <h3 className="text-sm font-bold text-gray-900">{titulo}</h3>
    {dica && <p className="text-[11px] text-gray-500 mt-0.5">{dica}</p>}
    <div className="mt-3 space-y-3.5">{children}</div>
  </section>
);

const Linha: React.FC<{ titulo: string; children: React.ReactNode }> = ({ titulo, children }) => (
  <div className="grid gap-1.5 sm:grid-cols-[140px_1fr] sm:items-start">
    <span className="text-xs font-semibold text-gray-700 sm:pt-1.5">{titulo}</span>
    <div className="min-w-0">{children}</div>
  </div>
);

const Ficha: React.FC<{ on: boolean; onClick: () => void; children: React.ReactNode }> = ({ on, onClick, children }) => (
  <button type="button" onClick={onClick} aria-pressed={on}
    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${on ? 'bg-[#0052cc] border-[#0052cc] text-white' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
    {children}
  </button>
);

const Chave: React.FC<{ on: boolean; onChange: (v: boolean) => void; titulo: string; dica?: string }> = ({ on, onChange, titulo, dica }) => (
  <label className="flex items-start gap-2 text-xs text-gray-700 cursor-pointer">
    <input type="checkbox" checked={on} onChange={e => onChange(e.target.checked)} className="mt-0.5 accent-[#0052cc]" />
    <span><b>{titulo}</b>{dica && <span className="block text-[11px] text-gray-500">{dica}</span>}</span>
  </label>
);

/** Lista de valores do relatório: escolher das sugestões ou escrever. */
const Valores: React.FC<{ id: string; nome: string; valores: string[]; sugestoes: string[]; vazio: string; onChange: (v: string[]) => void }> = ({ id, nome, valores, sugestoes, vazio, onChange }) => {
  const [novo, setNovo] = useState('');
  const livres = sugestoes.filter(s => !valores.some(v => chave(v) === chave(s)));
  const juntar = (v: string) => {
    const t = v.trim();
    if (t && !valores.some(x => chave(x) === chave(t))) onChange([...valores, t]);
    setNovo('');
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {valores.map(v => (
        <span key={v} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-lg bg-blue-50 border border-blue-200 text-[11px] font-semibold text-[#0052cc]">
          {v}<button type="button" onClick={() => onChange(valores.filter(x => x !== v))} aria-label={`Tirar ${v}`} className="p-0.5 rounded hover:bg-blue-100 cursor-pointer"><X className="w-3 h-3" /></button>
        </span>
      ))}
      {!valores.length && <span className="text-[11px] text-gray-500">{vazio}</span>}
      {/* Pouca opção: vira botão. Muita: caixa com sugestões. */}
      {livres.length > 0 && livres.length <= 6 && livres.map(s => <Ficha key={s} on={false} onClick={() => juntar(s)}>+ {s}</Ficha>)}
      {(livres.length === 0 || livres.length > 6) && (
        <form onSubmit={e => { e.preventDefault(); juntar(novo); }} className="inline-flex items-center gap-1">
          <input list={`sug-${id}`} value={novo} aria-label={`Acrescentar: ${nome}`} placeholder={livres.length ? 'Escolher ou escrever' : 'Escrever como vem no relatório'}
            onChange={e => (livres.includes(e.target.value) ? juntar(e.target.value) : setNovo(e.target.value))} className={`${campo} !h-8 w-56`} />
          <datalist id={`sug-${id}`}>{livres.map(s => <option key={s} value={s} />)}</datalist>
          <button type="submit" disabled={!novo.trim()} aria-label={`Incluir: ${nome}`} className={icone}><Plus className="w-3.5 h-3.5" /></button>
        </form>
      )}
    </div>
  );
};

const Numero: React.FC<{ valor: number; onChange: (n: number) => void; rotulo: string; min?: number }> = ({ valor, onChange, rotulo, min = -365 }) => (
  <input type="number" value={valor} min={min} max={365} aria-label={rotulo}
    onChange={e => { const n = Math.trunc(Number(e.target.value)); if (Number.isFinite(n)) onChange(Math.min(365, Math.max(min, n))); }}
    className={`${campo} !h-8 w-20 text-center`} />
);

const EditorBase: React.FC<{
  b: BaseDef;
  total: number | null;
  sugestoes: ValoresVistos;
  mudar: (patch: Partial<BaseDef>) => void;
  onDuplicar: () => void;
  onExcluir?: () => void;
}> = ({ b, total, sugestoes, mudar, onDuplicar, onExcluir }) => {
  const outrasFases = [...new Map([...b.fases, ...sugestoes.fases].map(f => [chave(f), f])).entries()]
    .filter(([k]) => k !== 'desistente' && !FASES_BASE.some(f => f.id === k));
  const colunasFora = COLUNAS_BASE.filter(c => !b.colunas.includes(c.id));
  const mudarColuna = (i: number, delta: number) => mudar({ colunas: trocar(b.colunas, i, delta) });

  return (
    <div className="space-y-4 min-w-0">
      <section className={card}>
        <div className="flex flex-wrap items-center gap-3">
          <input value={b.nome} onChange={e => mudar({ nome: e.target.value })} maxLength={40} placeholder="Nome da base" aria-label="Nome da base" className={`${campo} flex-1 min-w-[180px] !text-sm font-bold`} />
          <Chave on={b.ativa} onChange={ativa => mudar({ ativa })} titulo="Ligada" />
          <button onClick={onDuplicar} className={icone} title="Criar uma cópia desta base" aria-label="Duplicar base"><Copy className="w-4 h-4" /></button>
          {onExcluir && <button onClick={onExcluir} className={`${icone} hover:!text-red-600 hover:!bg-red-50`} title="Excluir base" aria-label="Excluir base"><Trash2 className="w-4 h-4" /></button>}
        </div>
        <p className="mt-2.5 text-xs text-gray-600">
          {descreverRegra(b)}{total !== null && <b className="text-[#0052cc]"> · {total} no relatório de teste</b>}
        </p>
      </section>

      <Secao titulo="Quem entra" dica="O candidato precisa atender a tudo. Desistente nunca entra. Vale a partir do próximo upload.">
        <Linha titulo="Fase">
          <div className="flex flex-wrap gap-1.5">
            {FASES_BASE.map(f => <Ficha key={f.id} on={b.fases.includes(f.id)} onClick={() => mudar({ fases: alternar(b.fases, f.id) })}>{f.nome}</Ficha>)}
            {outrasFases.map(([k, nome]) => <Ficha key={k} on={b.fases.includes(k)} onClick={() => mudar({ fases: alternar(b.fases, k) })}>{nome}</Ficha>)}
          </div>
        </Linha>
        <Linha titulo="Pagamento">
          <div className="flex flex-wrap gap-1.5">
            {([['qualquer', 'Tanto faz'], ['nao_pago', 'Não pagou'], ['pago', 'Pagou']] as const).map(([id, t]) => <Ficha key={id} on={b.pagamento === id} onClick={() => mudar({ pagamento: id })}>{t}</Ficha>)}
          </div>
        </Linha>
        <Linha titulo="Documentação">
          <div className="flex flex-wrap gap-1.5">
            {([['qualquer', 'Tanto faz'], ['pendente', 'Não entregue'], ['entregue', 'Entregue']] as const).map(([id, t]) => <Ficha key={id} on={b.documentacao === id} onClick={() => mudar({ documentacao: id })}>{t}</Ficha>)}
          </div>
        </Linha>
        <Linha titulo="Modelo">
          <div className="flex flex-wrap gap-1.5">
            <Ficha on={!b.modelos.length} onClick={() => mudar({ modelos: [] })}>Todos</Ficha>
            {MODALIDADES_GRADUACAO.map(m => <Ficha key={m.group} on={b.modelos.includes(m.group)} onClick={() => mudar({ modelos: alternar(b.modelos, m.group) })}>{m.nome}</Ficha>)}
          </div>
        </Linha>
        <Linha titulo="Vencimento da P1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
            <Ficha on={!b.vencimento} onClick={() => mudar({ vencimento: null })}>Tanto faz</Ficha>
            <Ficha on={!!b.vencimento} onClick={() => mudar({ vencimento: b.vencimento ?? { de: 0, ate: 7 } })}>Entre dois dias</Ficha>
            {b.vencimento && (
              <>
                <span>de</span><Numero valor={b.vencimento.de} rotulo="Vencimento: primeiro dia" onChange={de => mudar({ vencimento: { de, ate: b.vencimento!.ate } })} />
                <span>até</span><Numero valor={b.vencimento.ate} rotulo="Vencimento: último dia" onChange={ate => mudar({ vencimento: { de: b.vencimento!.de, ate } })} />
                <span className="text-[11px] text-gray-500">dias. 0 = vence hoje, -1 = venceu ontem</span>
              </>
            )}
          </div>
        </Linha>
        <Linha titulo="Inscrição">
          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
            <Ficha on={b.inscrito_ha_ate === null} onClick={() => mudar({ inscrito_ha_ate: null })}>Tanto faz</Ficha>
            <Ficha on={b.inscrito_ha_ate !== null} onClick={() => mudar({ inscrito_ha_ate: b.inscrito_ha_ate ?? 3 })}>Recente</Ficha>
            {b.inscrito_ha_ate !== null && <><span>nos últimos</span><Numero min={0} valor={b.inscrito_ha_ate} rotulo="Inscrito nos últimos dias" onChange={n => mudar({ inscrito_ha_ate: n })} /><span>dias</span></>}
          </div>
        </Linha>
        {FILTROS_LISTA.map(f => (
          <Linha key={f.id} titulo={f.nome}>
            <Valores id={f.id} nome={f.nome} valores={b[f.id]} sugestoes={sugestoes[f.id]} vazio="Todos." onChange={v => mudar({ [f.id]: v })} />
          </Linha>
        ))}
        <Linha titulo="Agente">
          <div className="space-y-2">
            <Chave on={b.por_agente} onChange={por_agente => mudar({ por_agente })} titulo="Só os agentes da lista" dica="A lista também pode ser mudada em Atualizar base." />
            {b.por_agente && <Valores id="agentes" nome="Agente" valores={b.agentes} sugestoes={sugestoes.agentes} vazio="Lista vazia: ninguém entra." onChange={agentes => mudar({ agentes })} />}
          </div>
        </Linha>
        <Linha titulo="Outras bases">
          <Chave on={b.exclusiva} onChange={exclusiva => mudar({ exclusiva })} titulo="Quem entra aqui sai das outras" dica="Desmarcado, o candidato aparece em todas as bases em que se encaixa." />
        </Linha>
      </Secao>

      <Secao titulo="Colunas da tabela" dica="Nome vem sempre primeiro e Ações por último. O Excel exportado segue a mesma ordem.">
        <ol className="grid gap-1 sm:grid-cols-2 xl:grid-cols-3">
          {b.colunas.map((id, i) => (
            <li key={id} className="flex items-center gap-1 rounded-xl border border-gray-200 pl-3 pr-1 py-0.5 text-xs text-gray-800">
              <span className="w-5 text-[11px] text-gray-400 tabular-nums">{i + 1}</span>
              <span className="flex-1 truncate font-semibold">{nomeDaColuna(id)}</span>
              <button onClick={() => mudarColuna(i, -1)} disabled={i === 0} aria-label={`Antes: ${nomeDaColuna(id)}`} className={icone}><ArrowLeft className="w-3 h-3" /></button>
              <button onClick={() => mudarColuna(i, 1)} disabled={i === b.colunas.length - 1} aria-label={`Depois: ${nomeDaColuna(id)}`} className={icone}><ArrowRight className="w-3 h-3" /></button>
              <button onClick={() => mudar({ colunas: b.colunas.filter(c => c !== id) })} disabled={b.colunas.length === 1} aria-label={`Tirar coluna ${nomeDaColuna(id)}`} className={icone}><X className="w-3.5 h-3.5" /></button>
            </li>
          ))}
        </ol>
        {colunasFora.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-gray-500">Acrescentar:</span>
            {colunasFora.map(c => <Ficha key={c.id} on={false} onClick={() => mudar({ colunas: incluirColuna(b.colunas, c.id) })}>+ {c.nome}</Ficha>)}
          </div>
        )}
      </Secao>

      <Secao titulo="Botões e divisão">
        <Linha titulo="Botões de ação">
          <div className="flex flex-wrap gap-1.5">
            {ACOES_BASE.map(a => <Ficha key={a.id} on={b.acoes.includes(a.id)} onClick={() => mudar({ acoes: alternar(b.acoes, a.id) })}>{a.nome}</Ficha>)}
          </div>
        </Linha>
        <Linha titulo="Divisão">
          <Chave on={b.evitar_repetir} onChange={evitar_repetir => mudar({ evitar_repetir })} titulo="Evitar o consultor que falou ontem com o candidato" dica="Considera o último dia em que houve base. Quem participa da divisão é marcado em Atualizar base." />
        </Linha>
      </Secao>
    </div>
  );
};

const EditorLista: React.FC<{ id: ListaId; nome: string; dica: string; itens: Opcao[]; gravados: string[]; onChange: (itens: Opcao[]) => void }> = ({ id, nome, dica, itens, gravados, onChange }) => (
  <section className={card}>
    <h3 className="text-sm font-bold text-gray-900">{nome}</h3>
    <p className="text-[11px] text-gray-500 mt-0.5">{dica}</p>
    <ul className="mt-3 space-y-1">
      {itens.map((o, i) => (
        <li key={o.id} className="flex items-center gap-1">
          <input value={o.label} maxLength={60} onChange={e => onChange(itens.map(x => (x.id === o.id ? { ...x, label: e.target.value } : x)))} placeholder="Nome da opção"
            aria-label={`${nome}: opção ${i + 1}`} className={`${campo} !h-8 flex-1 min-w-0 ${o.oculta ? 'text-gray-400 line-through' : ''}`} />
          <button onClick={() => onChange(trocar(itens, i, -1))} disabled={i === 0} aria-label={`Subir ${o.label}`} className={icone}><ArrowUp className="w-3 h-3" /></button>
          <button onClick={() => onChange(trocar(itens, i, 1))} disabled={i === itens.length - 1} aria-label={`Descer ${o.label}`} className={icone}><ArrowDown className="w-3 h-3" /></button>
          {gravados.includes(o.id) ? (
            // Opção já gravada só sai de uso: contatos antigos ainda apontam para ela.
            <button onClick={() => onChange(itens.map(x => (x.id === o.id ? { id: x.id, label: x.label, ...(x.oculta ? {} : { oculta: true }) } : x)))}
              title={o.oculta ? 'Voltar a usar' : 'Tirar de uso (o histórico continua)'} aria-label={`${o.oculta ? 'Voltar a usar' : 'Tirar de uso'}: ${o.label}`} className={icone}>
              {o.oculta ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          ) : (
            <button onClick={() => onChange(itens.filter(x => x.id !== o.id))} aria-label={`Remover ${o.label || 'opção'}`} className={icone}><Trash2 className="w-3.5 h-3.5" /></button>
          )}
        </li>
      ))}
    </ul>
    <button onClick={() => onChange([...itens, { id: novoId(`nova_${id}`, itens.map(o => o.id).concat(gravados)), label: '' }])}
      className="mt-2 px-2 py-1.5 rounded-lg text-xs font-bold text-[#0052cc] hover:bg-blue-50 inline-flex items-center gap-1.5 cursor-pointer">
      <Plus className="w-3.5 h-3.5" /> Acrescentar
    </button>
  </section>
);

export default ConfigBasesPage;
