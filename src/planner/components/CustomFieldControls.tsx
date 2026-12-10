import React, { useState } from 'react';
import type { CustomFieldType, CustomFormField } from '../types.ts';
import { BOOLEAN_NO, BOOLEAN_YES, FIELD_TYPES, parseOptions } from '../utils/customFields.ts';

/** Escolha do tipo de um campo do formulário (cadastro da tarefa e "Novo Campo" de uma execução). */
export const FieldTypeSelect: React.FC<{
  value: CustomFieldType;
  onChange: (type: CustomFieldType) => void;
  disabled?: boolean;
  className?: string;
}> = ({ value, onChange, disabled, className }) => (
  <select value={value} onChange={(e) => onChange(e.target.value as CustomFieldType)} disabled={disabled} className={className} aria-label="Tipo do campo">
    {FIELD_TYPES.map((t) => (
      <option key={t.value} value={t.value}>{t.label}</option>
    ))}
  </select>
);

/**
 * Opções de um campo "Lista de opções", separadas por ponto e vírgula.
 * Guarda o texto digitado (para não apagar o ";" enquanto a pessoa escreve) e avisa a lista limpa.
 */
export const FieldOptionsInput: React.FC<{
  options: string[];
  onChange: (options: string[]) => void;
  disabled?: boolean;
  className?: string;
}> = ({ options, onChange, disabled, className }) => {
  const [text, setText] = useState(() => options.join('; '));
  return (
    <input
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseOptions(e.target.value));
      }}
      disabled={disabled}
      placeholder="Opções separadas por ; (ex.: Atendeu; Não atendeu; Caixa postal)"
      aria-label="Opções da lista"
      className={className}
    />
  );
};

const baseInput =
  'w-full text-xs border rounded-lg px-3 py-2 outline-none transition-all';
const enabledInput = 'bg-white text-slate-900 border-gray-300 focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20';
const disabledInput = 'bg-slate-100 text-slate-600 border-slate-200 cursor-not-allowed';

/** Campo do formulário para quem conclui a tarefa, conforme o tipo. Devolve sempre texto (número em texto). */
export const CustomFieldInput: React.FC<{
  field: CustomFormField;
  value: string | number;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
}> = ({ field, value, onChange, disabled, placeholder }) => {
  const cls = `${baseInput} ${disabled ? disabledInput : enabledInput}`;
  const text = value === undefined || value === null ? '' : String(value);

  switch (field.type) {
    case 'boolean':
      return (
        <div className="flex gap-2" role="radiogroup" aria-label={field.label}>
          {[BOOLEAN_YES, BOOLEAN_NO].map((opt) => {
            const active = text === opt;
            return (
              <button
                key={opt}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                onClick={() => onChange(active && !field.required ? '' : opt)}
                className={`flex-1 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                  active
                    ? opt === BOOLEAN_YES
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-slate-700 border-slate-700 text-white'
                    : 'bg-white border-gray-300 text-slate-700 hover:bg-slate-50'
                } ${disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
              >
                {opt}
              </button>
            );
          })}
        </div>
      );
    case 'select': {
      const options = field.options ?? [];
      // Resposta antiga que saiu da lista continua aparecendo.
      const all = text && !options.includes(text) ? [...options, text] : options;
      return (
        <select value={text} onChange={(e) => onChange(e.target.value)} disabled={disabled} required={field.required} aria-label={field.label} className={`${cls} cursor-pointer`}>
          <option value="">Escolha...</option>
          {all.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
      );
    }
    case 'date':
      return <input type="date" value={text} onChange={(e) => onChange(e.target.value)} disabled={disabled} required={field.required} aria-label={field.label} className={cls} />;
    case 'longtext':
      return (
        <textarea
          value={text}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          required={field.required}
          rows={3}
          placeholder={field.placeholder ?? placeholder ?? 'Escreva aqui...'}
          aria-label={field.label}
          className={`${cls} resize-y`}
        />
      );
    case 'number':
      return (
        <input
          type="number"
          min={0}
          onWheel={(e) => (e.target as HTMLInputElement).blur()}
          value={text}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          required={field.required}
          placeholder={field.placeholder ?? '0'}
          aria-label={field.label}
          className={cls}
        />
      );
    default:
      return (
        <input
          type="text"
          value={text}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          required={field.required}
          placeholder={field.placeholder ?? placeholder ?? 'Preencha aqui...'}
          aria-label={field.label}
          className={cls}
        />
      );
  }
};
