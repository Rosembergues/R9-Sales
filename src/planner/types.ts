export type UserRole = 'admin' | 'member';

/** Nome de uma prioridade do cadastro (tarefas_prioridades; ver planner/utils/priorities.ts). */
export type Priority = string;

export type Recurrence = 'Nenhuma' | 'Segunda a Sexta' | 'Diariamente' | 'Semanalmente' | 'Mensalmente' | 'Personalizado';

export type TaskStatus = 'pendente' | 'em_andamento' | 'concluida';

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatarColor: string;
  initials: string;
  color?: string; // alias opcional para avatarColor
  avatar?: string; // alias opcional para initials
}

export interface TaskComment {
  id: string;
  authorId: string;
  authorName: string;
  authorInitials: string;
  authorColor: string;
  text: string;
  createdAt: string;
}

/** Tipos de campo do formulário de uma tarefa (rótulos em planner/utils/customFields.ts). */
export type CustomFieldType = 'number' | 'text' | 'longtext' | 'boolean' | 'select' | 'date';

export interface CustomFormField {
  id: string;
  label: string; // Ex: "Número de ligações totais"
  type: CustomFieldType;
  required: boolean;
  placeholder?: string;
  /** Só no tipo "Lista de opções": as escolhas possíveis. */
  options?: string[];
}

export interface CustomFieldValue {
  fieldId: string;
  value: string | number;
}

export interface UserTaskSubmission {
  userId: string;
  userName?: string;
  completed: boolean;
  completedAt?: string;
  observacao?: string; // Observação individual opcional sobre a parte do responsável
  observation?: string; // alias opcional
  values: Record<string, string | number>; // fieldId -> value
  completedByAdmin?: boolean; // Sinaliza se esta submissão/parte foi concluída por um Administrador
  completed_by_admin?: boolean; // Alias compatível com Supabase
  finalizada_por_admin?: boolean; // Alias em português
}

export interface TagBucket {
  id: string;
  nome: string;
  cor?: string;
  color?: string; // alias direto para a coluna 'color' do Supabase
  descricao?: string;
  description?: string; // alias direto para a coluna 'description' do Supabase
  created_at?: string;
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  priority: Priority;
  recurrence: Recurrence;
  recurrenceDays?: string[]; // Ex: ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab', 'Dom']
  tags: string[];
  assignedTo?: string | null; // TeamMember ID principal/legado
  assignedToIds?: string[]; // Múltiplos responsáveis designados
  bucket: string; // ex: 'Financeiro', 'Operacional', 'Tecnologia', 'Marketing', 'Estratégico'
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  scheduledDate?: string | null; // aaaa-mm-dd do dia marcado, ou null se está na fila sem data
  recurrenceSeriesId?: string; // Identificador estável da série de recorrência
  status: TaskStatus;
  comments: TaskComment[];
  customFields?: CustomFormField[]; // Campos dinâmicos configurados pelo admin
  customFieldValues?: CustomFieldValue[]; // Valores preenchidos legado/unificado
  userSubmissions?: Record<string, UserTaskSubmission>; // Submissão individual de cada usuário responsável
  completedByAdmin?: boolean; // Sinaliza se a tarefa foi finalizada por um Administrador
  completed_by_admin?: boolean; // Alias para compatibilidade direta com payloads do Supabase
  finalizada_por_admin?: boolean; // Alias alternativo em português
  /** Cadastro (tarefas_modelo) ao qual esta execução pertence. */
  modeloId?: string;
  /** Data em que a regra de repetição previu esta execução (pode diferir de scheduledDate se foi movida). */
  plannedDate?: string | null;
}

/** Cadastro de uma tarefa: o que é, quem faz e quando se repete. Cada dia em que roda é uma execução (Task). */
export interface TaskModel {
  id: string;
  title: string;
  description: string;
  priority: Priority;
  bucket: string;
  tags: string[];
  assigneeIds: string[];
  fields: CustomFormField[];
  recurrence: Recurrence;
  recurrenceDays: string[];
  /** Avulsa: a data (null = fila). Recorrente: início e âncora (dia da semana / dia do mês). */
  startDate: string | null;
  endDate: string | null;
  active: boolean;
  createdBy: string | null;
  createdAt?: string;
  updatedAt?: string;
}

/** Usuário logado como o Planejamento recebe (sessão do Supabase Auth). */
export interface PlannerAuthUser {
  id?: string;
  email?: string;
  user_metadata?: { full_name?: string; nome?: string; name?: string };
}

/** Aviso de mudança numa tarefa, enviado entre abas/pessoas pelo canal de tempo real. */
export interface TaskMutationEvent {
  payload?: {
    action: 'created' | 'updated' | 'deleted' | 'form_submitted';
    taskId?: string;
    task?: Task | null;
    timestamp?: number;
  };
}
