import { descricaoBu } from './businessUnits';
/**
 * Textos fixos que o admin pode trocar pelo site (gravados em app_settings).
 * Sem nada gravado, valem os padrões abaixo, que são os textos de antes.
 */

/** Título e rodapé do texto copiado no Fechamento Diário. As contagens continuam automáticas. */
export interface FechamentoTextos {
  /** Primeira linha. {data} vira a data do fechamento (dd/mm/aaaa). */
  titulo: string;
  /** Última linha; vazio = sem rodapé. */
  rodape: string;
}

export const FECHAMENTO_PADRAO: FechamentoTextos = {
  titulo: '📊 *FECHAMENTO DIÁRIO - {data}*',
  rodape: '_Gerado automaticamente pelo R9 Hub_',
};

/** Textos da imagem do Bom Dia. */
export interface BomDiaTextos {
  presencial: string;
  digital: string;
  /** Frase do banner no fim da imagem. */
  rodape: string;
}

export const BOM_DIA_PADRAO: BomDiaTextos = {
  presencial: `A BU Presencial contempla as modalidades ${descricaoBu('bu_presencial')}.`,
  digital: `A BU Digital contempla as modalidades ${descricaoBu('bu_digital')}.`,
  rodape: 'VAMOS JUNTOS FAZER ACONTECER! 💪',
};

/** Chaves em app_settings. */
export const TEXTOS_KEYS = {
  fechamento: 'fechamento_diario_textos',
  bomDia: 'bom_dia_textos',
} as const;

/**
 * Junta o que veio do banco com o padrão: só aceita texto nas chaves conhecidas.
 * Campos em `vazioPermitido` podem ficar vazios (ex.: rodapé do fechamento); os outros voltam ao padrão.
 */
export function juntarTextos<T extends object>(padrao: T, salvo: unknown, vazioPermitido: Array<keyof T> = []): T {
  const out = { ...padrao };
  if (!salvo || typeof salvo !== 'object') return out;
  const obj = salvo as Record<string, unknown>;
  (Object.keys(padrao) as Array<keyof T>).forEach(k => {
    const v = obj[k as string];
    if (typeof v !== 'string') return;
    if (v.trim() || vazioPermitido.includes(k)) (out as Record<keyof T, unknown>)[k] = v;
  });
  return out;
}

export const juntarFechamento = (salvo: unknown) => juntarTextos(FECHAMENTO_PADRAO, salvo, ['rodape']);
export const juntarBomDia = (salvo: unknown) => juntarTextos(BOM_DIA_PADRAO, salvo);

/** Troca {data} pela data do fechamento. */
export const tituloFechamento = (titulo: string, data: string) => titulo.split('{data}').join(data);
