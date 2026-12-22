/**
 * Backup de um dia da Base: um .zip com uma planilha por base (todas as colunas) e outra com
 * todos os contatos do dia. Sem tela nem banco; a gravação fica em baseBackupService.ts.
 */
import { zipSync } from 'fflate';
import { COLUNAS_BASE, labelDe, nomeDaBase, type ConfigBases } from './baseDefinicoes';
import { planilhaDaBase, type CandidatoExportavel } from './baseColunas';
import type { BaseDiaRow, ContatoRow, DocumentosRow } from './baseContatosService';
import { buildXlsx } from './simpleXlsx';

export interface DiaDaBase {
  linhas: BaseDiaRow[];
  contatos: ContatoRow[];
  documentos: DocumentosRow[];
}

/** Junta as linhas do dia por candidato, com os contatos e os documentos dele. */
export function candidatosDoDia({ linhas, contatos, documentos }: DiaDaBase): CandidatoExportavel[] {
  const contatosPorOp = new Map<string, ContatoRow[]>();
  for (const k of contatos) {
    const lista = contatosPorOp.get(k.oportunidade);
    if (lista) lista.push(k);
    else contatosPorOp.set(k.oportunidade, [k]);
  }
  const docs = new Map(documentos.map(d => [d.oportunidade, d]));
  const porOp = new Map<string, CandidatoExportavel>();
  for (const l of linhas) {
    let c = porOp.get(l.oportunidade);
    if (!c) {
      c = { oportunidade: l.oportunidade, linhas: [], contatosHoje: contatosPorOp.get(l.oportunidade) ?? [], documentos: docs.get(l.oportunidade) ?? null };
      porOp.set(l.oportunidade, c);
    }
    c.linhas.push(l);
  }
  return [...porOp.values()];
}

/** Bases que têm candidato no dia: na ordem da configuração e, depois, as que já saíram dela. */
export function basesDoDia(linhas: Pick<BaseDiaRow, 'base'>[], config: ConfigBases): string[] {
  const doDia = new Set(linhas.map(l => l.base));
  const conhecidas = config.bases.map(b => b.id);
  return [...conhecidas.filter(id => doDia.has(id)), ...[...doDia].filter(id => !conhecidas.includes(id)).sort()];
}

const ACAO: Record<string, string> = { venda: 'Venda', promessa: 'Promessa de pagamento', desistente: 'Desistente' };
const nomeDeArquivo = (s: string) => s.replace(/[\\/:*?"<>|[\]]+/g, '-').trim() || 'Base';
const hora = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

export const nomeDoBackup = (data: string) => `backup-base-${data}.zip`;

export function montarBackup(dia: DiaDaBase, config: ConfigBases): Uint8Array {
  // O .xlsx já é compactado: guardar sem recompressão é mais rápido e dá quase no mesmo.
  const arquivos: Record<string, [Uint8Array, { level: 0 }]> = {};
  const candidatos = candidatosDoDia(dia);
  const todas = COLUNAS_BASE.map(c => c.id);
  for (const id of basesDoDia(dia.linhas, config)) {
    const nome = nomeDaBase(config, id);
    let caminho = `${nomeDeArquivo(nome)}.xlsx`;
    if (arquivos[caminho]) caminho = `${nomeDeArquivo(nome)} (${id}).xlsx`;
    const lista = candidatos.filter(c => c.linhas.some(l => l.base === id));
    arquivos[caminho] = [buildXlsx({ name: nomeDeArquivo(nome).slice(0, 31), ...planilhaDaBase(lista, { id, colunas: todas, acoes: [] }, config.listas) }), { level: 0 }];
  }

  const cadastro = new Map(candidatos.map(c => [c.oportunidade, c.linhas[0]?.candidato]));
  arquivos['Contatos do dia.xlsx'] = [buildXlsx({
    name: 'Contatos',
    headers: ['Nome', 'Oportunidade', 'Telefone', 'Base', 'Consultor', 'Mensagem', 'Ligação', 'Parecer', 'Observação', 'Ação', 'Última alteração'],
    widths: [38, 16, 16, 18, 24, 11, 18, 24, 40, 22, 18],
    textColumns: [1, 2],
    rows: dia.contatos.map(k => [
      cadastro.get(k.oportunidade)?.nome ?? '', k.oportunidade, cadastro.get(k.oportunidade)?.celular ?? '',
      k.base ? nomeDaBase(config, k.base) : '', k.consultor_nome, k.mensagem ? 'Sim' : 'Não',
      k.ligacao ? labelDe(config.listas.ligacao, k.ligacao) : '', k.parecer ? labelDe(config.listas.parecer, k.parecer) : '',
      k.observacao, ACAO[k.acao] ?? '', hora(k.atualizado_em),
    ]),
  }), { level: 0 }];
  return zipSync(arquivos);
}

/** Bytes → base64 (em blocos: um arquivo inteiro de uma vez estoura o limite de argumentos). */
export function paraBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export const deBase64 = (s: string): Uint8Array => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export const tamanhoLegivel = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
