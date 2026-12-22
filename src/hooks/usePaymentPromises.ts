import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { allRows } from '../lib/supabasePages';
import { errorText, isMissingDbObject } from '../lib/errors';
import {
  CONVERT_FUNCTION,
  MISSING_PROMISES_MESSAGE,
  PROMISES_TABLE,
  type PaymentPromise,
  type PaymentPromiseInput,
  type PromiseStatus,
} from '../lib/paymentPromises';

const isMissingTable = (err: unknown) => isMissingDbObject(err, [PROMISES_TABLE]);
const friendly = (err: unknown, fallback: string) => (isMissingTable(err) ? MISSING_PROMISES_MESSAGE : errorText(err, fallback));

type Result = { ok: true } | { ok: false; error: string };

/** Lista de promessas de pagamento (todas as situações) e as gravações da tela. */
export function usePaymentPromises() {
  const [promises, setPromises] = useState<PaymentPromise[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await allRows<PaymentPromise>((from, to) =>
        supabase.from(PROMISES_TABLE).select('*').order('promised_date').order('id').range(from, to));
      setPromises(rows);
      setError(null);
    } catch (err) {
      console.warn('Erro ao carregar promessas de pagamento', err);
      setError(friendly(err, 'Erro ao carregar as promessas de pagamento.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const replaceRow = (row: PaymentPromise) =>
    setPromises(prev => (prev.some(p => p.id === row.id) ? prev.map(p => (p.id === row.id ? row : p)) : [...prev, row]));

  /** Grava (nova ou edição) e devolve a promessa gravada. */
  const save = async (input: PaymentPromiseInput, id?: string): Promise<{ ok: true; row: PaymentPromise } | { ok: false; error: string }> => {
    const payload = {
      ...input,
      opportunity_number: input.opportunity_number.trim(),
      candidate_name: input.candidate_name.trim(),
      candidate_phone: input.candidate_phone.trim(),
      notes: input.notes.trim(),
    };
    const query = id
      ? supabase.from(PROMISES_TABLE).update(payload).eq('id', id).select('*').single()
      : supabase.from(PROMISES_TABLE).insert(payload).select('*').single();
    const { data, error: err } = await query;
    if (err || !data) return { ok: false, error: friendly(err, 'Não foi possível salvar a promessa.') };
    replaceRow(data as PaymentPromise);
    return { ok: true, row: data as PaymentPromise };
  };

  const setStatus = async (id: string, status: PromiseStatus, saleId?: string): Promise<Result> => {
    const { data, error: err } = await supabase
      .from(PROMISES_TABLE)
      .update({ status, sale_id: status === 'convertida' ? saleId ?? null : null })
      .eq('id', id)
      .select('*')
      .single();
    if (err || !data) return { ok: false, error: friendly(err, 'Não foi possível atualizar a promessa.') };
    replaceRow(data as PaymentPromise);
    return { ok: true };
  };

  /** Converte em venda. Qualquer autorizado pode, mesmo sem ser o dono da promessa. */
  const convert = async (id: string, saleId?: string): Promise<Result> => {
    const { data, error: err } = await supabase.rpc(CONVERT_FUNCTION, { p_id: id, p_sale_id: saleId ?? null });
    if (err || !data) {
      if (isMissingDbObject(err, [CONVERT_FUNCTION])) {
        return { ok: false, error: 'Falta atualizar o banco: rode supabase/promessas-pagamento.sql de novo no Supabase.' };
      }
      return { ok: false, error: friendly(err, 'Não foi possível marcar a promessa como convertida.') };
    }
    replaceRow(data as PaymentPromise);
    return { ok: true };
  };

  const remove = async (id: string): Promise<Result> => {
    const { error: err } = await supabase.from(PROMISES_TABLE).delete().eq('id', id);
    if (err) return { ok: false, error: friendly(err, 'Não foi possível excluir a promessa.') };
    setPromises(prev => prev.filter(p => p.id !== id));
    return { ok: true };
  };

  return { promises, loading, error, reload, save, setStatus, convert, remove };
}
