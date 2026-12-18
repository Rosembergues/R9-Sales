import { Inflate, inflateSync } from 'fflate';

/**
 * Leitura em partes (streaming) da primeira aba de um .xlsx muito grande.
 *
 * A planilha TD do Brasil todo tem ~80 MB compactada e ~740 MB de XML: grande demais para o
 * xlsx (SheetJS), que monta o XML inteiro na memória e falha calado. Aqui o .zip é lido
 * aos pedaços (Blob.slice), a aba é descompactada aos poucos e cada linha <row> é entregue
 * ao chamador, que decide se precisa dela. As células só são decodificadas quando pedidas,
 * então descartar uma linha custa pouco.
 *
 * Funciona no navegador e no Node (testes). Não lê .xls, .csv nem arquivos protegidos:
 * nesses casos lança XlsxFormatError e o chamador usa o leitor normal.
 */

export class XlsxFormatError extends Error {}

/** Uma linha da aba, com as células decodificadas sob demanda. */
export interface SheetRowView {
  /** Número da linha na planilha (1 = primeira). */
  readonly number: number;
  /** Valor de uma célula (0 = coluna A). Nulo quando vazia. */
  cell(col: number): unknown;
  /** Todas as células, da coluna A até a última preenchida. */
  values(): unknown[];
}

export interface StreamSheetOptions {
  /** Fração lida da aba (0 a 1), chamada de tempos em tempos. */
  onProgress?: (fraction: number) => void;
}

// ---------------------------------------------------------------------------
// ZIP
// ---------------------------------------------------------------------------

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  localHeaderOffset: number;
}

const u16 = (v: DataView, o: number) => v.getUint16(o, true);
const u32 = (v: DataView, o: number) => v.getUint32(o, true);
const u64 = (v: DataView, o: number) => v.getUint32(o, true) + v.getUint32(o + 4, true) * 2 ** 32;

const readBytes = async (blob: Blob, start: number, end: number) => new Uint8Array(await blob.slice(start, end).arrayBuffer());

/** Lista os arquivos do .zip pelo diretório central (no fim do arquivo). */
async function readZipEntries(blob: Blob): Promise<Map<string, ZipEntry>> {
  if (blob.size < 22) throw new XlsxFormatError('arquivo pequeno demais para ser .xlsx');
  const head = await readBytes(blob, 0, 4);
  if (!(head[0] === 0x50 && head[1] === 0x4b)) throw new XlsxFormatError('não é um arquivo .zip/.xlsx');

  const tailStart = Math.max(0, blob.size - 22 - 65535);
  const tail = await readBytes(blob, tailStart, blob.size);
  const tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i -= 1) {
    if (u32(tv, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new XlsxFormatError('fim do .zip não encontrado');

  let count = u16(tv, eocd + 10);
  let cdSize = u32(tv, eocd + 12);
  let cdOffset = u32(tv, eocd + 16);
  // ZIP64: os campos acima vêm com 0xFFFF... e os valores reais ficam no registro ZIP64.
  if (cdOffset === 0xffffffff || cdSize === 0xffffffff || count === 0xffff) {
    const loc = eocd - 20;
    if (loc < 0 || u32(tv, loc) !== 0x07064b50) throw new XlsxFormatError('ZIP64 sem localizador');
    const z64Offset = u64(tv, loc + 8);
    const z64 = await readBytes(blob, z64Offset, z64Offset + 56);
    const zv = new DataView(z64.buffer, z64.byteOffset, z64.byteLength);
    if (u32(zv, 0) !== 0x06064b50) throw new XlsxFormatError('ZIP64 inválido');
    count = u64(zv, 32);
    cdSize = u64(zv, 40);
    cdOffset = u64(zv, 48);
  }

  const cd = await readBytes(blob, cdOffset, cdOffset + cdSize);
  const cv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
  const decoder = new TextDecoder();
  const entries = new Map<string, ZipEntry>();
  let p = 0;
  for (let n = 0; n < count && p + 46 <= cd.length; n += 1) {
    if (u32(cv, p) !== 0x02014b50) throw new XlsxFormatError('diretório do .zip corrompido');
    const method = u16(cv, p + 10);
    let compressedSize = u32(cv, p + 20);
    let uncompressedSize = u32(cv, p + 24);
    const nameLen = u16(cv, p + 28);
    const extraLen = u16(cv, p + 30);
    const commentLen = u16(cv, p + 32);
    let localHeaderOffset = u32(cv, p + 42);
    const name = decoder.decode(cd.subarray(p + 46, p + 46 + nameLen));
    // Campo extra ZIP64 (id 1): traz, nesta ordem, só os tamanhos/posição que estouraram 32 bits.
    let e = p + 46 + nameLen;
    const extraEnd = e + extraLen;
    while (e + 4 <= extraEnd) {
      const id = u16(cv, e);
      const size = u16(cv, e + 2);
      if (id === 1) {
        let q = e + 4;
        if (uncompressedSize === 0xffffffff) { uncompressedSize = u64(cv, q); q += 8; }
        if (compressedSize === 0xffffffff) { compressedSize = u64(cv, q); q += 8; }
        if (localHeaderOffset === 0xffffffff) { localHeaderOffset = u64(cv, q); }
      }
      e += 4 + size;
    }
    entries.set(name.replace(/\\/g, '/').replace(/^\//, ''), { name, method, compressedSize, localHeaderOffset });
    p = extraEnd + commentLen;
  }
  return entries;
}

/** Onde começam os dados compactados de um arquivo do .zip. */
async function dataRange(blob: Blob, entry: ZipEntry): Promise<[number, number]> {
  const h = await readBytes(blob, entry.localHeaderOffset, entry.localHeaderOffset + 30);
  const hv = new DataView(h.buffer, h.byteOffset, h.byteLength);
  if (u32(hv, 0) !== 0x04034b50) throw new XlsxFormatError('cabeçalho local do .zip inválido');
  const start = entry.localHeaderOffset + 30 + u16(hv, 26) + u16(hv, 28);
  return [start, start + entry.compressedSize];
}

/** Arquivo pequeno do .zip inteiro, como texto. */
async function readEntryText(blob: Blob, entry: ZipEntry): Promise<string> {
  const [start, end] = await dataRange(blob, entry);
  const raw = await readBytes(blob, start, end);
  if (entry.method === 0) return new TextDecoder().decode(raw);
  if (entry.method !== 8) throw new XlsxFormatError(`compactação ${entry.method} não suportada`);
  return new TextDecoder().decode(inflateSync(raw));
}

/** Arquivo grande do .zip, entregue em pedaços de texto. */
async function streamEntryText(
  blob: Blob,
  entry: ZipEntry,
  onText: (text: string) => void,
  onProgress?: (fraction: number) => void,
): Promise<void> {
  const [start, end] = await dataRange(blob, entry);
  const decoder = new TextDecoder();
  const CHUNK = 4 * 1024 * 1024;
  if (entry.method !== 0 && entry.method !== 8) throw new XlsxFormatError(`compactação ${entry.method} não suportada`);
  let error: unknown = null;
  const inflater = entry.method === 8
    ? new Inflate((data: Uint8Array) => {
      try {
        onText(decoder.decode(data, { stream: true }));
      } catch (err) {
        error = err;
      }
    })
    : null;
  for (let pos = start; pos < end; pos += CHUNK) {
    const stop = Math.min(end, pos + CHUNK);
    const bytes = await readBytes(blob, pos, stop);
    if (inflater) inflater.push(bytes, stop >= end);
    else onText(decoder.decode(bytes, { stream: true }));
    if (error) throw error;
    onProgress?.((stop - start) / Math.max(1, end - start));
  }
  const rest = decoder.decode();
  if (rest) onText(rest);
}

// ---------------------------------------------------------------------------
// XML
// ---------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export const decodeXml = (s: string): string =>
  s.indexOf('&') < 0 && s.indexOf('_x') < 0
    ? s
    : s
      .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
        if (code[0] === '#') {
          const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
          return Number.isFinite(n) ? String.fromCodePoint(n) : m;
        }
        return ENTITIES[code.toLowerCase()] ?? m;
      })
      // Escape do Excel para caracteres de controle (ex.: _x000D_ = quebra de linha).
      .replace(/_x([0-9a-f]{4})_/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));

const attr = (tag: string, name: string): string | null => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`)) ?? tag.match(new RegExp(`\\s${name}\\s*=\\s*'([^']*)'`));
  return m ? decodeXml(m[1]) : null;
};

/** Texto de um <si> ou <is>: junta os <t>, sem as leituras fonéticas (<rPh>). */
const richText = (xml: string): string => {
  const noPhonetic = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  const re = /<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(noPhonetic))) out += m[1] ?? '';
  return decodeXml(out);
};

export const parseSharedStrings = (xml: string): string[] => {
  const out: string[] = [];
  const re = /<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) out.push(richText(m[1] ?? ''));
  return out;
};

/** "AB" → 27 (0 = A). */
export const columnIndex = (letters: string): number => {
  let n = 0;
  for (let i = 0; i < letters.length; i += 1) n = n * 26 + (letters.charCodeAt(i) - 64);
  return n - 1;
};

const cellValue = (open: string, inner: string, shared: string[]): unknown => {
  const t = attr(open, 't');
  if (t === 'inlineStr') {
    const is = inner.match(/<is\b[^>]*>([\s\S]*?)<\/is>/);
    return is ? richText(is[1]) : null;
  }
  const v = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
  if (!v) return null;
  const raw = v[1];
  if (t === 's') return shared[Number(raw)] ?? null;
  if (t === 'b') return raw === '1';
  if (t === 'str' || t === 'e') return decodeXml(raw);
  const n = Number(raw);
  return Number.isFinite(n) ? n : decodeXml(raw);
};

/** Células de uma linha: [coluna, tag de abertura, conteúdo]. */
const CELL_RE = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;

const parseRowCells = (rowXml: string, shared: string[]): unknown[] => {
  const out: unknown[] = [];
  let next = 0;
  CELL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CELL_RE.exec(rowXml))) {
    const open = m[1];
    const ref = attr(open, 'r');
    const col = ref ? columnIndex(ref.replace(/[^A-Z]/gi, '').toUpperCase()) : next;
    next = col + 1;
    const value = m[2] === undefined ? null : cellValue(open, m[2], shared);
    while (out.length < col) out.push(null);
    out[col] = value;
  }
  return out;
};

const columnLetters = (col: number): string => {
  let s = '';
  let n = col + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

/** Uma célula pelo endereço (ex.: F12), sem decodificar a linha toda. Undefined = a linha não usa endereços. */
const findCell = (rowXml: string, col: number, rowNumber: number, shared: string[]): unknown => {
  const ref = `${columnLetters(col)}${rowNumber}`;
  const i = rowXml.indexOf(`r="${ref}"`);
  if (i < 0) {
    if (rowXml.indexOf(' r="') < 0 && rowXml.indexOf('<c') >= 0) return undefined;
    return null;
  }
  const start = rowXml.lastIndexOf('<c', i);
  if (start < 0) return null;
  CELL_RE.lastIndex = start;
  const m = CELL_RE.exec(rowXml);
  if (!m || m.index !== start) return null;
  return m[2] === undefined ? null : cellValue(m[1], m[2], shared);
};

// ---------------------------------------------------------------------------
// Aba
// ---------------------------------------------------------------------------

/** Caminho da primeira aba e o nome dela (workbook.xml + relações). */
async function firstSheet(blob: Blob, entries: Map<string, ZipEntry>): Promise<{ path: string; name: string }> {
  const wbEntry = entries.get('xl/workbook.xml');
  if (!wbEntry) throw new XlsxFormatError('xl/workbook.xml não encontrado');
  const wb = await readEntryText(blob, wbEntry);
  const sheetTag = wb.match(/<sheet\b[^>]*>/);
  if (!sheetTag) throw new XlsxFormatError('o arquivo não tem abas');
  const name = attr(sheetTag[0], 'name') ?? 'Planilha1';
  const rid = attr(sheetTag[0], 'r:id');
  const relsEntry = entries.get('xl/_rels/workbook.xml.rels');
  if (rid && relsEntry) {
    const rels = await readEntryText(blob, relsEntry);
    for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
      if (attr(m[0], 'Id') !== rid) continue;
      const target = attr(m[0], 'Target') ?? '';
      const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`.replace(/\/\.\//g, '/');
      if (entries.has(path)) return { path, name };
    }
  }
  const fallback = Array.from(entries.keys()).filter(k => /^xl\/worksheets\/[^/]+\.xml$/.test(k)).sort()[0];
  if (!fallback) throw new XlsxFormatError('aba não encontrada no arquivo');
  return { path: fallback, name };
}

/**
 * Lê a primeira aba linha a linha. `onRow` recebe cada linha não vazia, na ordem.
 * Devolve o nome da aba.
 */
export async function streamFirstSheet(
  blob: Blob,
  onRow: (row: SheetRowView) => void,
  options: StreamSheetOptions = {},
): Promise<{ sheetName: string }> {
  const entries = await readZipEntries(blob);
  const sheet = await firstSheet(blob, entries);
  const ssEntry = entries.get('xl/sharedStrings.xml');
  const shared = ssEntry ? parseSharedStrings(await readEntryText(blob, ssEntry)) : [];
  const sheetEntry = entries.get(sheet.path);
  if (!sheetEntry) throw new XlsxFormatError('aba não encontrada no arquivo');

  let buffer = '';
  let pos = 0;
  let lastNumber = 0;

  const emit = (rowXml: string, openTag: string) => {
    const r = Number(attr(openTag, 'r'));
    const number = Number.isFinite(r) && r > 0 ? r : lastNumber + 1;
    lastNumber = number;
    if (rowXml.indexOf('<c') < 0) return;
    let all: unknown[] | null = null;
    const values = () => (all ??= parseRowCells(rowXml, shared));
    onRow({
      number,
      values,
      cell: col => {
        if (all) return all[col] ?? null;
        const v = findCell(rowXml, col, number, shared);
        return v === undefined ? (values()[col] ?? null) : v;
      },
    });
  };

  const drain = () => {
    for (;;) {
      const open = buffer.indexOf('<row', pos);
      if (open < 0) { buffer = buffer.slice(Math.max(pos, buffer.length - 8)); pos = 0; return; }
      const close = buffer.indexOf('>', open);
      if (close < 0) break;
      const openTag = buffer.slice(open, close + 1);
      if (openTag.endsWith('/>')) {
        emit('', openTag);
        pos = close + 1;
        continue;
      }
      const end = buffer.indexOf('</row>', close);
      if (end < 0) break;
      emit(buffer.slice(close + 1, end), openTag);
      pos = end + 6;
    }
    buffer = buffer.slice(pos);
    pos = 0;
  };

  await streamEntryText(blob, sheetEntry, text => {
    buffer += text;
    drain();
  }, options.onProgress);
  drain();
  return { sheetName: sheet.name };
}
