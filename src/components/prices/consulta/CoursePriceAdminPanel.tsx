import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, FileSpreadsheet, Loader2, Pencil, Upload } from 'lucide-react';
import { DEFAULT_MESSAGE_TEMPLATE, INGRESS_TYPES, PARCELA_LEVE_ENTRY, TEMPLATE_VARIABLES, formatBRL } from '../../../lib/coursePrices';
import { useDropZone } from '../../common/useDropZone';
import type { CoursePriceLookupState } from './useCoursePriceLookup';
import { tableName } from './CoursePriceLookupPage';

/** Atualização da tabela (upload do .xlsx), modelo do texto e valor da Parcela Leve. Só admin. */
export const CoursePriceAdminPanel: React.FC<{ st: CoursePriceLookupState }> = ({ st }) => (
  <div className="space-y-3">
    <TableUpload st={st} />
    <TemplateEditor st={st} />
    <ParcelaLeveEditor st={st} />
  </div>
);

/** Valor das primeiras mensalidades na Parcela Leve (definido pela companhia; já mudou antes). */
const ParcelaLeveEditor: React.FC<{ st: CoursePriceLookupState }> = ({ st }) => {
  const editing = st.entryDraft !== null;
  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Valor da Parcela Leve</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Quanto o aluno paga nas primeiras mensalidades. A diferença é diluída nas seguintes. Vale no site e no bot do WhatsApp.
          </p>
        </div>
        {!editing && (
          <button type="button" onClick={st.startEditEntry} className="h-10 px-3 rounded-xl border border-gray-200 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer">
            <Pencil className="w-3.5 h-3.5" /> Editar
          </button>
        )}
      </div>
      {editing ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Valor (R$)</span>
            <input
              value={st.entryDraft ?? ''}
              onChange={e => st.setEntryDraft(e.target.value)}
              inputMode="decimal"
              aria-label="Valor da Parcela Leve"
              className={`h-11 w-32 px-3 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-[#0052cc]/40 ${st.entryDraftInvalid ? 'border-red-400' : 'border-gray-300'}`}
            />
          </label>
          <button
            type="button"
            onClick={st.commitEntry}
            disabled={st.savingEntry || st.entryDraftInvalid}
            className="h-11 px-4 rounded-xl bg-[#0052cc] hover:bg-[#00478f] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            {st.savingEntry && <Loader2 className="w-4 h-4 animate-spin" />} Salvar valor
          </button>
          <button type="button" onClick={() => st.setEntryDraft(String(PARCELA_LEVE_ENTRY))} className="h-11 px-4 rounded-xl border border-gray-200 text-xs font-semibold text-slate-600 cursor-pointer">
            Restaurar padrão ({formatBRL(PARCELA_LEVE_ENTRY)})
          </button>
          <button type="button" onClick={st.cancelEditEntry} className="h-11 px-4 rounded-xl text-xs font-semibold text-slate-500 cursor-pointer">
            Cancelar
          </button>
          {st.entryDraftInvalid && <p className="basis-full text-xs text-red-600">Digite um valor maior que zero (ex.: 79 ou 89,90).</p>}
        </div>
      ) : (
        <p className="text-lg font-black text-slate-900">{formatBRL(st.parcelaLeveEntry)}</p>
      )}
      {st.entryMessage && <p className="text-xs text-slate-600">{st.entryMessage}</p>}
    </section>
  );
};

const TableUpload: React.FC<{ st: CoursePriceLookupState }> = ({ st }) => {
  const { dragging, zoneProps, inputProps } = useDropZone({
    accept: '.xlsx,.xls,.csv',
    disabled: st.parsing || st.publishing,
    onFiles: files => { if (files[0]) st.readFile(files[0]); },
  });
  const p = st.parsed;
  const summary = p
    ? {
      courses: new Set(p.offers.map(o => o.courseName)).size,
      byIngress: INGRESS_TYPES.map(t => ({ label: t.label, n: p.offers.filter(o => o.ingress === t.key).length })),
      modalities: Array.from(new Set(p.offers.map(o => o.modality))).sort(),
      areaCampuses: new Set((p.areaOffers ?? []).map(o => o.campus)).size,
    }
    : null;

  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-4 space-y-3">
      <div>
        <h3 className="text-sm font-bold text-slate-900">Atualizar tabela de preços</h3>
        <p className="text-xs text-slate-500 mt-0.5">
          Envie a planilha TD (.xlsx), pode ser a do Brasil todo. Ela é lida aqui no navegador e só as unidades da área ficam:
          Taquara na tela e no bot do R9, todas no bot das unidades. Ao publicar, vale na hora para toda a equipe.
        </p>
      </div>

      <div
        {...zoneProps}
        className={`rounded-xl border-2 border-dashed p-5 text-center cursor-pointer transition-colors ${
          dragging ? 'border-[#0052cc] bg-blue-50' : 'border-gray-300 hover:border-[#0052cc]/60 hover:bg-slate-50'
        }`}
      >
        <input {...inputProps} />
        {st.parsing ? (
          <p className="text-xs text-slate-500 flex items-center justify-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Lendo a planilha...{st.parseProgress > 0 && ` ${Math.round(st.parseProgress * 100)}%`}</p>
        ) : (
          <>
            <Upload className="w-5 h-5 text-slate-400 mx-auto" />
            <p className="text-xs font-semibold text-slate-700 mt-1.5">Toque para escolher ou arraste a planilha aqui</p>
          </>
        )}
      </div>

      {st.importError && (
        <p className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" /> {st.importError}
        </p>
      )}
      {st.importSuccess && (
        <p className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {st.importSuccess}
        </p>
      )}

      {p && summary && (
        <div className="rounded-xl border border-gray-200 p-3 space-y-2.5">
          <p className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" /> {p.fileName}
          </p>
          {p.errors.map(e => (
            <p key={e} className="text-xs text-red-700 flex gap-1.5"><AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {e}</p>
          ))}
          {p.warnings.map(w => (
            <p key={w} className="text-xs text-amber-700 flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {w}</p>
          ))}
          {!p.errors.length && (
            <ul className="text-xs text-slate-600 space-y-0.5">
              <li><b>{p.sourceRows}</b> linhas das unidades da área → <b>{p.offers.length}</b> ofertas de Taquara, <b>{summary.courses}</b> cursos</li>
              {p.areaOffers && <li>Bot das unidades: <b>{p.areaOffers.length}</b> ofertas em <b>{summary.areaCampuses}</b> campus/polos</li>}
              <li>Modalidades: {summary.modalities.join(', ')}</li>
              <li>Por ingresso: {summary.byIngress.map(i => `${i.label} ${i.n}`).join(' · ')}</li>
              {st.table && <li className="text-slate-400">Tabela atual: {st.table.offer_count} ofertas ({tableName(st.table)})</li>}
            </ul>
          )}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={st.publish}
              disabled={!!p.errors.length || !p.offers.length || st.publishing}
              className="h-11 px-4 rounded-xl bg-[#0052cc] hover:bg-[#00478f] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {st.publishing && <Loader2 className="w-4 h-4 animate-spin" />} Publicar tabela
            </button>
            <button type="button" onClick={st.discardParsed} className="h-11 px-4 rounded-xl border border-gray-200 text-xs font-semibold text-slate-600 cursor-pointer">
              Cancelar
            </button>
          </div>
        </div>
      )}
    </section>
  );
};

const TemplateEditor: React.FC<{ st: CoursePriceLookupState }> = ({ st }) => {
  const editing = st.templateDraft !== null;
  const insertVariable = (name: string) => {
    const el = document.getElementById('modelo-texto') as HTMLTextAreaElement | null;
    const draft = st.templateDraft ?? '';
    const token = `{${name}}`;
    if (!el) { st.setTemplateDraft(draft + token); return; }
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;
    st.setTemplateDraft(draft.slice(0, start) + token + draft.slice(end));
    window.setTimeout(() => { el.focus(); el.setSelectionRange(start + token.length, start + token.length); }, 0);
  };

  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Modelo do texto</h3>
          <p className="text-xs text-slate-500 mt-0.5">Vale para toda a equipe. Linha com variável vazia some sozinha.</p>
        </div>
        {!editing && (
          <button type="button" onClick={st.startEditTemplate} className="h-10 px-3 rounded-xl border border-gray-200 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer">
            <Pencil className="w-3.5 h-3.5" /> Editar
          </button>
        )}
      </div>

      {editing ? (
        <>
          <textarea
            id="modelo-texto"
            value={st.templateDraft ?? ''}
            onChange={e => st.setTemplateDraft(e.target.value)}
            rows={16}
            className="w-full px-3.5 py-3 rounded-xl border border-gray-300 text-sm font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#0052cc]/40"
          />
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Inserir variável</p>
            <div className="flex flex-wrap gap-1.5">
              {TEMPLATE_VARIABLES.map(v => (
                <button
                  key={v.name}
                  type="button"
                  title={v.help}
                  onClick={() => insertVariable(v.name)}
                  className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-blue-100 text-[11px] font-mono text-slate-700 cursor-pointer"
                >
                  {`{${v.name}}`}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={st.commitTemplate}
              disabled={st.savingTemplate}
              className="h-11 px-4 rounded-xl bg-[#0052cc] hover:bg-[#00478f] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {st.savingTemplate && <Loader2 className="w-4 h-4 animate-spin" />} Salvar modelo
            </button>
            <button type="button" onClick={() => st.setTemplateDraft(DEFAULT_MESSAGE_TEMPLATE)} className="h-11 px-4 rounded-xl border border-gray-200 text-xs font-semibold text-slate-600 cursor-pointer">
              Restaurar padrão
            </button>
            <button type="button" onClick={st.cancelEditTemplate} className="h-11 px-4 rounded-xl text-xs font-semibold text-slate-500 cursor-pointer">
              Cancelar
            </button>
          </div>
        </>
      ) : (
        <pre className="whitespace-pre-wrap text-xs text-slate-600 bg-slate-50 rounded-xl p-3 max-h-48 overflow-y-auto font-mono">{st.template}</pre>
      )}
      {st.templateMessage && <p className="text-xs text-slate-600">{st.templateMessage}</p>}
    </section>
  );
};
