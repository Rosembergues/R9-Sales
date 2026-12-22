/**
 * Leitura e gravação da Base de contatos (menu Base). Tabelas em supabase/base-contatos.sql.
 */
import { supabase } from './supabase';
import { allRows, allRowsParalelo, cachedLoader, emParalelo } from './supabasePages';
import { errorText, isMissingDbObject } from './errors';
import { readAppSettings, saveAppSetting } from './appSettings';
import { SEM_VALORES, type DadosDoDia, type ValoresVistos } from './baseContatos';
import { lerConfigGravada, type ConfigBases } from './baseDefinicoes';

const TABELAS = ['base_candidatos', 'base_importacoes', 'base_dia', 'base_contatos', 'base_documentos', 'base_desistencias', 'publicar_base_do_dia'];
export const BASE_SQL_FALTANDO =
  'As tabelas da Base ainda não existem no banco. Rode supabase/base-contatos.sql no Supabase.';

/** Erro com o aviso de rodar o SQL quando a tabela ainda não existe. */
export const erroDaBase = (err: unknown, padrao: string) =>
  new Error(isMissingDbObject(err, TABELAS) ? BASE_SQL_FALTANDO : errorText(err, padrao));

const falhar = (err: unknown, padrao: string): never => { throw erroDaBase(err, padrao); };

// ---------------------------------------------------------------------------
// Linhas do banco

export interface CandidatoRow {
  oportunidade: string;
  nome: string;
  celular: string;
  modelo_ensino: string;
  curso: string;
  turno: string;
  atualizado_em: string;
}

export interface ImportacaoRow {
  id: string;
  data_base: string;
  arquivo: string;
  periodo: string;
  total_linhas: number;
  contagens: Record<string, number>;
  criado_por: string;
  criado_em: string;
}

export interface BaseDiaRow {
  id: string;
  data_base: string;
  /** Id da base (baseDefinicoes.ts). */
  base: string;
  oportunidade: string;
  consultor_id: string | null;
  consultor_nome: string;
  dados: Partial<DadosDoDia>;
  candidato: CandidatoRow | null;
}

export interface ContatoRow {
  id: string;
  data_base: string;
  oportunidade: string;
  base: string;
  consultor_id: string;
  consultor_nome: string;
  mensagem: boolean;
  ligacao: string;
  parecer: string;
  observacao: string;
  acao: '' | 'venda' | 'promessa' | 'desistente';
  acao_ref: string;
  criado_em: string;
  atualizado_em: string;
}

export interface DocumentosRow {
  oportunidade: string;
  pendentes: string[];
  em_analise: boolean;
  observacao: string;
  atualizado_por: string;
  atualizado_por_nome: string;
  atualizado_em: string;
}

export type DesistenciaStatus = 'pendente' | 'lancada' | 'confirmada';

export interface DesistenciaRow {
  id: string;
  oportunidade: string;
  nome: string;
  motivo: string;
  observacao: string;
  status: DesistenciaStatus;
  marcado_por: string;
  marcado_por_nome: string;
  marcado_em: string;
  lancado_por: string | null;
  lancado_por_nome: string;
  lancado_em: string | null;
  confirmado_em: string | null;
}

/** O que a tela grava de um contato. */
export type ContatoInput = Pick<ContatoRow, 'data_base' | 'oportunidade' | 'base' | 'consultor_id' | 'mensagem' | 'ligacao' | 'parecer' | 'observacao' | 'acao' | 'acao_ref'>;

// ---------------------------------------------------------------------------
// Configuração (app_settings)
//   base_definicoes: as bases e as listas (Configurações → Bases de Contato)
//   base_contatos:   o que foi escolhido no último upload

const CONFIG_KEY = 'base_contatos';
const DEFINICOES_KEY = 'base_definicoes';

export interface BaseConfig {
  /** Agentes da FDV de antes de existir base_definicoes. Só leitura: hoje ficam na própria base. */
  agentes_fdv: string[];
  /** Base → consultores marcados no último upload (para vir marcado no próximo). */
  consultores_por_base: Record<string, string[]>;
  /** Valores do último relatório, sugeridos na configuração das bases. */
  valores_vistos: ValoresVistos;
}

const textos = (v: unknown): string[] => (Array.isArray(v) ? v.filter((a): a is string => typeof a === 'string') : []);

function lerUltimoUpload(bruto: unknown): BaseConfig {
  const valor = (bruto ?? {}) as Partial<BaseConfig>;
  const vistos = (valor.valores_vistos ?? {}) as Partial<ValoresVistos>;
  return {
    agentes_fdv: textos(valor.agentes_fdv),
    consultores_por_base: valor.consultores_por_base && typeof valor.consultores_por_base === 'object' ? valor.consultores_por_base : {},
    valores_vistos: Object.fromEntries(Object.keys(SEM_VALORES).map(k => [k, textos(vistos[k as keyof ValoresVistos])])) as unknown as ValoresVistos,
  };
}

/** As duas configurações, direto do banco. */
export async function lerConfiguracoes(): Promise<{ definicoes: ConfigBases; upload: BaseConfig }> {
  const valores = await readAppSettings([CONFIG_KEY, DEFINICOES_KEY]);
  const upload = lerUltimoUpload(valores.get(CONFIG_KEY));
  return { definicoes: lerConfigGravada(valores.get(DEFINICOES_KEY), upload.agentes_fdv), upload };
}

/** Definições das bases para as telas (guardadas por alguns minutos). */
export const configBasesLoader = cachedLoader(async () => (await lerConfiguracoes()).definicoes);

export const salvarConfigBase = (config: BaseConfig) =>
  saveAppSetting(CONFIG_KEY, config, 'Não foi possível salvar a configuração da Base.');

export async function salvarDefinicoes(config: ConfigBases): Promise<void> {
  await saveAppSetting(DEFINICOES_KEY, config, 'Não foi possível salvar as bases.');
  configBasesLoader.invalidate();
}

/**
 * Agentes escolhidos na tela de upload. Relê a configuração antes de gravar, para não
 * desfazer o que outra pessoa mudou em Configurações enquanto a tela estava aberta.
 */
export async function salvarAgentes(porBase: Record<string, string[]>): Promise<void> {
  const { definicoes } = await lerConfiguracoes();
  const mudou = definicoes.bases.some(b => porBase[b.id] && JSON.stringify(porBase[b.id]) !== JSON.stringify(b.agentes));
  if (mudou) await salvarDefinicoes({ ...definicoes, bases: definicoes.bases.map(b => (porBase[b.id] ? { ...b, agentes: porBase[b.id] } : b)) });
}

// ---------------------------------------------------------------------------
// Upload

/** Último dia com base antes de `data` (aaaa-mm-dd), ou null. */
export async function ultimoDiaAntes(data: string): Promise<string | null> {
  const { data: rows, error } = await supabase
    .from('base_importacoes').select('data_base').lt('data_base', data).order('data_base', { ascending: false }).limit(1);
  if (error) falhar(error, 'Erro ao ler os uploads anteriores.');
  return (rows?.[0]?.data_base as string | undefined) ?? null;
}

/** Quem falou (mensagem ou ligação) com cada candidato naquele dia. */
export async function quemFalouNoDia(data: string): Promise<Map<string, Set<string>>> {
  const rows = await allRows<Pick<ContatoRow, 'oportunidade' | 'consultor_id' | 'mensagem' | 'ligacao' | 'id'>>((from, to) =>
    supabase.from('base_contatos').select('id, oportunidade, consultor_id, mensagem, ligacao').eq('data_base', data).order('id').range(from, to),
  ).catch(err => falhar(err, 'Erro ao ler os contatos do último dia.'));
  const out = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!r.mensagem && !r.ligacao) continue;
    const s = out.get(r.oportunidade) ?? new Set<string>();
    s.add(r.consultor_id);
    out.set(r.oportunidade, s);
  }
  return out;
}

/** Desistências marcadas no hub que ainda valem (pendentes ou lançadas). */
export async function desistenciasAbertas(): Promise<Set<string>> {
  const rows = await allRows<Pick<DesistenciaRow, 'id' | 'oportunidade'>>((from, to) =>
    supabase.from('base_desistencias').select('id, oportunidade').in('status', ['pendente', 'lancada']).order('id').range(from, to),
  ).catch(err => falhar(err, 'Erro ao ler as desistências.'));
  return new Set(rows.map(r => r.oportunidade));
}

export interface PublicarInput {
  data: string;
  arquivo: string;
  periodo: string;
  totalLinhas: number;
  contagens: Record<string, number>;
  candidatos: Omit<CandidatoRow, 'atualizado_em'>[];
  linhas: { base: string; oportunidade: string; consultor_id: string; dados: DadosDoDia }[];
  desistentesSf: string[];
}

export async function publicarBaseDoDia(p: PublicarInput): Promise<string> {
  const { data, error } = await supabase.rpc('publicar_base_do_dia', {
    p_data: p.data,
    p_arquivo: p.arquivo,
    p_periodo: p.periodo,
    p_total_linhas: p.totalLinhas,
    p_contagens: p.contagens,
    p_candidatos: p.candidatos,
    p_linhas: p.linhas,
    p_desistentes_sf: p.desistentesSf,
  });
  if (error) {
    if (errorText(error, '').includes('base_dia_base_check')) {
      throw new Error('O banco ainda não aceita bases novas. Rode supabase/base-configuracoes.sql no Supabase e publique de novo.');
    }
    falhar(error, 'Não foi possível publicar a base do dia.');
  }
  return data as string;
}

// ---------------------------------------------------------------------------
// Base do dia

/** Upload mais recente até `ate` (aaaa-mm-dd). */
export async function ultimaImportacao(ate: string): Promise<ImportacaoRow | null> {
  const { data, error } = await supabase
    .from('base_importacoes').select('*').lte('data_base', ate)
    .order('data_base', { ascending: false }).order('criado_em', { ascending: false }).limit(1);
  if (error) falhar(error, 'Erro ao ler o último upload.');
  return ((data ?? [])[0] as ImportacaoRow | undefined) ?? null;
}

/** Últimos uploads (um por dia), do mais novo para o mais antigo. */
export async function ultimasImportacoes(limite: number): Promise<ImportacaoRow[]> {
  const { data, error } = await supabase
    .from('base_importacoes').select('*').order('data_base', { ascending: false }).order('criado_em', { ascending: false }).limit(limite);
  if (error) falhar(error, 'Erro ao ler os uploads.');
  return (data ?? []) as ImportacaoRow[];
}

/** Linhas da base do dia, pela soma das contagens do upload. */
export const linhasEsperadas = (imp: Pick<ImportacaoRow, 'contagens'> | null | undefined) =>
  Object.values(imp?.contagens ?? {}).reduce<number>((s, n) => s + (Number(n) || 0), 0);

/** @param esperadas quantas linhas a base do dia tem (soma das contagens da importação). */
export async function carregarDia(data: string, esperadas = 0) {
  const [linhas, contatos, documentos, desistencias] = await Promise.all([
    // O cadastro vem junto (chave estrangeira): um objeto por linha, não uma lista.
    // As páginas saem juntas: uma a uma, a base de ~2500 linhas levava uns 6 segundos.
    allRowsParalelo<BaseDiaRow>((from, to) =>
      supabase.from('base_dia').select('id, data_base, base, oportunidade, consultor_id, consultor_nome, dados, candidato:base_candidatos(*)')
        .eq('data_base', data).order('id').range(from, to) as unknown as PromiseLike<{ data: BaseDiaRow[] | null; error: unknown }>,
      esperadas),
    allRows<ContatoRow>((from, to) =>
      supabase.from('base_contatos').select('*').eq('data_base', data).order('id').range(from, to)),
    allRows<DocumentosRow>((from, to) =>
      supabase.from('base_documentos').select('*').order('oportunidade').range(from, to)),
    allRows<DesistenciaRow>((from, to) =>
      supabase.from('base_desistencias').select('*').order('id').range(from, to)),
  ]).catch(err => falhar(err, 'Erro ao carregar a base do dia.'));
  return { linhas, contatos, documentos, desistencias };
}

/** Todos os contatos de um candidato, do mais novo para o mais antigo. */
export async function historicoDoCandidato(oportunidade: string): Promise<ContatoRow[]> {
  const { data, error } = await supabase
    .from('base_contatos').select('*').eq('oportunidade', oportunidade)
    .order('data_base', { ascending: false }).order('atualizado_em', { ascending: false });
  if (error) falhar(error, 'Erro ao carregar o histórico.');
  return (data ?? []) as ContatoRow[];
}

/** Quantos contatos cada candidato teve ANTES de `data` (para o selo do histórico). */
export async function contatosAnteriores(data: string, oportunidades: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const lote = 300; // oportunidades por consulta (o filtro vai no endereço, que tem limite de tamanho)
  const tarefas: (() => Promise<Pick<ContatoRow, 'id' | 'oportunidade'>[]>)[] = [];
  for (let i = 0; i < oportunidades.length; i += lote) {
    const parte = oportunidades.slice(i, i + lote);
    tarefas.push(() => allRows<Pick<ContatoRow, 'id' | 'oportunidade'>>((from, to) =>
      supabase.from('base_contatos').select('id, oportunidade').lt('data_base', data).in('oportunidade', parte).order('id').range(from, to),
    ));
  }
  const partes = await emParalelo(tarefas).catch(err => falhar(err, 'Erro ao contar o histórico.'));
  for (const rows of partes) for (const r of rows) out.set(r.oportunidade, (out.get(r.oportunidade) ?? 0) + 1);
  return out;
}

/** Apaga um contato do próprio consultor (quando ele desmarca tudo o que tinha marcado). */
export async function apagarContato(id: string): Promise<void> {
  const { error } = await supabase.from('base_contatos').delete().eq('id', id);
  if (error) falhar(error, 'Erro ao desfazer o contato.');
}

export async function salvarContato(c: ContatoInput): Promise<ContatoRow> {
  const { data, error } = await supabase
    .from('base_contatos')
    .upsert({ ...c, observacao: c.observacao.trim() }, { onConflict: 'data_base,oportunidade,consultor_id' })
    .select('*').single();
  if (error || !data) falhar(error, 'Não foi possível salvar o contato.');
  return data as ContatoRow;
}

export async function salvarDocumentos(oportunidade: string, pendentes: string[], emAnalise: boolean, observacao: string): Promise<DocumentosRow> {
  const { data, error } = await supabase
    .from('base_documentos')
    .upsert({ oportunidade, pendentes, em_analise: emAnalise, observacao: observacao.trim() }, { onConflict: 'oportunidade' })
    .select('*').single();
  if (error || !data) falhar(error, 'Não foi possível salvar os documentos.');
  return data as DocumentosRow;
}

// ---------------------------------------------------------------------------
// Desistências

export async function marcarDesistencia(oportunidade: string, nome: string, motivo: string, observacao: string, marcadoPor: string): Promise<DesistenciaRow> {
  const { data, error } = await supabase
    .from('base_desistencias')
    .insert({ oportunidade, nome, motivo, observacao: observacao.trim(), marcado_por: marcadoPor, status: 'pendente' })
    .select('*').single();
  if (error || !data) {
    if (errorText(error, '').includes('base_desistencias_oportunidade_key')) {
      throw new Error('Esse candidato já está na lista de desistências.');
    }
    falhar(error, 'Não foi possível marcar a desistência.');
  }
  return data as DesistenciaRow;
}

export async function mudarStatusDesistencia(id: string, status: DesistenciaStatus): Promise<DesistenciaRow> {
  const { data, error } = await supabase.from('base_desistencias').update({ status }).eq('id', id).select('*').single();
  if (error || !data) falhar(error, 'Não foi possível atualizar a desistência.');
  return data as DesistenciaRow;
}

export async function desfazerDesistencia(id: string): Promise<void> {
  const { error } = await supabase.from('base_desistencias').delete().eq('id', id);
  if (error) falhar(error, 'Não foi possível desfazer a desistência.');
}

export async function listarDesistencias(): Promise<DesistenciaRow[]> {
  return allRows<DesistenciaRow>((from, to) =>
    supabase.from('base_desistencias').select('*').order('marcado_em', { ascending: false }).order('id').range(from, to),
  ).catch(err => falhar(err, 'Erro ao carregar as desistências.'));
}
