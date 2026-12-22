/**
 * Configuração das bases de contato (Configurações → Bases de Contato), sem tela nem banco.
 *
 * Cada base diz quem entra (regras sobre o relatório "Classificados"), quais colunas e botões
 * aparecem e como divide. Fica em app_settings.base_definicoes; sem nada gravado valem as
 * seis bases de CONFIG_PADRAO. A leitura do relatório e a separação ficam em baseContatos.ts.
 */
import { MODALIDADES_GRADUACAO, gruposDaBu } from './businessUnits';
import { stripAccents } from './text';

/** Texto para comparar: sem acento, minúsculo, espaços simples e sem as setas do Salesforce. */
export const chave = (v: unknown) => stripAccents(v).replace(/[↑↓]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');

// ---------------------------------------------------------------------------
// Colunas e botões

export const COLUNAS_BASE = [
  { id: 'oportunidade', nome: 'Oportunidade' },
  { id: 'curso', nome: 'Curso' },
  { id: 'modelo', nome: 'Modelo' },
  { id: 'turno', nome: 'Turno' },
  { id: 'telefone', nome: 'Telefone' },
  { id: 'vencimento', nome: 'Vencimento P1' },
  { id: 'inscricao', nome: 'Data da inscrição' },
  { id: 'fase', nome: 'Fase' },
  { id: 'forma_ingresso', nome: 'Forma de ingresso' },
  { id: 'agente', nome: 'Agente' },
  { id: 'canal', nome: 'Canal' },
  { id: 'valor_pago', nome: 'Valor pago' },
  { id: 'documentos', nome: 'Documentos' },
  { id: 'consultor', nome: 'Consultor' },
  { id: 'mensagem', nome: 'Mensagem' },
  { id: 'ligacao', nome: 'Ligação' },
  { id: 'parecer', nome: 'Parecer' },
  { id: 'observacao', nome: 'Observação' },
] as const;
export type ColunaId = (typeof COLUNAS_BASE)[number]['id'];
export const nomeDaColuna = (id: ColunaId) => COLUNAS_BASE.find(c => c.id === id)?.nome ?? id;

const COLUNAS_DE_CONTATO: ColunaId[] = ['consultor', 'mensagem', 'ligacao', 'parecer', 'observacao'];
/** Acrescenta a coluna: dados do candidato antes do bloco do contato; as do contato, no fim. */
export function incluirColuna(colunas: ColunaId[], nova: ColunaId): ColunaId[] {
  const i = COLUNAS_DE_CONTATO.includes(nova) ? -1 : colunas.findIndex(c => COLUNAS_DE_CONTATO.includes(c));
  return i < 0 ? [...colunas, nova] : [...colunas.slice(0, i), nova, ...colunas.slice(i)];
}

/** Botões da coluna Ações (o histórico aparece sempre). */
export const ACOES_BASE = [
  { id: 'documentos', nome: 'Documentos pendentes' },
  { id: 'venda', nome: 'Lançar venda' },
  { id: 'promessa', nome: 'Promessa de pagamento' },
  { id: 'desistencia', nome: 'Marcar desistência' },
] as const;
export type AcaoId = (typeof ACOES_BASE)[number]['id'];

// ---------------------------------------------------------------------------
// Bases

/** Fases em que um candidato pode entrar numa base (Desistente nunca entra). O id é o nome comparável. */
export const FASES_BASE = [
  { id: 'classificado', nome: 'Classificado' },
  { id: 'inscrito', nome: 'Inscrito' },
  { id: 'matricula financeira', nome: 'Matrícula financeira' },
  { id: 'matricula academica', nome: 'Matrícula acadêmica' },
] as const;

export const FILTROS_LISTA = [
  { id: 'turnos', nome: 'Turno' },
  { id: 'cursos', nome: 'Curso' },
  { id: 'formas_ingresso', nome: 'Forma de ingresso' },
  { id: 'canais', nome: 'Canal' },
] as const;
export type FiltroLista = (typeof FILTROS_LISTA)[number]['id'];

export interface BaseDef {
  /** Gravado em base_dia.base; nunca muda depois de criado. */
  id: string;
  nome: string;
  /** Desligada: não entra nos próximos uploads. Os dias já publicados continuam. */
  ativa: boolean;
  /** Fases aceitas (nome comparável, ver `chave`). */
  fases: string[];
  pagamento: 'qualquer' | 'nao_pago' | 'pago';
  documentacao: 'qualquer' | 'pendente' | 'entregue';
  /** Modalidades (`group` de businessUnits.ts). Vazio = todas. */
  modelos: string[];
  /** Vencimento da P1 em dias a partir do dia da base (0 = vence hoje; negativo = já venceu). null = não olha. */
  vencimento: { de: number; ate: number } | null;
  /** Só quem se inscreveu nos últimos N dias (0 = no próprio dia). null = não olha. */
  inscrito_ha_ate: number | null;
  turnos: string[];
  cursos: string[];
  formas_ingresso: string[];
  canais: string[];
  /** Só candidatos dos agentes da lista. Com a lista vazia, ninguém entra. */
  por_agente: boolean;
  agentes: string[];
  /** Quem entra aqui sai das outras bases. */
  exclusiva: boolean;
  /** Na divisão, evita quem falou com o candidato no último dia de base. */
  evitar_repetir: boolean;
  /** Colunas da tabela, na ordem. Nome vem sempre antes e Ações sempre depois. */
  colunas: ColunaId[];
  acoes: AcaoId[];
}

export interface Opcao {
  id: string;
  label: string;
  /** Fora de uso: some das escolhas novas, mas o que já foi gravado continua com o nome. */
  oculta?: boolean;
}

export const LISTAS_BASE = [
  { id: 'ligacao', nome: 'Ligação', dica: 'Resultado da ligação. "Não liguei" aparece sempre.' },
  { id: 'parecer', nome: 'Parecer', dica: '"Vai pagar" é gravado sozinho quando alguém cadastra uma promessa.' },
  { id: 'documentos', nome: 'Documentos', dica: 'Documentos que podem faltar.' },
  { id: 'motivos', nome: 'Motivos de desistência', dica: 'O motivo "Outro" pede uma observação.' },
] as const;
export type ListaId = (typeof LISTAS_BASE)[number]['id'];
export type Listas = Record<ListaId, Opcao[]>;

export interface ConfigBases {
  bases: BaseDef[];
  listas: Listas;
}

const COLUNAS_PADRAO: ColunaId[] = ['oportunidade', 'curso', 'modelo', 'turno', 'telefone', 'consultor', 'mensagem', 'ligacao', 'parecer', 'observacao'];

/** Base em branco: em aberto (Classificado/Inscrito) sem pagamento. */
export const baseNova = (extra: Partial<BaseDef> = {}): BaseDef => ({
  id: '', nome: '', ativa: true,
  fases: ['classificado', 'inscrito'], pagamento: 'nao_pago', documentacao: 'qualquer', modelos: [],
  vencimento: null, inscrito_ha_ate: null, turnos: [], cursos: [], formas_ingresso: [], canais: [],
  por_agente: false, agentes: [], exclusiva: false, evitar_repetir: true,
  colunas: [...COLUNAS_PADRAO], acoes: ['venda', 'promessa', 'desistencia'],
  ...extra,
});

const matFin: Partial<BaseDef> = { fases: ['matricula financeira'], pagamento: 'qualquer' };

/** As seis bases do hub. BU pela composição de businessUnits.ts. */
export const basesPadrao = (agentesFdv: string[] = []): BaseDef[] => [
  baseNova({ id: 'bu_pres', nome: 'BU Pres', modelos: gruposDaBu('bu_presencial') }),
  baseNova({ id: 'bu_dig', nome: 'BU Dig', modelos: gruposDaBu('bu_digital') }),
  baseNova({
    id: 'boletos', nome: 'Boletos a vencer', vencimento: { de: 0, ate: 7 },
    colunas: ['oportunidade', 'curso', 'modelo', 'turno', 'telefone', 'vencimento', 'consultor', 'mensagem', 'ligacao', 'parecer', 'observacao'],
  }),
  baseNova({ id: 'gap_doc', nome: 'Gap de doc', ...matFin, documentacao: 'pendente', acoes: ['documentos', 'venda', 'promessa', 'desistencia'] }),
  baseNova({ id: 'enturmacao', nome: 'Enturmação', ...matFin, documentacao: 'entregue' }),
  baseNova({ id: 'fdv', nome: 'FDV', por_agente: true, agentes: agentesFdv }),
];
const IDS_PADRAO = new Set(['bu_pres', 'bu_dig', 'boletos', 'gap_doc', 'enturmacao', 'fdv']);
/** Bases que vieram com o hub: podem ser desligadas, mas não excluídas. */
export const isBasePadrao = (id: string) => IDS_PADRAO.has(id);

export const LISTAS_PADRAO: Listas = {
  ligacao: [
    { id: 'atendeu', label: 'Atendeu' },
    { id: 'nao_atendeu', label: 'Não atendeu' },
    { id: 'caixa_postal', label: 'Caixa postal' },
    { id: 'numero_incorreto', label: 'Número incorreto' },
    { id: 'desligou', label: 'Desligou' },
  ],
  parecer: [
    { id: 'sem_retorno', label: 'Sem retorno' },
    { id: 'retornar', label: 'Pediu para retornar' },
    { id: 'vai_pagar', label: 'Vai pagar' },
    { id: 'vai_entregar_doc', label: 'Vai entregar documento' },
    { id: 'sem_interesse', label: 'Sem interesse' },
    { id: 'ja_matriculado', label: 'Já matriculado' },
    { id: 'outro', label: 'Outro (ver observação)' },
  ],
  documentos: [
    { id: 'contrato', label: 'Contrato' },
    { id: 'contrato_reab', label: 'Contrato (reabertura)' },
    { id: 'carta', label: 'Carta' },
    { id: 'ensino_medio', label: 'Ensino médio' },
    { id: 'historico', label: 'Histórico' },
    { id: 'diploma', label: 'Diploma' },
    { id: 'rg_cpf', label: 'RG e CPF' },
    { id: 'boletim_enem', label: 'Boletim do ENEM' },
    { id: 'certidao_casamento', label: 'Certidão de casamento' },
    { id: 'comprovante', label: 'Comprovante' },
  ],
  motivos: [
    { id: 'financeiro', label: 'Sem condição financeira' },
    { id: 'outra_instituicao', label: 'Foi para outra instituição' },
    { id: 'mudou_curso', label: 'Quer outro curso' },
    { id: 'horario_local', label: 'Horário ou local' },
    { id: 'sem_interesse', label: 'Sem interesse' },
    { id: 'outro', label: 'Outro (ver observação)' },
  ],
};

export const configPadrao = (agentesFdv: string[] = []): ConfigBases => ({ bases: basesPadrao(agentesFdv), listas: LISTAS_PADRAO });

// ---------------------------------------------------------------------------
// Consultas

export const labelDe = (lista: readonly Opcao[], id: string) => lista.find(o => o.id === id)?.label ?? id;
/** Opções para escolher: as em uso e as já marcadas (mesmo que tenham saído de uso). */
export const opcoesEmUso = (lista: readonly Opcao[], marcadas: string[] = []) => lista.filter(o => !o.oculta || marcadas.includes(o.id));

export const basesAtivas = (config: ConfigBases) => config.bases.filter(b => b.ativa);
/** Base que já saiu da configuração (excluída) aparece pelo id: "lista_espera" → "Lista espera". */
export const nomeDaBase = (config: ConfigBases, id: string) => {
  const nome = config.bases.find(b => b.id === id)?.nome;
  if (nome) return nome;
  const t = id.replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
};
/** Definição da base, ou uma em branco com o mesmo id se ela não existe mais (dia antigo). */
export const definicaoDaBase = (config: ConfigBases, id: string): BaseDef =>
  config.bases.find(b => b.id === id) ?? baseNova({ id, nome: nomeDaBase(config, id), ativa: false });

const juntar = (itens: string[], fim = ' e ') => (itens.length <= 1 ? itens.join('') : `${itens.slice(0, -1).join(', ')}${fim}${itens[itens.length - 1]}`);
const diaPorExtenso = (n: number) => (n === 0 ? 'hoje' : n === 1 ? 'amanhã' : n === -1 ? 'ontem' : n > 0 ? `daqui a ${n} dias` : `${-n} dias atrás`);

/** Regra da base em uma linha, montada a partir da configuração. */
export function descreverRegra(b: BaseDef): string {
  const fases = juntar(b.fases.map(f => FASES_BASE.find(x => x.id === f)?.nome ?? f), ' ou ');
  const partes = [
    `${fases || 'Nenhuma fase'}${b.pagamento === 'nao_pago' ? ' sem pagamento' : b.pagamento === 'pago' ? ' com pagamento' : ''}`,
    b.modelos.length ? juntar(b.modelos.map(g => MODALIDADES_GRADUACAO.find(m => m.group === g)?.nome ?? g)) : '',
    b.documentacao === 'pendente' ? 'documentação não entregue' : b.documentacao === 'entregue' ? 'documentação entregue' : '',
    b.vencimento
      ? b.vencimento.de === b.vencimento.ate
        ? `P1 vence ${diaPorExtenso(b.vencimento.de)}`
        : `P1 vence de ${diaPorExtenso(b.vencimento.de)} até ${diaPorExtenso(b.vencimento.ate)}`
      : '',
    b.inscrito_ha_ate === null ? '' : b.inscrito_ha_ate === 0 ? 'inscrito no dia' : `inscrito nos últimos ${b.inscrito_ha_ate} dias`,
    ...FILTROS_LISTA.map(f => (b[f.id].length ? `${f.nome.toLowerCase()}: ${juntar(b[f.id], ' ou ')}` : '')),
    b.por_agente ? 'agentes da lista' : '',
    b.exclusiva ? 'sai das outras bases' : '',
  ];
  return partes.filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------------------
// Criar, conferir e ler o que está gravado

/** Id a partir do nome ("Lista de Espera" → lista_de_espera), sem repetir os que existem. */
export function novoId(nome: string, existentes: Iterable<string>): string {
  const usados = new Set(existentes);
  const raiz = chave(nome).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 34) || 'item';
  let id = raiz;
  for (let n = 2; usados.has(id); n++) id = `${raiz}_${n}`;
  return id;
}

/** Primeiro problema da configuração, em português, ou null. */
export function validarConfig(config: ConfigBases): string | null {
  const nomes = new Set<string>();
  for (const b of config.bases) {
    const nome = b.nome.trim();
    if (!nome) return 'Toda base precisa de um nome.';
    if (nomes.has(chave(nome))) return `Há duas bases com o nome "${nome}".`;
    nomes.add(chave(nome));
    if (!b.fases.length) return `${nome}: escolha pelo menos uma fase.`;
    if (b.vencimento && b.vencimento.de > b.vencimento.ate) return `${nome}: no vencimento da P1, o primeiro dia precisa vir antes do último.`;
    if (!b.colunas.length) return `${nome}: deixe pelo menos uma coluna.`;
  }
  if (!config.bases.some(b => b.ativa)) return 'Deixe pelo menos uma base ligada.';
  for (const l of LISTAS_BASE) {
    const vistos = new Set<string>();
    for (const o of config.listas[l.id]) {
      if (!o.label.trim()) return `${l.nome}: há uma opção sem nome.`;
      if (vistos.has(chave(o.label))) return `${l.nome}: "${o.label.trim()}" está repetido.`;
      vistos.add(chave(o.label));
    }
    if (!config.listas[l.id].some(o => !o.oculta)) return `${l.nome}: deixe pelo menos uma opção em uso.`;
  }
  return null;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const textos = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.trim() !== ''))] : []);
const inteiro = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : null);
const umDe = <T extends string>(v: unknown, opcoes: readonly T[], padrao: T): T => (opcoes.includes(v as T) ? (v as T) : padrao);

function lerBase(v: unknown): BaseDef | null {
  const o = obj(v);
  if (typeof o.id !== 'string' || !/^[a-z0-9_]{1,40}$/.test(o.id) || typeof o.nome !== 'string') return null;
  const venc = obj(o.vencimento);
  const de = inteiro(venc.de);
  const ate = inteiro(venc.ate);
  const colunas = textos(o.colunas).filter((c): c is ColunaId => COLUNAS_BASE.some(x => x.id === c));
  return {
    id: o.id,
    nome: o.nome,
    ativa: o.ativa !== false,
    fases: textos(o.fases).map(chave),
    pagamento: umDe(o.pagamento, ['qualquer', 'nao_pago', 'pago'], 'qualquer'),
    documentacao: umDe(o.documentacao, ['qualquer', 'pendente', 'entregue'], 'qualquer'),
    modelos: textos(o.modelos),
    vencimento: de !== null && ate !== null ? { de, ate } : null,
    inscrito_ha_ate: inteiro(o.inscrito_ha_ate),
    turnos: textos(o.turnos), cursos: textos(o.cursos), formas_ingresso: textos(o.formas_ingresso), canais: textos(o.canais),
    por_agente: o.por_agente === true,
    agentes: textos(o.agentes),
    exclusiva: o.exclusiva === true,
    evitar_repetir: o.evitar_repetir !== false,
    colunas: colunas.length ? colunas : [...COLUNAS_PADRAO],
    acoes: textos(o.acoes).filter((a): a is AcaoId => ACOES_BASE.some(x => x.id === a)),
  };
}

const lerLista = (v: unknown, padrao: Opcao[]): Opcao[] => {
  if (!Array.isArray(v)) return padrao;
  const lista = v.map(obj)
    .filter(o => typeof o.id === 'string' && o.id && typeof o.label === 'string')
    .map(o => ({ id: o.id as string, label: o.label as string, ...(o.oculta === true ? { oculta: true } : {}) }));
  return lista.length ? lista : padrao;
};

/** Valor de app_settings.base_definicoes → configuração. Sem nada gravado, o padrão com os agentes da FDV de antes. */
export function lerConfigGravada(valor: unknown, agentesFdv: string[] = []): ConfigBases {
  const o = obj(valor);
  const vistos = new Set<string>();
  const bases = (Array.isArray(o.bases) ? o.bases : []).map(lerBase).filter((b): b is BaseDef => {
    if (!b || vistos.has(b.id)) return false;
    vistos.add(b.id);
    return true;
  });
  const listas = obj(o.listas);
  return {
    bases: bases.length ? bases : basesPadrao(agentesFdv),
    listas: Object.fromEntries(LISTAS_BASE.map(l => [l.id, lerLista(listas[l.id], LISTAS_PADRAO[l.id])])) as Listas,
  };
}
