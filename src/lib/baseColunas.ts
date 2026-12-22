// Colunas da Base no Excel (exportação e backup). A tela usa os mesmos ids em BaseDoDiaPage.
import { isoToBr } from './dates';
import { nomeDaColuna, labelDe, type BaseDef, type ColunaId, type Listas } from './baseDefinicoes';
import type { BaseDiaRow, ContatoRow, DocumentosRow } from './baseContatosService';

/** O que a planilha precisa de cada candidato (o CandidatoDoDia da tela atende). */
export interface CandidatoExportavel {
  oportunidade: string;
  linhas: BaseDiaRow[];
  contatosHoje: ContatoRow[];
  documentos: DocumentosRow | null;
}

type Valor = (c: CandidatoExportavel, l: BaseDiaRow, k: ContatoRow | undefined, listas: Listas) => string | number;
const data = (iso: string | undefined) => (iso ? isoToBr(iso) : '');

/** "Em análise", "RG e CPF, Carta" ou ''. */
export const resumoDocumentos = (d: DocumentosRow | null, listas: Listas) =>
  d?.em_analise ? 'Em análise' : (d?.pendentes ?? []).map(x => labelDe(listas.documentos, x)).join(', ');

export const COLUNAS_EXCEL: Record<ColunaId, { largura: number; texto?: boolean; valor: Valor }> = {
  oportunidade: { largura: 16, texto: true, valor: c => c.oportunidade },
  curso: { largura: 28, valor: (_, l) => l.candidato?.curso ?? '' },
  modelo: { largura: 16, valor: (_, l) => l.candidato?.modelo_ensino ?? '' },
  turno: { largura: 12, valor: (_, l) => l.candidato?.turno ?? '' },
  telefone: { largura: 16, texto: true, valor: (_, l) => l.candidato?.celular ?? '' },
  vencimento: { largura: 15, valor: (_, l) => data(l.dados?.vencimento_p1) },
  inscricao: { largura: 16, valor: (_, l) => data(l.dados?.inscricao) },
  fase: { largura: 20, valor: (_, l) => l.dados?.fase ?? '' },
  forma_ingresso: { largura: 28, valor: (_, l) => l.dados?.forma_ingresso ?? '' },
  agente: { largura: 28, valor: (_, l) => l.dados?.agente ?? '' },
  canal: { largura: 24, valor: (_, l) => l.dados?.canal ?? '' },
  valor_pago: { largura: 12, valor: (_, l) => l.dados?.valor_pago || '' },
  documentos: { largura: 40, valor: (c, _, __, listas) => resumoDocumentos(c.documentos, listas) },
  consultor: { largura: 24, valor: (_, l) => l.consultor_nome || 'Sem consultor' },
  mensagem: { largura: 11, valor: (_, __, k) => (k?.mensagem ? 'Sim' : 'Não') },
  ligacao: { largura: 18, valor: (_, __, k, listas) => (k?.ligacao ? labelDe(listas.ligacao, k.ligacao) : '') },
  parecer: { largura: 24, valor: (_, __, k, listas) => (k?.parecer ? labelDe(listas.parecer, k.parecer) : '') },
  observacao: { largura: 40, valor: (_, __, k) => k?.observacao ?? '' },
};
const CONTATO: ColunaId[] = ['mensagem', 'ligacao', 'parecer', 'observacao'];

/** Contato de hoje que representa a linha: o do consultor do candidato ou, sem ele, o de outra pessoa. */
const contatoDaLinha = (c: CandidatoExportavel, l: BaseDiaRow) =>
  c.contatosHoje.find(x => x.consultor_id === l.consultor_id) ?? c.contatosHoje[0];

/**
 * Planilha da base: Nome e as colunas configuradas, na ordem da tela. Entram também quem fez o
 * contato e, nas bases com o botão de documentos, o que falta (na tela isso fica sob o nome).
 */
export function planilhaDaBase(candidatos: CandidatoExportavel[], base: Pick<BaseDef, 'id' | 'colunas' | 'acoes'>, listas: Listas) {
  type Coluna = { titulo: string; largura: number; texto?: boolean; valor: Valor };
  const ids: ColunaId[] = base.acoes.includes('documentos') && !base.colunas.includes('documentos') ? [...base.colunas, 'documentos'] : base.colunas;
  const colunas: Coluna[] = [
    { titulo: 'Nome', largura: 38, valor: (_, l) => l.candidato?.nome ?? '' },
    ...ids.map(id => ({ titulo: nomeDaColuna(id), ...COLUNAS_EXCEL[id] })),
  ];
  if (ids.some(id => CONTATO.includes(id))) colunas.push({ titulo: 'Contato feito por', largura: 24, valor: (_, __, k) => k?.consultor_nome ?? '' });
  return {
    headers: colunas.map(c => c.titulo),
    widths: colunas.map(c => c.largura),
    textColumns: colunas.flatMap((c, i) => (c.texto ? [i] : [])),
    rows: candidatos.map(c => {
      const l = c.linhas.find(x => x.base === base.id) ?? c.linhas[0];
      const k = contatoDaLinha(c, l);
      return colunas.map(col => col.valor(c, l, k, listas));
    }),
  };
}

/** Telefones na ordem da lista, sem vazios nem repetidos. */
export function telefones(candidatos: CandidatoExportavel[]): string[] {
  const out = new Set<string>();
  for (const c of candidatos) {
    const tel = c.linhas[0]?.candidato?.celular?.trim();
    if (tel) out.add(tel);
  }
  return [...out];
}
