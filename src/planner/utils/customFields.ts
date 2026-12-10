import type { CustomFieldType, CustomFormField } from '../types.ts';

/**
 * Tipos de campo do formulário de uma tarefa. As respostas ficam gravadas como texto
 * (número só no tipo "Número"): Sim/Não vira "Sim" ou "Não", data vira aaaa-mm-dd.
 */
export const FIELD_TYPES: { value: CustomFieldType; label: string }[] = [
  { value: 'number', label: 'Número' },
  { value: 'text', label: 'Texto curto' },
  { value: 'longtext', label: 'Texto longo' },
  { value: 'boolean', label: 'Sim/Não' },
  { value: 'select', label: 'Lista de opções' },
  { value: 'date', label: 'Data' },
];

export const BOOLEAN_YES = 'Sim';
export const BOOLEAN_NO = 'Não';

/** Opções digitadas ("A; B; C" ou uma por linha) → lista sem vazios e sem repetidos. */
export function parseOptions(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(/[;\n]/)
    .map((o) => o.trim())
    .filter((o) => {
      const key = o.toLocaleLowerCase('pt-BR');
      if (!o || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** Problema na definição de um campo (antes de gravar a tarefa), ou null. */
export function fieldDefinitionProblem(field: Pick<CustomFormField, 'label' | 'type' | 'options'>): string | null {
  const label = field.label.trim();
  if (!label) return 'Todo campo do formulário precisa de um nome.';
  if (field.type === 'select' && (field.options?.length ?? 0) < 2) {
    return `O campo "${label}" é uma lista: escreva pelo menos duas opções, separadas por ponto e vírgula.`;
  }
  return null;
}

/** Ao trocar o tipo: guarda as opções só na lista. */
export function withType(field: CustomFormField, type: CustomFieldType): CustomFormField {
  const { options, ...rest } = field;
  return type === 'select' ? { ...rest, type, options: options ?? [] } : { ...rest, type };
}

/** Resposta para exibir (data em dd/mm/aaaa; o resto como foi gravado). */
export function formatFieldValue(field: Pick<CustomFormField, 'type'> | undefined, value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  const text = String(value);
  if (field?.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(text)) return text.split('-').reverse().join('/');
  if (field?.type === 'number' && typeof value === 'number') return value.toLocaleString('pt-BR');
  return text;
}
