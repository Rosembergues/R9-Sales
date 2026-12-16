/**
 * Promessas de Pagamento (Vendas → Promessas de Pagamento).
 *
 * Candidatos que ficaram de pagar e ainda não pagaram. Quando pagam, a promessa
 * é convertida em venda pelo formulário de Nova venda, que abre já preenchido.
 * Tabela: payment_promises (supabase/promessas-pagamento.sql).
 */
import type { MainProductType } from '../types';
import { daysBetween } from './dates';

export type PromiseStatus = 'pendente' | 'convertida' | 'desistiu';

export interface PaymentPromise {
  id: string;
  seller_id: string;
  seller_name: string;
  opportunity_number: string;
  candidate_name: string;
  candidate_phone: string;
  main_product: MainProductType | '';
  /** aaaa-mm-dd: dia em que o candidato disse que vai pagar. */
  promised_date: string;
  notes: string;
  status: PromiseStatus;
  sale_id: string | null;
  converted_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

/** Campos que a tela grava (o resto vem do banco). */
export type PaymentPromiseInput = Pick<
  PaymentPromise,
  'seller_id' | 'opportunity_number' | 'candidate_name' | 'candidate_phone' | 'main_product' | 'promised_date' | 'notes'
>;

export const PROMISES_TABLE = 'payment_promises';
/** Função do banco que converte (qualquer autorizado pode). */
export const CONVERT_FUNCTION = 'converter_promessa_pagamento';

export const MISSING_PROMISES_MESSAGE =
  'A tabela de Promessas de Pagamento ainda não existe no banco. Rode supabase/promessas-pagamento.sql no Supabase.';

/** Situação de uma promessa pendente em relação a hoje. */
export type PromiseUrgency = 'atrasada' | 'hoje' | 'amanha' | 'futura';

export const promiseUrgency = (promisedDate: string, todayIso: string): PromiseUrgency => {
  const diff = daysBetween(todayIso, promisedDate);
  if (diff < 0) return 'atrasada';
  if (diff === 0) return 'hoje';
  if (diff === 1) return 'amanha';
  return 'futura';
};

/** Texto curto para a coluna "Vai pagar": "Hoje", "Amanhã", "Atrasada há 3 dias", "Em 5 dias". */
export const urgencyLabel = (promisedDate: string, todayIso: string): string => {
  const diff = daysBetween(todayIso, promisedDate);
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Amanhã';
  if (diff === -1) return 'Atrasada há 1 dia';
  if (diff < 0) return `Atrasada há ${-diff} dias`;
  return `Em ${diff} dias`;
};

/** Problema do formulário (ou null se pode gravar). */
export const promiseProblem = (input: PaymentPromiseInput): string | null => {
  if (!input.seller_id) return 'Selecione o consultor.';
  if (!input.candidate_name.trim()) return 'Informe o nome do candidato.';
  if (!input.promised_date) return 'Informe o dia em que o candidato vai pagar.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.promised_date)) return 'Data de pagamento inválida.';
  return null;
};

/** Ordem da lista: atrasadas e de hoje primeiro (data mais antiga em cima). */
export const sortPromises = (list: PaymentPromise[]): PaymentPromise[] =>
  [...list].sort((a, b) =>
    a.promised_date.localeCompare(b.promised_date) || a.candidate_name.localeCompare(b.candidate_name, 'pt-BR'));

/** Só dígitos do telefone, com 55 na frente quando falta, para o link do WhatsApp. */
export const whatsappLink = (phone: string): string | null => {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10) return null;
  const full = digits.length <= 11 ? `55${digits}` : digits;
  return `https://wa.me/${full}`;
};
