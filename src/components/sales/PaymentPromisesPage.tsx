import React, { useMemo, useState } from 'react';
import {
  AlertCircle, Award, CalendarClock, CheckCircle2, GraduationCap, Hash, MessageCircle,
  Pencil, Phone, Plus, RotateCcw, Search, Trash2, User, Users, Wrench, X, XCircle, FileText, ArrowRightCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSales } from '../../context/SalesContext';
import { usePaymentPromises } from '../../hooks/usePaymentPromises';
import {
  promiseProblem, promiseUrgency, sortPromises, urgencyLabel, whatsappLink,
  type PaymentPromise, type PaymentPromiseInput, type PromiseStatus, type PromiseUrgency,
} from '../../lib/paymentPromises';
import { findDuplicateByOpportunity, describeSale } from '../../lib/saleValidation';
import { addDaysIso, isoToBr, todayLocalIso } from '../../lib/dates';
import { stripAccents } from '../../lib/text';
import type { MainProductType, Profile } from '../../types';
import { NewSaleModal } from './NewSaleModal';

type StatusFilter = PromiseStatus | 'todas';

const STATUS_TABS: { id: StatusFilter; label: string }[] = [
  { id: 'pendente', label: 'Pendentes' },
  { id: 'convertida', label: 'Convertidas' },
  { id: 'desistiu', label: 'Desistiram' },
  { id: 'todas', label: 'Todas' },
];

const URGENCY_STYLE: Record<PromiseUrgency, string> = {
  atrasada: 'bg-red-50 text-red-700 border-red-200',
  hoje: 'bg-amber-50 text-amber-800 border-amber-200',
  amanha: 'bg-blue-50 text-blue-700 border-blue-200',
  futura: 'bg-slate-50 text-slate-600 border-slate-200',
};

const PRODUCTS: { id: MainProductType; label: string; icon: React.ReactNode }[] = [
  { id: 'Graduação', label: 'Graduação', icon: <GraduationCap className="w-4 h-4" /> },
  { id: 'Pós Graduação', label: 'Pós', icon: <Award className="w-4 h-4" /> },
  { id: 'Curso Técnico', label: 'Técnico', icon: <Wrench className="w-4 h-4" /> },
];

const searchKey = (v: string) => stripAccents(v).toLowerCase();

export const PaymentPromisesPage: React.FC = () => {
  const { currentUser, profiles } = useAuth();
  const { sales } = useSales();
  const { promises, loading, error, save, setStatus, convert, remove } = usePaymentPromises();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('pendente');
  // Todo mundo vê as promessas da equipe; "Minhas" é só um filtro opcional.
  const [onlyMine, setOnlyMine] = useState(false);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<PaymentPromise | 'new' | null>(null);
  const [converting, setConverting] = useState<PaymentPromise | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const today = todayLocalIso();
  const isAdmin = currentUser?.role === 'admin';
  const canChange = (p: PaymentPromise) =>
    isAdmin || p.seller_id === currentUser?.id || p.created_by === currentUser?.id;

  const consultants = useMemo(() => {
    const list: Profile[] = [...profiles];
    if (currentUser && !list.some(p => p.id === currentUser.id)) list.unshift(currentUser);
    return list.filter(p => p.status !== 'inactive');
  }, [profiles, currentUser]);

  const scoped = useMemo(
    () => (onlyMine ? promises.filter(p => p.seller_id === currentUser?.id) : promises),
    [promises, onlyMine, currentUser?.id],
  );

  const pending = useMemo(() => scoped.filter(p => p.status === 'pendente'), [scoped]);
  const counts = useMemo(() => {
    const c = { atrasada: 0, hoje: 0, proximas: 0 };
    for (const p of pending) {
      const u = promiseUrgency(p.promised_date, today);
      if (u === 'atrasada') c.atrasada++;
      else if (u === 'hoje') c.hoje++;
      else c.proximas++;
    }
    return c;
  }, [pending, today]);

  const visible = useMemo(() => {
    const q = searchKey(query.trim());
    const list = scoped.filter(p =>
      (statusFilter === 'todas' || p.status === statusFilter) &&
      (!q || searchKey(`${p.candidate_name} ${p.opportunity_number} ${p.candidate_phone} ${p.seller_name}`).includes(q)));
    const sorted = sortPromises(list);
    // Convertidas e desistências: as mais recentes em cima.
    return statusFilter === 'pendente' ? sorted : sorted.reverse();
  }, [scoped, statusFilter, query]);

  const run = async (action: () => Promise<{ ok: true } | { ok: false; error: string }>, okText?: string) => {
    setActionError(null);
    setNotice(null);
    const res = await action();
    if (!res.ok) setActionError(res.error);
    else if (okText) setNotice(okText);
  };

  const handleDelete = (p: PaymentPromise) => {
    if (!window.confirm(`Excluir a promessa de ${p.candidate_name}? Isso não pode ser desfeito.`)) return;
    void run(() => remove(p.id), 'Promessa excluída.');
  };

  const handleConverted = async (p: PaymentPromise, saleId?: string) => {
    await run(() => convert(p.id, saleId), `${p.candidate_name} convertido em venda.`);
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-gray-900 font-['Space_Grotesk']">Promessas de Pagamento</h2>
          <p className="text-xs text-gray-500 mt-0.5">Candidatos que ficaram de pagar. Quando pagarem, converta em venda e preencha só o que falta.</p>
        </div>
        <button
          id="nova-promessa-btn"
          onClick={() => setEditing('new')}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0052cc] text-white text-xs font-bold hover:bg-[#0045ad] shadow-sm cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Nova promessa
        </button>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <SummaryCard tone="red" label="Atrasadas" value={counts.atrasada} hint="Passou do dia combinado" />
        <SummaryCard tone="amber" label="Pagam hoje" value={counts.hoje} hint="Vale um contato" />
        <SummaryCard tone="blue" label="Próximos dias" value={counts.proximas} hint="Ainda no prazo" />
      </div>

      {error && <Banner tone="red">{error}</Banner>}
      {actionError && <Banner tone="red" onClose={() => setActionError(null)}>{actionError}</Banner>}
      {notice && <Banner tone="green" onClose={() => setNotice(null)}>{notice}</Banner>}

      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm">
        <div className="p-3 border-b border-gray-100 flex flex-wrap items-center gap-2">
          <div className="flex bg-gray-100 rounded-xl p-1">
            {STATUS_TABS.map(t => (
              <button
                key={t.id}
                onClick={() => setStatusFilter(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${statusFilter === t.id ? 'bg-white text-[#0052cc] shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}
              >
                {t.label}
                {t.id === 'pendente' && pending.length > 0 && <span className="ml-1.5 text-[11px] text-gray-400">{pending.length}</span>}
              </button>
            ))}
          </div>
          <div className="flex bg-gray-100 rounded-xl p-1">
            <button onClick={() => setOnlyMine(false)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${!onlyMine ? 'bg-white text-[#0052cc] shadow-sm' : 'text-gray-600'}`}>Equipe</button>
            <button onClick={() => setOnlyMine(true)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${onlyMine ? 'bg-white text-[#0052cc] shadow-sm' : 'text-gray-600'}`}>Minhas</button>
          </div>
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Buscar por candidato, oportunidade, telefone ou consultor"
              className="w-full h-9 pl-9 pr-3 rounded-xl border border-gray-200 text-xs outline-none focus:ring-2 focus:ring-blue-100 focus:border-[#0052cc]"
            />
          </div>
        </div>

        {loading ? (
          <p className="py-16 text-center text-xs text-gray-400">Carregando promessas...</p>
        ) : visible.length === 0 ? (
          <div className="py-16 text-center">
            <CalendarClock className="w-8 h-8 text-gray-300 mx-auto" />
            <p className="text-sm font-semibold text-gray-600 mt-2">
              {statusFilter === 'pendente' ? 'Nenhuma promessa pendente' : 'Nada por aqui'}
            </p>
            <p className="text-xs text-gray-400 mt-1">
              {statusFilter === 'pendente' ? 'Cadastre quem ficou de pagar em "Nova promessa".' : 'Troque o filtro para ver outras promessas.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-gray-400 border-b border-gray-100">
                  <th className="px-4 py-2.5 font-semibold">Vai pagar</th>
                  <th className="px-4 py-2.5 font-semibold">Candidato</th>
                  <th className="px-4 py-2.5 font-semibold">Oportunidade</th>
                  <th className="px-4 py-2.5 font-semibold">Produto</th>
                  <th className="px-4 py-2.5 font-semibold">Consultor</th>
                  <th className="px-4 py-2.5 font-semibold">Observação</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(p => {
                  const urgency = promiseUrgency(p.promised_date, today);
                  const wa = whatsappLink(p.candidate_phone);
                  const existingSale = p.status === 'pendente' ? findDuplicateByOpportunity(sales, p.opportunity_number) : null;
                  const editable = canChange(p);
                  return (
                    <tr key={p.id} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/60 align-top">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-semibold text-gray-900">{isoToBr(p.promised_date)}</div>
                        {p.status === 'pendente' ? (
                          <span className={`inline-block mt-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${URGENCY_STYLE[urgency]}`}>
                            {urgencyLabel(p.promised_date, today)}
                          </span>
                        ) : p.status === 'convertida' ? (
                          <span className="inline-block mt-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-emerald-50 text-emerald-700 border-emerald-200">
                            Virou venda{p.converted_at ? ` em ${isoToBr(p.converted_at.slice(0, 10))}` : ''}
                          </span>
                        ) : (
                          <span className="inline-block mt-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-gray-100 text-gray-500 border-gray-200">Desistiu</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-gray-900">{p.candidate_name}</div>
                        {p.candidate_phone && (
                          <div className="flex items-center gap-1.5 mt-0.5 text-gray-500 whitespace-nowrap">
                            <span>{p.candidate_phone}</span>
                            {wa && (
                              <a href={wa} target="_blank" rel="noopener noreferrer" title="Abrir no WhatsApp" className="text-emerald-600 hover:text-emerald-700">
                                <MessageCircle className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-gray-700 whitespace-nowrap">
                        {p.opportunity_number || <span className="text-gray-300">—</span>}
                        {existingSale && (
                          <div className="mt-1 text-[11px] text-amber-700 font-semibold" title={describeSale(existingSale)}>Já tem venda lançada</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-gray-700 whitespace-nowrap">{p.main_product || <span className="text-gray-300">—</span>}</td>
                      <td className="px-4 py-3 text-gray-700 whitespace-nowrap">{p.seller_name}</td>
                      <td className="px-4 py-3 text-gray-500 max-w-[260px]"><span className="line-clamp-2">{p.notes || '—'}</span></td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {/* Converter: qualquer pessoa da equipe (o candidato pode pagar com outro consultor). */}
                          {p.status === 'pendente' && (
                            existingSale ? (
                              <button
                                onClick={() => handleConverted(p, existingSale.id)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 cursor-pointer whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" /> Marcar como convertida
                              </button>
                            ) : (
                              <button
                                onClick={() => { setActionError(null); setNotice(null); setConverting(p); }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0052cc] text-white text-[11px] font-bold hover:bg-[#0045ad] cursor-pointer whitespace-nowrap"
                              >
                                <ArrowRightCircle className="w-3.5 h-3.5" /> Converter em venda
                              </button>
                            )
                          )}
                          {editable && p.status === 'pendente' && (
                            <>
                              <IconButton title="Editar" onClick={() => setEditing(p)}><Pencil className="w-3.5 h-3.5" /></IconButton>
                              <IconButton title="Desistiu (não vai pagar)" onClick={() => run(() => setStatus(p.id, 'desistiu'), `${p.candidate_name} marcado como desistência.`)}><XCircle className="w-3.5 h-3.5" /></IconButton>
                            </>
                          )}
                          {editable && p.status === 'desistiu' && (
                            <IconButton title="Voltar para pendentes" onClick={() => run(() => setStatus(p.id, 'pendente'), `${p.candidate_name} voltou para pendentes.`)}><RotateCcw className="w-3.5 h-3.5" /></IconButton>
                          )}
                          {editable && p.status !== 'convertida' && (
                            <IconButton title="Excluir" danger onClick={() => handleDelete(p)}><Trash2 className="w-3.5 h-3.5" /></IconButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <PromiseFormModal
          promise={editing === 'new' ? null : editing}
          consultants={consultants}
          currentUserId={currentUser?.id || ''}
          onClose={() => setEditing(null)}
          onSave={async (input) => {
            const res = await save(input, editing === 'new' ? undefined : editing.id);
            if (res.ok) {
              setEditing(null);
              setNotice(editing === 'new' ? 'Promessa cadastrada.' : 'Promessa atualizada.');
            }
            return res;
          }}
        />
      )}

      {converting && (
        <NewSaleModal
          isOpen
          title="Converter promessa em venda"
          initialProduct={converting.main_product || undefined}
          prefill={{
            sellerId: converting.seller_id,
            opportunityNumber: converting.opportunity_number,
            candidateName: converting.candidate_name,
            notes: converting.notes,
          }}
          onClose={() => setConverting(null)}
          onSuccess={(sale) => { void handleConverted(converting, sale?.id); }}
        />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------

interface PromiseFormModalProps {
  promise: PaymentPromise | null;
  /** Valores iniciais de uma promessa nova (ex.: ação rápida da Base). */
  initial?: Partial<PaymentPromiseInput>;
  consultants: Profile[];
  currentUserId: string;
  onClose: () => void;
  onSave: (input: PaymentPromiseInput) => Promise<{ ok: true } | { ok: false; error: string }>;
}

export const PromiseFormModal: React.FC<PromiseFormModalProps> = ({ promise, initial, consultants, currentUserId, onClose, onSave }) => {
  const today = todayLocalIso();
  const [form, setForm] = useState<PaymentPromiseInput>(() => ({
    seller_id: promise?.seller_id || initial?.seller_id || currentUserId,
    opportunity_number: promise?.opportunity_number || initial?.opportunity_number || '',
    candidate_name: promise?.candidate_name || initial?.candidate_name || '',
    candidate_phone: promise?.candidate_phone || initial?.candidate_phone || '',
    main_product: promise?.main_product || initial?.main_product || '',
    promised_date: promise?.promised_date || initial?.promised_date || '',
    notes: promise?.notes || initial?.notes || '',
  }));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof PaymentPromiseInput>(key: K, value: PaymentPromiseInput[K]) => setForm(f => ({ ...f, [key]: value }));

  const quickDates: { label: string; iso: string }[] = [
    { label: 'Hoje', iso: today },
    { label: 'Amanhã', iso: addDaysIso(today, 1) },
    { label: 'Em 2 dias', iso: addDaysIso(today, 2) },
    { label: 'Em 1 semana', iso: addDaysIso(today, 7) },
  ];

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (saving) return;
    const problem = promiseProblem(form);
    if (problem) return setError(problem);
    setSaving(true);
    setError(null);
    const res = await onSave(form);
    setSaving(false);
    if (!res.ok) setError(res.error);
  };

  const inputCls = 'w-full h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm outline-none focus:ring-2 focus:ring-blue-100 focus:border-[#0052cc]';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-xl bg-white rounded-3xl shadow-2xl overflow-hidden my-6 max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 bg-gray-50/70 shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-[#00478f] text-white flex items-center justify-center"><CalendarClock className="w-4 h-4" /></div>
            <div>
              <h2 className="text-base font-bold text-gray-900">{promise ? 'Editar promessa' : 'Nova promessa de pagamento'}</h2>
              <p className="text-[11px] text-gray-500">O resto dos dados você preenche quando converter em venda</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-700 rounded-xl hover:bg-gray-200/60 transition-colors"><X className="w-5 h-5" /></button>
        </div>

        <form onSubmit={submit} className="p-6 overflow-y-auto flex-1 space-y-4">
          {error && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" /><span>{error}</span>
            </div>
          )}

          <div className="rounded-2xl border border-blue-200 bg-blue-50/60 p-4 space-y-2">
            <Label icon={<CalendarClock className="w-4 h-4" />} text="Vai pagar que dia?" />
            <input type="date" value={form.promised_date} onChange={e => set('promised_date', e.target.value)} className={inputCls} />
            <div className="flex flex-wrap gap-2">
              {quickDates.map(d => (
                <button
                  key={d.label}
                  type="button"
                  onClick={() => set('promised_date', d.iso)}
                  className={`px-3 py-1.5 rounded-lg border text-[11px] font-semibold ${form.promised_date === d.iso ? 'bg-[#0052cc] border-[#0052cc] text-white' : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'}`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <Label icon={<User className="w-4 h-4" />} text="Candidato" />
            <input value={form.candidate_name} onChange={e => set('candidate_name', e.target.value)} placeholder="Nome completo do candidato" className={`${inputCls} mt-2`} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label icon={<Phone className="w-4 h-4" />} text="Telefone (opcional)" />
              <input value={form.candidate_phone} onChange={e => set('candidate_phone', e.target.value)} placeholder="(21) 99999-9999" inputMode="tel" className={`${inputCls} mt-2`} />
            </div>
            <div>
              <Label icon={<Hash className="w-4 h-4" />} text="Oportunidade (opcional)" />
              <input value={form.opportunity_number} onChange={e => set('opportunity_number', e.target.value)} placeholder="Número da oportunidade" inputMode="numeric" className={`${inputCls} mt-2`} />
            </div>
          </div>

          <div>
            <Label text="Produto (opcional)" />
            <div className="grid grid-cols-3 gap-2 mt-2">
              {PRODUCTS.map(prod => (
                <button
                  key={prod.id}
                  type="button"
                  onClick={() => set('main_product', form.main_product === prod.id ? '' : prod.id)}
                  className={`h-11 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 ${form.main_product === prod.id ? 'bg-[#0052cc] border-[#0052cc] text-white' : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'}`}
                >
                  {prod.icon}{prod.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <Label icon={<Users className="w-4 h-4" />} text="Consultor" />
            <select value={form.seller_id} onChange={e => set('seller_id', e.target.value)} className={`${inputCls} mt-2`}>
              {consultants.map(p => <option key={p.id} value={p.id}>{p.name}{p.id === currentUserId ? ' (você)' : ''}</option>)}
            </select>
          </div>

          <div>
            <Label icon={<FileText className="w-4 h-4" />} text="Observação (opcional)" />
            <textarea value={form.notes} onChange={e => set('notes', e.target.value)} rows={3} placeholder="Ex.: vai pagar depois que receber o salário" className="mt-2 w-full px-3 py-2.5 rounded-xl border border-gray-200 bg-white text-sm outline-none resize-none focus:ring-2 focus:ring-blue-100 focus:border-[#0052cc]" />
          </div>
        </form>

        <div className="px-6 py-4 border-t border-gray-100 bg-gray-50/70 flex items-center justify-between shrink-0">
          <button type="button" onClick={onClose} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-200"><X className="w-4 h-4" /> Cancelar</button>
          <button type="button" onClick={() => submit()} disabled={saving} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0052cc] text-white text-xs font-bold hover:bg-[#0045ad] disabled:opacity-60">
            {saving ? 'Salvando...' : <><CheckCircle2 className="w-4 h-4" /> {promise ? 'Salvar' : 'Cadastrar promessa'}</>}
          </button>
        </div>
      </div>
    </div>
  );
};

const Label: React.FC<{ icon?: React.ReactNode; text: string }> = ({ icon, text }) => (
  <label className="flex items-center gap-2 text-xs font-bold text-gray-800">
    {icon && <span className="text-[#0052cc]">{icon}</span>}
    {text}
  </label>
);

const SummaryCard: React.FC<{ tone: 'red' | 'amber' | 'blue'; label: string; value: number; hint: string }> = ({ tone, label, value, hint }) => {
  const styles = {
    red: 'border-red-200 bg-red-50 text-red-700',
    amber: 'border-amber-200 bg-amber-50 text-amber-800',
    blue: 'border-blue-200 bg-blue-50 text-blue-700',
  }[tone];
  return (
    <div className={`rounded-2xl border p-4 ${styles}`}>
      <p className="text-[11px] font-bold uppercase tracking-wide">{label}</p>
      <p className="text-2xl font-black mt-1 font-['Space_Grotesk']">{value}</p>
      <p className="text-[11px] opacity-80 mt-0.5">{hint}</p>
    </div>
  );
};

const Banner: React.FC<{ tone: 'red' | 'green'; children: React.ReactNode; onClose?: () => void }> = ({ tone, children, onClose }) => (
  <div className={`p-3 text-xs rounded-xl border flex items-center gap-2 ${tone === 'red' ? 'text-red-700 bg-red-50 border-red-200' : 'text-emerald-700 bg-emerald-50 border-emerald-200'}`}>
    {tone === 'red' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
    <span className="flex-1">{children}</span>
    {onClose && <button onClick={onClose} className="opacity-60 hover:opacity-100"><X className="w-3.5 h-3.5" /></button>}
  </div>
);

const IconButton: React.FC<{ title: string; onClick: () => void; danger?: boolean; children: React.ReactNode }> = ({ title, onClick, danger, children }) => (
  <button
    title={title}
    aria-label={title}
    onClick={onClick}
    className={`p-1.5 rounded-lg cursor-pointer transition-colors ${danger ? 'text-gray-400 hover:text-red-600 hover:bg-red-50' : 'text-gray-400 hover:text-[#0052cc] hover:bg-blue-50'}`}
  >
    {children}
  </button>
);

export default PaymentPromisesPage;
