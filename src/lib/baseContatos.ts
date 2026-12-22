/**
 * Base de contatos do dia (menu Base): regras sem tela.
 *
 * O admin sobe o relatório "Classificados" do Salesforce (.xlsx). Aqui ficam a leitura
 * do arquivo e a separação nas bases. Quem entra em cada base, as colunas e as listas são
 * configuração: baseDefinicoes.ts. Tabelas em supabase/base-contatos.sql.
 */
import type { Row } from './coordenacao';
import { comparePeriodCodes } from './academicPeriods';
import { chave, type BaseDef } from './baseDefinicoes';
import { grupoDaModalidade } from './businessUnits';
import { daysBetween, excelSerialToIso } from './dates';
import type { ModalityType, ProductChannelFDI, ShiftType } from '../types';

// ---------------------------------------------------------------------------
// Leitura do relatório

/** Uma linha do relatório "Classificados" do Salesforce. */
export interface CandidatoSf {
  oportunidade: string;
  nome: string;
  celular: string;
  modeloEnsino: string;
  curso: string;
  turno: string;
  periodo: string;
  fase: string;
  formaIngresso: string;
  agente: string;
  canal: string;
  /** Valor pago (0 = não pagou). */
  valorPago: number;
  /** aaaa-mm-dd ou '' */
  dataBaixa: string;
  /** aaaa-mm-dd ou '' */
  vencimentoP1: string;
  docEntregue: boolean;
  /** aaaa-mm-dd ou '' */
  inscricao: string;
}

/** Colunas do relatório: campo → nomes aceitos no cabeçalho (sem acento, minúsculo). */
const COLUNAS: Record<keyof CandidatoSf, { nomes: string[]; obrigatoria: boolean }> = {
  oportunidade: { nomes: ['nome da oportunidade', 'oportunidade'], obrigatoria: true },
  nome: { nomes: ['nome da conta'], obrigatoria: true },
  celular: { nomes: ['telefone celular', 'celular'], obrigatoria: true },
  modeloEnsino: { nomes: ['modelo de ensino'], obrigatoria: true },
  curso: { nomes: ['curso'], obrigatoria: true },
  turno: { nomes: ['turno'], obrigatoria: false },
  periodo: { nomes: ['periodo academico'], obrigatoria: true },
  fase: { nomes: ['fase'], obrigatoria: true },
  formaIngresso: { nomes: ['forma de ingresso'], obrigatoria: false },
  agente: { nomes: ['nome do agente'], obrigatoria: false },
  canal: { nomes: ['detalhe do canal'], obrigatoria: false },
  valorPago: { nomes: ['valor pago'], obrigatoria: true },
  dataBaixa: { nomes: ['data baixa do pagamento'], obrigatoria: false },
  vencimentoP1: { nomes: ['data vencimento p1'], obrigatoria: true },
  docEntregue: { nomes: ['documentacao obrigatoria entregue'], obrigatoria: true },
  inscricao: { nomes: ['data/hora inscricao', 'data hora inscricao'], obrigatoria: false },
};

const texto = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

/**
 * Número da oportunidade com 13 dígitos. O Excel tira os zeros da frente
 * (0000954369293 vira 954369293); os dois viram o mesmo número. '' se não for número.
 */
export function normalizarOportunidade(v: unknown): string {
  const digits = texto(v).replace(/\s/g, '');
  if (!/^\d+$/.test(digits)) return '';
  const semZeros = digits.replace(/^0+/, '');
  if (!semZeros) return '';
  return semZeros.padStart(13, '0');
}

/** Data de uma célula (dd/mm/aaaa, com ou sem hora; serial do Excel; Date) → aaaa-mm-dd. */
export function dataDaCelula(v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date) {
    return Number.isNaN(v.getTime()) ? '' : `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  if (typeof v === 'number') return excelSerialToIso(v) ?? '';
  const m = String(v).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const iso = String(v).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : '';
}

/** Valor em reais de uma célula ("269.1", "1.234,50", 199). Vazio = 0; texto que não é número = null. */
export function valorDaCelula(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).trim().replace(/^R\$\s*/i, '');
  if (!s) return 0;
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const simNao = (v: unknown) => /^(true|verdadeiro|sim|s|1)$/i.test(texto(v));

export interface LeituraClassificados {
  candidatos: CandidatoSf[];
  /** Linhas que pareciam de candidato mas foram ignoradas (com o motivo). */
  ignoradas: { linha: number; motivo: string }[];
  /** Oportunidades que apareceram mais de uma vez (fica a primeira). */
  repetidas: number;
}

/**
 * Lê o relatório "Classificados" (matriz de células da primeira aba).
 * O cabeçalho é a primeira linha que tem "Nome da oportunidade" e "Fase"; o título e os
 * filtros acima dele e as linhas de total no fim ("Total", "Soma", "Contagem") são ignorados.
 */
export function lerClassificados(rows: Row[], arquivo: string): LeituraClassificados {
  const headerIdx = rows.findIndex(r => {
    const cells = (r ?? []).map(chave);
    return cells.includes('nome da oportunidade') && cells.includes('fase');
  });
  if (headerIdx < 0) {
    throw new Error(`"${arquivo}" não parece o relatório de Classificados do Salesforce: não achei as colunas "Nome da oportunidade" e "Fase".`);
  }
  const header = rows[headerIdx].map(chave);
  const idx = {} as Record<keyof CandidatoSf, number>;
  const faltando: string[] = [];
  for (const [campo, def] of Object.entries(COLUNAS) as [keyof CandidatoSf, (typeof COLUNAS)[keyof CandidatoSf]][]) {
    const i = header.findIndex(h => def.nomes.includes(h));
    idx[campo] = i;
    if (i < 0 && def.obrigatoria) faltando.push(def.nomes[0]);
  }
  if (faltando.length) {
    throw new Error(`"${arquivo}" está sem as colunas: ${faltando.join(', ')}. Confira se é o relatório "Classificados" completo.`);
  }

  const get = (r: Row, campo: keyof CandidatoSf) => (idx[campo] >= 0 ? r[idx[campo]] : null);
  const candidatos: CandidatoSf[] = [];
  const ignoradas: LeituraClassificados['ignoradas'] = [];
  const vistos = new Set<string>();
  let repetidas = 0;

  rows.slice(headerIdx + 1).forEach((r, i) => {
    const linha = headerIdx + 2 + i;
    if (!r || !r.some(c => texto(c) !== '')) return;
    const bruto = texto(get(r, 'oportunidade'));
    const oportunidade = normalizarOportunidade(bruto);
    if (!oportunidade) {
      // Linhas de total/contagem do Salesforce não têm número de oportunidade.
      if (bruto) ignoradas.push({ linha, motivo: `oportunidade "${bruto}" não é um número` });
      return;
    }
    if (vistos.has(oportunidade)) {
      repetidas++;
      return;
    }
    const valor = valorDaCelula(get(r, 'valorPago'));
    if (valor === null) {
      throw new Error(`"${arquivo}", linha ${linha}: o Valor Pago "${texto(get(r, 'valorPago'))}" não é um número.`);
    }
    vistos.add(oportunidade);
    candidatos.push({
      oportunidade,
      nome: texto(get(r, 'nome')),
      celular: texto(get(r, 'celular')),
      modeloEnsino: texto(get(r, 'modeloEnsino')).toUpperCase(),
      curso: texto(get(r, 'curso')),
      turno: texto(get(r, 'turno')).toUpperCase(),
      periodo: texto(get(r, 'periodo')),
      fase: texto(get(r, 'fase')),
      formaIngresso: texto(get(r, 'formaIngresso')),
      agente: texto(get(r, 'agente')),
      canal: texto(get(r, 'canal')),
      valorPago: valor,
      dataBaixa: dataDaCelula(get(r, 'dataBaixa')),
      vencimentoP1: dataDaCelula(get(r, 'vencimentoP1')),
      docEntregue: simNao(get(r, 'docEntregue')),
      inscricao: dataDaCelula(get(r, 'inscricao')),
    });
  });
  return { candidatos, ignoradas, repetidas };
}

// ---------------------------------------------------------------------------
// Separação

const fase = (c: CandidatoSf) => chave(c.fase);
export const isDesistente = (c: CandidatoSf) => fase(c) === 'desistente';
export const pagou = (c: CandidatoSf) => c.valorPago > 0 || c.dataBaixa !== '';
/** Classificado ou Inscrito que ainda não pagou. */
export const isLead = (c: CandidatoSf) => (fase(c) === 'classificado' || fase(c) === 'inscrito') && !pagou(c);

/** Modalidade (`group` de businessUnits.ts) do Modelo de Ensino ("TOTAL EAD" → EAD). */
export const grupoDoModelo = (modelo: string) => grupoDaModalidade(modelo.replace(/^total\s+/i, ''));

/** Nome de agente para comparar (sem acento, minúsculo, espaços simples). */
export const chaveAgente = (nome: string) => chave(nome);

export interface RegrasDoDia {
  /** aaaa-mm-dd do dia da base. */
  hoje: string;
  /** Bases ligadas, na ordem da configuração. */
  bases: BaseDef[];
}

const naLista = (lista: string[], valor: string) => !lista.length || lista.some(x => chave(x) === chave(valor));

/** O candidato atende às regras da base? */
export function entraNaBase(c: CandidatoSf, b: BaseDef, hoje: string): boolean {
  if (!b.fases.includes(fase(c))) return false;
  if (b.pagamento !== 'qualquer' && pagou(c) !== (b.pagamento === 'pago')) return false;
  if (b.documentacao !== 'qualquer' && c.docEntregue !== (b.documentacao === 'entregue')) return false;
  if (b.modelos.length) {
    const grupo = grupoDoModelo(c.modeloEnsino);
    if (!grupo || !b.modelos.includes(grupo)) return false;
  }
  if (b.vencimento) {
    if (!c.vencimentoP1) return false;
    const dias = daysBetween(hoje, c.vencimentoP1);
    if (dias < b.vencimento.de || dias > b.vencimento.ate) return false;
  }
  if (b.inscrito_ha_ate !== null) {
    if (!c.inscricao) return false;
    const dias = daysBetween(c.inscricao, hoje);
    if (dias < 0 || dias > b.inscrito_ha_ate) return false;
  }
  if (b.por_agente && !(c.agente && b.agentes.some(a => chaveAgente(a) === chaveAgente(c.agente)))) return false;
  return naLista(b.turnos, c.turno) && naLista(b.cursos, c.curso) && naLista(b.formas_ingresso, c.formaIngresso) && naLista(b.canais, c.canal);
}

/**
 * Bases em que o candidato entra (pode ser mais de uma). Desistente não entra em nenhuma;
 * quem entra numa base exclusiva fica só nela (na primeira, se forem várias).
 */
export function basesDoCandidato(c: CandidatoSf, regras: RegrasDoDia): string[] {
  if (isDesistente(c)) return [];
  const entram = regras.bases.filter(b => entraNaBase(c, b, regras.hoje));
  const exclusiva = entram.find(b => b.exclusiva);
  return (exclusiva ? [exclusiva] : entram).map(b => b.id);
}

export interface Separacao {
  /** Base → oportunidades, na ordem do relatório. */
  porBase: Record<string, CandidatoSf[]>;
  /** Candidatos do período escolhido. */
  doPeriodo: number;
  /** Do período, sem base nenhuma. */
  semBase: number;
  /** Tirados porque já foram marcados como desistentes no hub. */
  desistentesHub: number;
}

export function separarBases(
  candidatos: CandidatoSf[],
  periodo: string,
  regras: RegrasDoDia,
  desistentesNoHub: Set<string> = new Set(),
): Separacao {
  const porBase: Record<string, CandidatoSf[]> = Object.fromEntries(regras.bases.map(b => [b.id, []]));
  let doPeriodo = 0;
  let semBase = 0;
  let desistentesHub = 0;
  for (const c of candidatos) {
    if (c.periodo !== periodo) continue;
    doPeriodo++;
    if (desistentesNoHub.has(c.oportunidade)) {
      desistentesHub++;
      continue;
    }
    const bases = basesDoCandidato(c, regras);
    if (!bases.length) semBase++;
    for (const b of bases) porBase[b].push(c);
  }
  return { porBase, doPeriodo, semBase, desistentesHub };
}

/** Períodos do relatório com a quantidade de linhas, do mais novo para o mais antigo. */
export function periodosDoRelatorio(candidatos: CandidatoSf[]): { periodo: string; total: number }[] {
  const m = new Map<string, number>();
  for (const c of candidatos) if (c.periodo) m.set(c.periodo, (m.get(c.periodo) ?? 0) + 1);
  return [...m.entries()].map(([periodo, total]) => ({ periodo, total })).sort((a, b) => comparePeriodCodes(b.periodo, a.periodo));
}

/** Agentes do relatório com a quantidade de candidatos em aberto (Classificado/Inscrito), mais frequentes primeiro. */
export function agentesDoRelatorio(candidatos: CandidatoSf[], periodo: string): { agente: string; total: number }[] {
  const m = new Map<string, { agente: string; total: number }>();
  for (const c of candidatos) {
    if (c.periodo !== periodo || !c.agente || !isLead(c)) continue;
    const k = chaveAgente(c.agente);
    const atual = m.get(k) ?? { agente: c.agente, total: 0 };
    atual.total++;
    m.set(k, atual);
  }
  return [...m.values()].sort((a, b) => b.total - a.total || a.agente.localeCompare(b.agente));
}

/** Valores que apareceram no relatório, para sugerir na configuração das bases. */
export interface ValoresVistos { fases: string[]; turnos: string[]; cursos: string[]; formas_ingresso: string[]; canais: string[]; agentes: string[] }
export const SEM_VALORES: ValoresVistos = { fases: [], turnos: [], cursos: [], formas_ingresso: [], canais: [], agentes: [] };

/** Valores distintos do período, em ordem alfabética (as grafias iguais sem acento/maiúscula contam uma vez). */
export function valoresDoRelatorio(candidatos: CandidatoSf[], periodo: string): ValoresVistos {
  const doPeriodo = candidatos.filter(c => c.periodo === periodo);
  const distintos = (campo: (c: CandidatoSf) => string) => {
    const m = new Map<string, string>();
    for (const c of doPeriodo) {
      const v = campo(c);
      if (v && !m.has(chave(v))) m.set(chave(v), v);
    }
    return [...m.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  };
  return {
    fases: distintos(c => c.fase), turnos: distintos(c => c.turno), cursos: distintos(c => c.curso),
    formas_ingresso: distintos(c => c.formaIngresso), canais: distintos(c => c.canal), agentes: distintos(c => c.agente),
  };
}

// ---------------------------------------------------------------------------
// Dados do dia gravados em base_dia.dados

export interface DadosDoDia {
  fase: string;
  periodo: string;
  vencimento_p1: string;
  doc_entregue: boolean;
  agente: string;
  canal: string;
  forma_ingresso: string;
  valor_pago: number;
  inscricao: string;
}

export const dadosDoDia = (c: CandidatoSf): DadosDoDia => ({
  fase: c.fase,
  periodo: c.periodo,
  vencimento_p1: c.vencimentoP1,
  doc_entregue: c.docEntregue,
  agente: c.agente,
  canal: c.canal,
  forma_ingresso: c.formaIngresso,
  valor_pago: c.valorPago,
  inscricao: c.inscricao,
});

// ---------------------------------------------------------------------------
// Venda pré-preenchida (ação rápida)

/** Modelo de Ensino do Salesforce → modalidade da venda. */
export function modalidadeDaVenda(modelo: string): ModalityType | '' {
  const m = chave(modelo).replace(/^total\s+/, '');
  if (m === 'presencial') return 'Presencial';
  if (m === 'semipresencial' || m === 'semi presencial') return 'Semipresencial';
  if (m === 'ao vivo') return 'Ao Vivo';
  if (m === 'ead') return 'EAD';
  if (m === 'flex') return 'FLEX';
  return '';
}

export function turnoDaVenda(turno: string): ShiftType | '' {
  const t = chave(turno);
  if (t === 'manha') return 'Manhã';
  if (t === 'noite') return 'Noite';
  if (t === 'virtual') return 'Virtual';
  return '';
}

/** Forma de Ingresso do Salesforce → FDI da venda. */
export function fdiDaVenda(formaIngresso: string): ProductChannelFDI | '' {
  const f = chave(formaIngresso);
  if (!f) return '';
  if (f.includes('enem')) return 'ENEM';
  if (f.includes('simplificad')) return 'Simplificada';
  if (f.includes('transf')) return 'Transferência Externa';
  if (f.includes('msv')) return 'MSV';
  if (f.includes('reab')) return 'Reabertura';
  if (f.startsWith('vestibular')) return 'Vestibular';
  return '';
}
