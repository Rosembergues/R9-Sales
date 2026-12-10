import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle, CalendarClock, Check, Copy, GraduationCap, Loader2, RotateCcw, Search, Settings2, X } from 'lucide-react';
import {
  MONTH_NAMES,
  PARCELA_LEVE_OPTIONS,
  type IngressKey,
  daysAgoText,
  discountOf,
  formatUpdatedAt,
  formatBRL,
  formatPct,
  ingressLabel,
  searchCourses,
  titleCase,
} from '../../../lib/coursePrices';
import { type CoursePriceLookupState, useCoursePriceLookup } from './useCoursePriceLookup';
import { CoursePriceAdminPanel } from './CoursePriceAdminPanel';

interface CoursePriceLookupPageProps {
  /** Admin (no modo de visualização admin) atualiza a tabela e o modelo do texto. */
  canManage: boolean;
}

const card = 'bg-white rounded-2xl border border-gray-200 shadow-xs';
const label = 'block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5';


/** Nome da tabela: arquivo sem extensão (o nome da aba vem cortado em 31 letras pelo Excel). */
export const tableName = (t: { file_name: string | null; sheet_name: string | null }) =>
  (t.file_name || '').replace(/\.(xlsx|xls|csv)$/i, '') || t.sheet_name || 'sem nome';

export const CoursePriceLookupPage: React.FC<CoursePriceLookupPageProps> = ({ canManage }) => {
  const st = useCoursePriceLookup();
  const [showAdmin, setShowAdmin] = useState(false);
  const hasTable = st.offers.length > 0;

  return (
    <div className="max-w-xl mx-auto space-y-3 animate-in fade-in duration-200">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-gray-900 font-['Space_Grotesk']">Consulta de Preços</h2>
          {st.table ? (
            <p className="text-xs text-gray-500 mt-0.5 truncate">
              Tabela <span className="font-semibold text-slate-700">{tableName(st.table)}</span>
            </p>
          ) : (
            <p className="text-xs text-gray-500 mt-0.5">Escolha o curso e mande os valores para o candidato.</p>
          )}
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setShowAdmin(v => !v)}
            aria-expanded={showAdmin}
            className={`shrink-0 h-10 px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-colors cursor-pointer ${
              showAdmin ? 'bg-[#0052cc] text-white border-[#0052cc]' : 'bg-white text-slate-700 border-gray-200 hover:bg-slate-50'
            }`}
          >
            <Settings2 className="w-4 h-4" />
            Tabela e texto
          </button>
        )}
      </header>

      {st.table && (
        <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900">
          <CalendarClock className="w-5 h-5 shrink-0 text-[#0052cc]" />
          <p className="flex-1 min-w-0 text-[13px] leading-snug">
            Preços atualizados em <strong className="font-bold whitespace-nowrap">{formatUpdatedAt(st.table.uploaded_at)}</strong>
          </p>
          {st.loading ? (
            <Loader2 className="w-4 h-4 shrink-0 animate-spin text-blue-400" aria-label="Conferindo atualização" />
          ) : (
            daysAgoText(st.table.uploaded_at) && (
              <span className="shrink-0 px-2 py-0.5 rounded-full bg-[#0052cc] text-white text-[10px] font-bold uppercase tracking-wide">
                {daysAgoText(st.table.uploaded_at)}
              </span>
            )
          )}
        </div>
      )}

      {st.loadError && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            {st.loadError}
            {hasTable && <span className="block mt-1">Mostrando a última tabela salva neste aparelho.</span>}
          </div>
        </div>
      )}

      {canManage && showAdmin && <CoursePriceAdminPanel st={st} />}

      {!hasTable && st.loading && (
        <div className="py-16 flex items-center justify-center gap-2 text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin" /> Carregando tabela de preços...
        </div>
      )}

      {!hasTable && !st.loading && !st.loadError && (
        <div className={`${card} p-6 text-center space-y-2`}>
          <GraduationCap className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-700">Nenhuma tabela de preços enviada ainda.</p>
          <p className="text-xs text-slate-500">
            {canManage ? 'Abra "Tabela e texto" e envie a planilha TD.' : 'Peça a um administrador para enviar a planilha de preços.'}
          </p>
        </div>
      )}

      {hasTable && (
        <>
          <SelectionCard st={st} />
          {st.quote && <QuoteCard st={st} />}
          {st.quote && <MessageCard st={st} />}
        </>
      )}

      {st.quote && <ActionBar st={st} />}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Curso → Turno → Modalidade → Unidade → Ingresso
// ---------------------------------------------------------------------------

const SelectionCard: React.FC<{ st: CoursePriceLookupState }> = ({ st }) => {
  const { selection, options } = st;
  return (
    <section className={`${card} p-4 space-y-4`}>
      <CourseSearch st={st} />
      {selection.course && (
        <ChipGroup
          title="Turno"
          values={options.shifts}
          selected={selection.shift}
          format={titleCase}
          onSelect={shift => st.setSelection({ shift, modality: undefined, campus: undefined })}
        />
      )}
      {selection.shift && (
        <ChipGroup
          title="Modalidade"
          values={options.modalities}
          selected={selection.modality}
          format={m => (m === 'EAD' ? 'EAD' : titleCase(m))}
          onSelect={modality => st.setSelection({ modality, campus: undefined })}
        />
      )}
      {selection.modality && (
        <ChipGroup
          title="Unidade"
          values={options.campuses}
          selected={selection.campus}
          format={titleCase}
          onSelect={campus => st.setSelection({ campus })}
        />
      )}
      {selection.campus && (
        <ChipGroup
          title="Forma de ingresso"
          values={options.ingresses}
          selected={selection.ingress}
          format={k => ingressLabel(k as IngressKey)}
          onSelect={ingress => st.setSelection({ ingress: ingress as IngressKey })}
        />
      )}
    </section>
  );
};

const CourseSearch: React.FC<{ st: CoursePriceLookupState }> = ({ st }) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const results = useMemo(() => searchCourses(st.options.courses, query).slice(0, 60), [st.options.courses, query]);
  const selected = st.selection.course;

  const choose = (course: string) => {
    st.setSelection({ course, shift: undefined, modality: undefined, campus: undefined, ingress: undefined });
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
  };

  if (selected && !open) {
    return (
      <div>
        <span className={label}>Curso</span>
        <button
          type="button"
          onClick={() => { setOpen(true); window.setTimeout(() => inputRef.current?.focus(), 0); }}
          className="w-full min-h-12 px-3.5 py-2.5 rounded-xl border-2 border-[#0052cc] bg-blue-50/60 text-left flex items-center justify-between gap-2 cursor-pointer"
        >
          <span className="text-sm font-bold text-slate-900">{titleCase(selected)}</span>
          <span className="text-[11px] font-semibold text-[#0052cc] shrink-0">Trocar</span>
        </button>
      </div>
    );
  }

  return (
    <div>
      <label htmlFor="consulta-curso" className={label}>Curso</label>
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          id="consulta-curso"
          ref={inputRef}
          type="text"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          placeholder={`Buscar curso (${st.options.courses.length})`}
          value={query}
          onChange={e => { setQuery(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={e => {
            if (e.key === 'Enter' && results[0]) { e.preventDefault(); choose(results[0]); }
            if (e.key === 'Escape') setOpen(false);
          }}
          className="w-full h-12 pl-10 pr-10 rounded-xl border border-gray-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#0052cc]/40 focus:border-[#0052cc]"
        />
        {(query || selected) && (
          <button
            type="button"
            aria-label="Fechar busca"
            onClick={() => { setQuery(''); setOpen(false); }}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      {open && (
        <ul role="listbox" aria-label="Cursos" className="mt-2 max-h-72 overflow-y-auto rounded-xl border border-gray-200 divide-y divide-gray-100">
          {results.length === 0 && <li className="px-3.5 py-3 text-xs text-slate-500">Nenhum curso com "{query}".</li>}
          {results.map(course => (
            <li key={course} role="option" aria-selected={course === selected}>
              <button
                type="button"
                onClick={() => choose(course)}
                className="w-full min-h-11 px-3.5 py-2 text-left text-sm text-slate-800 hover:bg-blue-50 active:bg-blue-100 cursor-pointer"
              >
                {titleCase(course)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

interface ChipGroupProps {
  title: string;
  values: string[];
  selected?: string;
  format: (value: string) => string;
  onSelect: (value: string) => void;
}

/** Opções como botões grandes: um toque escolhe (melhor que select no celular). */
const ChipGroup: React.FC<ChipGroupProps> = ({ title, values, selected, format, onSelect }) => (
  <div role="radiogroup" aria-label={title}>
    <span className={label}>{title}</span>
    <div className="flex flex-wrap gap-2">
      {values.map(value => {
        const active = value === selected;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onSelect(value)}
            className={`min-h-11 px-4 rounded-xl text-sm font-semibold border-2 transition-colors cursor-pointer ${
              active ? 'bg-[#0052cc] border-[#0052cc] text-white' : 'bg-white border-gray-200 text-slate-700 hover:border-[#0052cc]/50'
            }`}
          >
            {format(value)}
          </button>
        );
      })}
    </div>
  </div>
);

// ---------------------------------------------------------------------------
// Valores
// ---------------------------------------------------------------------------

const QuoteCard: React.FC<{ st: CoursePriceLookupState }> = ({ st }) => {
  const quote = st.quote!;
  const { offer } = quote;
  const pl = quote.parcelaLeve;
  const after = quote.afterParcelaLeve;
  const changedByExtra = (base: number | null, value: number | null) => quote.extra && base !== null && value !== null && base !== value;
  const firstBase = quote.base.firstSemester ?? (quote.extra?.scope === 'first' ? quote.base.continuous : null);

  return (
    <section className={`${card} p-4 space-y-4`} aria-label="Valores">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className={label}>{pl ? (pl.months === 1 ? '1ª mensalidade' : `${pl.months} primeiras mensalidades`) : 'Primeira mensalidade'}</p>
          <p className="text-3xl font-black text-slate-900 font-['Space_Grotesk'] leading-none">{formatBRL(quote.firstPayment)}</p>
          <p className="text-xs text-emerald-700 font-semibold mt-1.5">
            {pl ? `Parcela Leve ${pl.months}` : `${formatPct(discountOf(quote.firstPayment, quote.fullPrice))} de desconto`}
          </p>
        </div>
        <div className="text-right">
          <p className={label}>Integral</p>
          <p className="text-sm font-semibold text-slate-400 line-through">{formatBRL(quote.fullPrice)}</p>
        </div>
      </div>

      {st.canParcelaLeve && (
        <div role="radiogroup" aria-label="Parcela Leve">
          <span className={label}>Parcela Leve <span className="normal-case font-medium">({formatBRL(st.parcelaLeveEntry)} nas primeiras)</span></span>
          <div className="grid grid-cols-4 gap-2">
            {[0, ...PARCELA_LEVE_OPTIONS].map(n => {
              const active = st.parcelaLeveMonths === n;
              return (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => st.setParcelaLeveMonths(n)}
                  className={`min-h-11 rounded-xl text-sm font-semibold border-2 cursor-pointer ${
                    active ? 'bg-[#0052cc] border-[#0052cc] text-white' : 'bg-white border-gray-200 text-slate-700'
                  }`}
                >
                  {n === 0 ? 'Sem' : n}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {pl && after && (
        <dl className="rounded-xl bg-amber-50 border border-amber-200/70 divide-y divide-amber-200/70 text-sm">
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <dt className="text-slate-700">{pl.months === 1 ? '1ª mensalidade' : `Mensalidades 1 a ${pl.months}`}</dt>
            <dd className="font-bold text-slate-900">{formatBRL(pl.entry)}</dd>
          </div>
          {after.firstSemester !== null && (
            <div className="flex items-center justify-between px-3.5 py-2.5">
              <dt className="text-slate-700">Demais meses do 1º semestre</dt>
              <dd className="font-bold text-slate-900">{formatBRL(after.firstSemester)}</dd>
            </div>
          )}
          {after.continuous !== null && (
            <div className="flex items-center justify-between px-3.5 py-2.5">
              <dt className="text-slate-700">{after.firstSemester !== null ? 'Demais semestres' : 'Demais mensalidades'}</dt>
              <dd className="font-bold text-slate-900">{formatBRL(after.continuous)}</dd>
            </div>
          )}
          <p className="px-3.5 py-2 text-[11px] text-slate-600">
            Diferença de {formatBRL(pl.diluted)} em {pl.installments} parcelas de <b>{formatBRL(pl.installment)}</b>, somadas a cada mensalidade (sem juros, corrigidas pelo IPCA).
          </p>
        </dl>
      )}

      <dl className="rounded-xl bg-slate-50 divide-y divide-slate-200/70 text-sm">
        {pl && <p className="px-3.5 pt-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">Sem Parcela Leve</p>}
        {quote.firstSemester !== null && (
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <dt className="text-slate-600">1º semestre</dt>
            <dd className="font-bold text-slate-900">
              {changedByExtra(firstBase, quote.firstSemester) && (
                <span className="text-xs font-medium text-slate-400 line-through mr-1.5">{formatBRL(firstBase)}</span>
              )}
              {formatBRL(quote.firstSemester)}
            </dd>
          </div>
        )}
        {quote.continuous !== null && (
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <dt className="text-slate-600">{quote.firstSemester !== null ? 'Demais semestres' : 'Mensalidade com bolsa'}</dt>
            <dd className="font-bold text-slate-900">
              {changedByExtra(quote.base.continuous, quote.continuous) && (
                <span className="text-xs font-medium text-slate-400 line-through mr-1.5">{formatBRL(quote.base.continuous)}</span>
              )}
              {formatBRL(quote.continuous)}
            </dd>
          </div>
        )}
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <dt className="text-slate-600">Oferta ({ingressLabel(offer.ingress)})</dt>
          <dd className="font-semibold text-slate-700">{offer.terms.label}</dd>
        </div>
        {(offer.degree || offer.durationSemesters) && (
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <dt className="text-slate-600">Curso</dt>
            <dd className="font-semibold text-slate-700">
              {[offer.degree && titleCase(offer.degree), offer.durationSemesters && `${offer.durationSemesters} semestres`].filter(Boolean).join(' · ')}
            </dd>
          </div>
        )}
      </dl>

      <ExtraBonusFields st={st} />
    </section>
  );
};

const ExtraBonusFields: React.FC<{ st: CoursePriceLookupState }> = ({ st }) => {
  const hint = st.offer?.negotiation;
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-3 min-h-11 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={st.extraEnabled}
          onChange={e => st.toggleExtra(e.target.checked)}
          className="w-5 h-5 rounded accent-[#0052cc] cursor-pointer"
        />
        <span className="text-sm font-semibold text-slate-800">Possui bolsa extra?</span>
        {hint && !st.extraEnabled && (
          <span className="text-[11px] text-slate-500">planilha: {formatPct(hint.pct)} {hint.scope === 'first' ? '1º sem.' : 'curso todo'}</span>
        )}
      </label>

      {st.extraEnabled && (
        <div className="grid grid-cols-[5.5rem_1fr] gap-2.5 pl-8">
          <div>
            <label htmlFor="bolsa-extra-pct" className={label}>%</label>
            <div className="relative">
              <input
                id="bolsa-extra-pct"
                inputMode="decimal"
                placeholder="10"
                value={st.extraPct}
                onChange={e => st.setExtraPct(e.target.value.replace(/[^\d,.]/g, ''))}
                aria-invalid={st.extraInvalid || undefined}
                className={`w-full h-11 pl-3 pr-7 rounded-xl border text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#0052cc]/40 ${
                  st.extraInvalid ? 'border-red-400' : 'border-gray-300'
                }`}
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">%</span>
            </div>
          </div>
          <div>
            <label htmlFor="bolsa-extra-nome" className={label}>Nome da bolsa</label>
            <input
              id="bolsa-extra-nome"
              placeholder="Ex.: Bolsa negociação"
              value={st.extraName}
              onChange={e => st.setExtraName(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-gray-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#0052cc]/40"
            />
          </div>
          <div className="col-span-2 flex gap-2" role="radiogroup" aria-label="Onde a bolsa extra vale">
            {([['first', 'Só 1º semestre'], ['all', 'Curso todo']] as const).map(([value, text]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={st.extraScope === value}
                onClick={() => st.setExtraScope(value)}
                className={`flex-1 min-h-10 rounded-xl text-xs font-semibold border-2 cursor-pointer ${
                  st.extraScope === value ? 'bg-blue-50 border-[#0052cc] text-[#0052cc]' : 'bg-white border-gray-200 text-slate-600'
                }`}
              >
                {text}
              </button>
            ))}
          </div>
          {st.extraInvalid && <p className="col-span-2 text-[11px] text-red-600">Informe um percentual entre 0 e 100.</p>}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Texto e envio
// ---------------------------------------------------------------------------

const MessageCard: React.FC<{ st: CoursePriceLookupState }> = ({ st }) => (
  <section className={`${card} p-4 space-y-3`} aria-label="Mensagem para o candidato">
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div>
        <label htmlFor="candidato-nome" className={label}>Nome do candidato <span className="normal-case font-medium">(opcional)</span></label>
        <input
          id="candidato-nome"
          autoComplete="off"
          autoCapitalize="words"
          placeholder="Ex.: Maria"
          value={st.candidateName}
          onChange={e => st.setCandidateName(e.target.value)}
          className="w-full h-12 px-3.5 rounded-xl border border-gray-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#0052cc]/40"
        />
      </div>
      <div>
        <label htmlFor="candidato-telefone" className={label}>WhatsApp do candidato</label>
        <input
          id="candidato-telefone"
          type="tel"
          inputMode="tel"
          autoComplete="off"
          placeholder="(21) 99999-9999"
          value={st.phone}
          onChange={e => st.setPhone(e.target.value)}
          aria-invalid={st.phoneInvalid || undefined}
          aria-describedby="candidato-telefone-ajuda"
          className={`w-full h-12 px-3.5 rounded-xl border text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#0052cc]/40 ${
            st.phoneInvalid ? 'border-red-400' : 'border-gray-300'
          }`}
        />
        <p id="candidato-telefone-ajuda" className={`text-[11px] mt-1 ${st.phoneInvalid ? 'text-red-600' : 'text-slate-400'}`}>
          {st.phoneInvalid ? 'Use DDD + número (10 ou 11 dígitos).' : 'Sem número, o WhatsApp abre para você escolher o contato.'}
        </p>
      </div>
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end">
      <div role="radiogroup" aria-label="Estilo do texto">
        <span className={label}>Estilo do texto</span>
        <div className="grid grid-cols-2 gap-2">
          {([['padrao', 'Padrão'], ['comparativo', 'Mês a mês']] as const).map(([value, text]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={st.messageStyle === value}
              onClick={() => st.setMessageStyle(value)}
              className={`min-h-11 rounded-xl text-sm font-semibold border-2 cursor-pointer ${
                st.messageStyle === value ? 'bg-[#0052cc] border-[#0052cc] text-white' : 'bg-white border-gray-200 text-slate-700'
              }`}
            >
              {text}
            </button>
          ))}
        </div>
      </div>
      {st.messageStyle === 'comparativo' && (
        <div>
          <label htmlFor="mes-inicio" className={label}>1ª mensalidade em</label>
          <select
            id="mes-inicio"
            value={st.startMonth}
            onChange={e => st.setStartMonth(Number(e.target.value))}
            className="w-full sm:w-44 h-11 px-3 rounded-xl border border-gray-300 bg-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#0052cc]/40"
          >
            {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </div>
      )}
    </div>
    {st.messageStyle === 'comparativo' && (
      <p className="text-[11px] text-slate-500 -mt-1">
        Mostra com e sem Parcela Leve{st.canParcelaLeve ? ` (Parcela Leve ${st.parcelaLeveMonths || 3})` : ' (este curso não tem Parcela Leve)'}.
      </p>
    )}

    <div>
      <div className="flex items-center justify-between mb-1.5">
        <label htmlFor="mensagem-candidato" className={label + ' mb-0'}>Mensagem</label>
        {st.messageEdited && (
          <button type="button" onClick={st.resetMessage} className="text-[11px] font-semibold text-[#0052cc] flex items-center gap-1 cursor-pointer">
            <RotateCcw className="w-3 h-3" /> Refazer texto
          </button>
        )}
      </div>
      <textarea
        id="mensagem-candidato"
        value={st.message}
        onChange={e => st.setEditedMessage(e.target.value)}
        rows={14}
        className="w-full px-3.5 py-3 rounded-xl border border-gray-300 bg-[#f7fdf8] text-sm leading-relaxed font-sans focus:outline-none focus:ring-2 focus:ring-[#0052cc]/40"
      />
    </div>
  </section>
);

/** Botões fixos no rodapé: sempre ao alcance do polegar. */
const ActionBar: React.FC<{ st: CoursePriceLookupState }> = ({ st }) => (
  <div className="sticky bottom-0 z-30 -mx-1">
    <div className="px-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-4 bg-gradient-to-t from-[#f6f8fc] via-[#f6f8fc] to-transparent">
      <div className="grid grid-cols-[auto_1fr] gap-2">
        <button
          type="button"
          onClick={st.copyMessage}
          className="h-14 px-5 rounded-2xl bg-white border-2 border-gray-200 text-slate-800 text-sm font-bold flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition cursor-pointer"
        >
          {st.copied ? <Check className="w-5 h-5 text-emerald-600" /> : <Copy className="w-5 h-5" />}
          {st.copied ? 'Copiado!' : 'Copiar'}
        </button>
        <a
          href={st.phoneInvalid ? undefined : st.whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-disabled={st.phoneInvalid || undefined}
          onClick={e => { if (st.phoneInvalid) e.preventDefault(); }}
          className={`h-14 rounded-2xl text-white text-base font-bold flex items-center justify-center gap-2 shadow-md active:scale-[0.98] transition ${
            st.phoneInvalid ? 'bg-slate-400 cursor-not-allowed' : 'bg-[#25D366] hover:bg-[#1ebe5b]'
          }`}
        >
          <WhatsAppIcon />
          <span className="sm:hidden">WhatsApp</span>
          <span className="hidden sm:inline">Enviar no WhatsApp</span>
        </a>
      </div>
    </div>
  </div>
);

const WhatsAppIcon = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
    <path d="M17.47 14.38c-.3-.15-1.75-.86-2.02-.96-.27-.1-.47-.15-.67.15-.2.3-.77.96-.94 1.16-.17.2-.35.22-.64.07-.3-.15-1.25-.46-2.38-1.47-.88-.79-1.47-1.76-1.65-2.05-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.6-.92-2.2-.24-.58-.49-.5-.67-.5h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.7.63.71.23 1.36.2 1.87.12.57-.09 1.75-.72 2-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35M12.05 21.8h-.01a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.9-9.88 2.64 0 5.12 1.03 6.99 2.9a9.82 9.82 0 0 1 2.89 6.99c0 5.45-4.44 9.88-9.89 9.88m8.41-18.3A11.81 11.81 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.89c0 2.1.55 4.14 1.59 5.94L.06 24l6.3-1.65a11.88 11.88 0 0 0 5.68 1.45h.01c6.55 0 11.89-5.34 11.89-11.89 0-3.18-1.24-6.16-3.48-8.41" />
  </svg>
);

export default CoursePriceLookupPage;
