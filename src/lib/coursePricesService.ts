import { supabase } from './supabase';
import { DEFAULT_MESSAGE_TEMPLATE, type CourseOffer, type ParsedCoursePriceSheet, type Row, parseCoursePriceSheet, parcelaLeveEntryOr } from './coursePrices';
import { errorText } from './errors';

/**
 * Consulta de Preços de Cursos — leitura/gravação no Supabase (supabase/consulta-precos-cursos.sql).
 *
 * A última tabela ativa também fica no navegador: a tela abre na hora (inclusive com sinal
 * fraco na rua) e depois confere no servidor se há tabela mais nova.
 */

export interface CoursePriceTableInfo {
  id: string;
  file_name: string | null;
  sheet_name: string | null;
  source_rows: number;
  offer_count: number;
  uploaded_by_name: string | null;
  uploaded_at: string;
}

export interface StoredCoursePriceTable extends CoursePriceTableInfo {
  offers: CourseOffer[];
}

const TABLE_CACHE_KEY = 'r9_course_price_table_v1';
const TEMPLATE_CACHE_KEY = 'r9_course_price_template_v1';
const TEMPLATE_SETTING = 'message_template';
const PARCELA_LEVE_SETTING = 'parcela_leve_entrada';
const PARCELA_LEVE_CACHE_KEY = 'r9_course_price_parcela_leve_v1';
const INFO_COLUMNS = 'id, file_name, sheet_name, source_rows, offer_count, uploaded_by_name, uploaded_at';

const readCache = <T>(key: string): T | null => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

const writeCache = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // sem espaço ou modo privado: segue sem cache
  }
};

/** Tabela guardada no navegador (pode estar desatualizada). */
export const cachedCoursePriceTable = (): StoredCoursePriceTable | null => {
  const t = readCache<StoredCoursePriceTable>(TABLE_CACHE_KEY);
  return t && t.id && Array.isArray(t.offers) ? t : null;
};

export const cachedMessageTemplate = (): string | null => readCache<string>(TEMPLATE_CACHE_KEY);

/**
 * Tabela ativa mais recente. Se a do navegador já é a mesma, não baixa as ofertas de novo.
 * Retorna nulo se nenhuma planilha foi enviada ainda.
 */
export async function loadActiveCoursePriceTable(): Promise<StoredCoursePriceTable | null> {
  const { data: info, error } = await supabase
    .from('course_price_tables')
    .select(INFO_COLUMNS)
    .eq('status', 'active')
    .order('uploaded_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!info) return null;

  const cached = cachedCoursePriceTable();
  if (cached && cached.id === info.id) return cached;

  const { data, error: offersError } = await supabase.from('course_price_tables').select('offers').eq('id', info.id).single();
  if (offersError) throw offersError;
  const table: StoredCoursePriceTable = {
    ...(info as CoursePriceTableInfo),
    offers: Array.isArray(data?.offers) ? (data.offers as CourseOffer[]) : [],
  };
  writeCache(TABLE_CACHE_KEY, table);
  return table;
}

/**
 * Erro ao abrir a planilha em texto que o vendedor entende. O caso comum é arquivo protegido:
 * senha para abrir ou rótulo de confidencialidade do Office (o Excel abre, o navegador não).
 */
export const friendlyReadError = (err: unknown, fileName: string): string => {
  const msg = errorText(err, '');
  if (/encrypt|password|EncryptionInfo|CFB|ECMA-376/i.test(msg)) {
    return `O arquivo "${fileName}" está protegido (senha ou rótulo de confidencialidade do Office) e o navegador não consegue ler. `
      + 'No Excel, troque a Confidencialidade (barra de cima, ou Arquivo → Informações) para uma que não proteja o arquivo, '
      + 'tire a senha se houver, salve e envie de novo. Se não der, copie a aba inteira para uma pasta de trabalho nova e envie essa.';
  }
  return msg ? `Não consegui ler o arquivo "${fileName}": ${msg}` : `Não consegui ler o arquivo "${fileName}".`;
};

/** Lê o .xlsx/.csv no navegador. Usa todas as linhas da primeira aba. */
export async function readCoursePriceFile(file: File): Promise<ParsedCoursePriceSheet> {
  const XLSX = await import('xlsx');
  let wb: import('xlsx').WorkBook;
  try {
    wb = XLSX.read(await file.arrayBuffer(), { type: 'array', dense: true });
  } catch (err) {
    throw new Error(friendlyReadError(err, file.name));
  }
  const sheetName = wb.SheetNames[0];
  const ws = sheetName ? wb.Sheets[sheetName] : null;
  if (!ws) throw new Error(`O arquivo "${file.name}" não tem nenhuma aba.`);
  const rows = XLSX.utils.sheet_to_json<Row>(ws, { header: 1, defval: null, raw: true, blankrows: false });
  return parseCoursePriceSheet(rows, file.name, sheetName);
}

/** Publica a tabela nova (vira a ativa) e arquiva as anteriores. */
export async function saveCoursePriceTable(
  parsed: ParsedCoursePriceSheet,
  user: { id?: string | null; name?: string | null },
): Promise<StoredCoursePriceTable> {
  const { data, error } = await supabase
    .from('course_price_tables')
    .insert({
      file_name: parsed.fileName,
      sheet_name: parsed.sheetName,
      source_rows: parsed.sourceRows,
      offer_count: parsed.offers.length,
      offers: parsed.offers,
      uploaded_by: user.id || null,
      uploaded_by_name: user.name || null,
      status: 'active',
    })
    .select(INFO_COLUMNS)
    .single();
  if (error || !data) throw error || new Error('Não foi possível gravar a tabela de preços.');

  const { error: replaceError } = await supabase
    .from('course_price_tables')
    .update({ status: 'replaced' })
    .eq('status', 'active')
    .neq('id', data.id);
  if (replaceError) console.warn('Tabela nova ativa, mas não foi possível arquivar as anteriores:', replaceError);

  const table: StoredCoursePriceTable = { ...(data as CoursePriceTableInfo), offers: parsed.offers };
  writeCache(TABLE_CACHE_KEY, table);
  return table;
}

/** Modelo do texto da equipe (ou o padrão, se ninguém salvou). */
export async function loadMessageTemplate(): Promise<string> {
  const { data, error } = await supabase.from('course_price_settings').select('value').eq('key', TEMPLATE_SETTING).maybeSingle();
  if (error) throw error;
  const template = typeof data?.value === 'string' && data.value.trim() ? data.value : DEFAULT_MESSAGE_TEMPLATE;
  writeCache(TEMPLATE_CACHE_KEY, template);
  return template;
}

export async function saveMessageTemplate(template: string, userId?: string | null): Promise<void> {
  const { error } = await supabase.from('course_price_settings').upsert({
    key: TEMPLATE_SETTING,
    value: template,
    updated_at: new Date().toISOString(),
    updated_by: userId || null,
  });
  if (error) throw error;
  writeCache(TEMPLATE_CACHE_KEY, template);
}

export const cachedParcelaLeveEntry = (): number => parcelaLeveEntryOr(readCache<number>(PARCELA_LEVE_CACHE_KEY));

/** Valor dos meses com Parcela Leve (course_price_settings); sem configuração, o padrão R$ 79. */
export async function loadParcelaLeveEntry(): Promise<number> {
  const { data, error } = await supabase.from('course_price_settings').select('value').eq('key', PARCELA_LEVE_SETTING).maybeSingle();
  if (error) throw error;
  const entry = parcelaLeveEntryOr(data?.value);
  writeCache(PARCELA_LEVE_CACHE_KEY, entry);
  return entry;
}

/** Grava o valor da Parcela Leve para o site e o bot (o bot lê em até 1 minuto). */
export async function saveParcelaLeveEntry(entry: number, userId?: string | null): Promise<void> {
  const { error } = await supabase.from('course_price_settings').upsert({
    key: PARCELA_LEVE_SETTING,
    value: entry,
    updated_at: new Date().toISOString(),
    updated_by: userId || null,
  });
  if (error) throw error;
  writeCache(PARCELA_LEVE_CACHE_KEY, entry);
}

/** Mensagem amigável quando as tabelas ainda não foram criadas no Supabase. */
export const describeCoursePriceError = (err: unknown): string => {
  const msg = errorText(err, '');
  if (/course_price_(tables|settings)/.test(msg) && /(does not exist|schema cache|not find)/i.test(msg)) {
    return 'As tabelas da Consulta de Preços ainda não existem no Supabase. Rode o arquivo supabase/consulta-precos-cursos.sql no SQL Editor.';
  }
  return msg || 'Erro inesperado ao falar com o Supabase.';
};
