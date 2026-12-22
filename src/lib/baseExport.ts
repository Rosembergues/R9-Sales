// Base do dia → área de transferência e Excel. Só leitura: usa o que já está na tela.
import { isoToBr } from './dates';
import { DOCUMENTOS, LIGACAO, PARECER, labelDe, type BaseId } from './baseContatos';
import type { BaseDiaRow, ContatoRow, DocumentosRow } from './baseContatosService';

/** O que a exportação precisa de cada candidato (o CandidatoDoDia da tela atende). */
export interface CandidatoExportavel {
  oportunidade: string;
  linhas: BaseDiaRow[];
  contatosHoje: ContatoRow[];
  documentos: DocumentosRow | null;
}

const linhaDa = (c: CandidatoExportavel, base: BaseId) => c.linhas.find(l => l.base === base) ?? c.linhas[0];

/** Telefones na ordem da lista, sem vazios nem repetidos. */
export function telefones(candidatos: CandidatoExportavel[]): string[] {
  const out = new Set<string>();
  for (const c of candidatos) {
    const tel = c.linhas[0]?.candidato?.celular?.trim();
    if (tel) out.add(tel);
  }
  return [...out];
}

/** Contato de hoje que representa a linha: o do consultor do candidato ou, sem ele, o de outra pessoa. */
function contatoDaLinha(c: CandidatoExportavel, linha: BaseDiaRow): ContatoRow | undefined {
  return c.contatosHoje.find(x => x.consultor_id === linha.consultor_id) ?? c.contatosHoje[0];
}

/** Planilha com as mesmas colunas da tela. */
export function planilhaDaBase(candidatos: CandidatoExportavel[], base: BaseId) {
  const boletos = base === 'boletos';
  const gap = base === 'gap_doc';
  const colunas: { titulo: string; largura: number; texto?: boolean; valor: (c: CandidatoExportavel, l: BaseDiaRow, k?: ContatoRow) => string }[] = [
    { titulo: 'Nome', largura: 38, valor: (_, l) => l.candidato?.nome ?? '' },
    { titulo: 'Oportunidade', largura: 16, texto: true, valor: c => c.oportunidade },
    { titulo: 'Curso', largura: 28, valor: (_, l) => l.candidato?.curso ?? '' },
    { titulo: 'Modelo', largura: 16, valor: (_, l) => l.candidato?.modelo_ensino ?? '' },
    { titulo: 'Turno', largura: 12, valor: (_, l) => l.candidato?.turno ?? '' },
    { titulo: 'Telefone', largura: 16, texto: true, valor: (_, l) => l.candidato?.celular ?? '' },
    ...(boletos ? [{ titulo: 'Vencimento P1', largura: 15, valor: (_: CandidatoExportavel, l: BaseDiaRow) => (l.dados?.vencimento_p1 ? isoToBr(l.dados.vencimento_p1) : '') }] : []),
    { titulo: 'Consultor', largura: 24, valor: (_, l) => l.consultor_nome || 'Sem consultor' },
    { titulo: 'Mensagem', largura: 11, valor: (_, __, k) => (k?.mensagem ? 'Sim' : 'Não') },
    { titulo: 'Ligação', largura: 18, valor: (_, __, k) => (k?.ligacao ? labelDe(LIGACAO, k.ligacao) : '') },
    { titulo: 'Parecer', largura: 24, valor: (_, __, k) => (k?.parecer ? labelDe(PARECER, k.parecer) : '') },
    { titulo: 'Observação', largura: 40, valor: (_, __, k) => k?.observacao ?? '' },
    { titulo: 'Contato feito por', largura: 24, valor: (_, __, k) => k?.consultor_nome ?? '' },
    ...(gap ? [{ titulo: 'Documentos', largura: 40, valor: (c: CandidatoExportavel) => (c.documentos?.em_analise ? 'Em análise' : (c.documentos?.pendentes ?? []).map(d => labelDe(DOCUMENTOS, d)).join(', ')) }] : []),
  ];
  return {
    headers: colunas.map(c => c.titulo),
    widths: colunas.map(c => c.largura),
    textColumns: colunas.flatMap((c, i) => (c.texto ? [i] : [])),
    rows: candidatos.map(c => {
      const l = linhaDa(c, base);
      const k = contatoDaLinha(c, l);
      return colunas.map(col => col.valor(c, l, k));
    }),
  };
}
