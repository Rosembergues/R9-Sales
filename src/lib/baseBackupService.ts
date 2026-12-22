/** Gravação e leitura dos backups da Base (tabela base_backups, supabase/base-configuracoes.sql). */
import { supabase } from './supabase';
import { errorText, isMissingDbObject } from './errors';
import { deBase64, montarBackup, nomeDoBackup, paraBase64 } from './baseBackup';
import type { ConfigBases } from './baseDefinicoes';
import { carregarDia, linhasEsperadas, ultimaImportacao } from './baseContatosService';

export const BACKUP_SQL_FALTANDO = 'Falta rodar supabase/base-configuracoes.sql no Supabase.';

const erroDoBackup = (err: unknown, padrao: string) =>
  new Error(isMissingDbObject(err, ['base_backups']) ? BACKUP_SQL_FALTANDO : errorText(err, padrao));

export interface BackupRow {
  data_base: string;
  arquivo: string;
  tamanho: number;
  candidatos: number;
  contatos: number;
  criado_em: string;
}
const COLUNAS = 'data_base, arquivo, tamanho, candidatos, contatos, criado_em';

export interface BackupGerado {
  data: string;
  arquivo: string;
  bytes: Uint8Array;
  candidatos: number;
  contatos: number;
}

/** O passo 30 (base-configuracoes.sql) já foi rodado? */
export async function bancoAceitaConfiguracao(): Promise<boolean> {
  const { error } = await supabase.from('base_backups').select('data_base').limit(1);
  if (!error) return true;
  if (isMissingDbObject(error, ['base_backups'])) return false;
  throw erroDoBackup(error, 'Erro ao conferir o banco.');
}

/** Backups guardados, do mais novo para o mais antigo (sem o arquivo, que é pesado). */
export async function listarBackups(): Promise<BackupRow[]> {
  const { data, error } = await supabase.from('base_backups').select(COLUNAS).order('data_base', { ascending: false }).limit(1000);
  if (error) throw erroDoBackup(error, 'Erro ao ler os backups.');
  return (data ?? []) as BackupRow[];
}

/** Monta o .zip do dia com o que está no banco agora. */
export async function gerarBackup(data: string, config: ConfigBases): Promise<BackupGerado> {
  const imp = await ultimaImportacao(data);
  if (!imp || imp.data_base !== data) throw new Error('Não há base publicada nesse dia.');
  const dia = await carregarDia(data, linhasEsperadas(imp));
  if (!dia.linhas.length) throw new Error('A base desse dia está vazia.');
  return {
    data,
    arquivo: nomeDoBackup(data),
    bytes: montarBackup(dia, config),
    candidatos: new Set(dia.linhas.map(l => l.oportunidade)).size,
    contatos: dia.contatos.length,
  };
}

/** Guarda o backup do dia (troca o anterior do mesmo dia). */
export async function guardarBackup(b: BackupGerado): Promise<BackupRow> {
  const { data, error } = await supabase.from('base_backups')
    .upsert({
      data_base: b.data, arquivo: b.arquivo, conteudo: paraBase64(b.bytes), tamanho: b.bytes.length, candidatos: b.candidatos, contatos: b.contatos,
    }, { onConflict: 'data_base' })
    .select(COLUNAS).single();
  if (error || !data) throw erroDoBackup(error, 'Não foi possível guardar o backup.');
  return data as BackupRow;
}

/** O .zip guardado de um dia. */
export async function lerBackup(data: string): Promise<{ arquivo: string; bytes: Uint8Array }> {
  const { data: row, error } = await supabase.from('base_backups').select('arquivo, conteudo').eq('data_base', data).single();
  if (error || !row) throw erroDoBackup(error, 'Não foi possível ler o backup.');
  return { arquivo: row.arquivo as string, bytes: deBase64(row.conteudo as string) };
}
