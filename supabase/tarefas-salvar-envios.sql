-- =====================================================================
-- R9 Hub · Salvar tarefa do Planejamento (update_task_with_submissions)
--
-- Esta função existia só no Supabase, sem arquivo no projeto (copiada do banco
-- em 09/12/2026). Usada por src/planner/services/taskService.ts.
--
-- Quem salva: quem tem acesso ao site, ou seja, 'active' e "Fora do ranking"
-- ('inactive'). Bloqueado ('rejected') e pendente continuam sem poder salvar.
-- Antes só 'active' salvava, e quem estava "Fora do ranking" recebia
-- "Active profile required" ao salvar uma tarefa.
--
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Pode rodar mais de uma vez.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.update_task_with_submissions(p_task_id uuid, p_payload jsonb, p_submission_changes jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_existing public.tarefas%ROWTYPE;
  v_updated public.tarefas%ROWTYPE;
  v_profile_id text;
  v_profile_role text;
  v_custom jsonb;
  v_submissions jsonb;
  v_changes jsonb;
  v_assignee_ids text[];
  v_total integer;
  v_completed integer;
  v_completed_by_admin integer;
  v_all_admin boolean;
  v_values jsonb := '[]'::jsonb;
  v_field jsonb;
  v_has_value boolean;
  v_value_text text;
  v_sum numeric;
  v_entry record;
BEGIN
  IF jsonb_typeof(COALESCE(p_submission_changes, '{}'::jsonb)) <> 'object' THEN
    RAISE EXCEPTION 'p_submission_changes must be a JSON object' USING ERRCODE = '22023';
  END IF;

  SELECT id, role
    INTO v_profile_id, v_profile_role
  FROM public.profiles
  WHERE lower(email) = lower(auth.jwt()->>'email')
    AND COALESCE(status, 'active') IN ('active', 'inactive')
  LIMIT 1;

  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'Active profile required' USING ERRCODE = '42501';
  END IF;

  v_changes := COALESCE(p_submission_changes, '{}'::jsonb);
  IF v_profile_role <> 'admin' AND EXISTS (
    SELECT 1 FROM jsonb_object_keys(v_changes) AS changed(user_id)
    WHERE changed.user_id <> v_profile_id
  ) THEN
    RAISE EXCEPTION 'Users may only update their own submission' USING ERRCODE = '42501';
  END IF;

  SELECT *
    INTO v_existing
  FROM public.tarefas
  WHERE id = p_task_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task not found or not accessible' USING ERRCODE = '42501';
  END IF;

  v_updated := jsonb_populate_record(v_existing, COALESCE(p_payload, '{}'::jsonb));
  v_custom := COALESCE(v_existing.campos_customizados, '{}'::jsonb)
    || COALESCE(p_payload->'campos_customizados', '{}'::jsonb);
  v_submissions := COALESCE(v_existing.campos_customizados->'userSubmissions', '{}'::jsonb);

  FOR v_entry IN SELECT key, value FROM jsonb_each(v_changes)
  LOOP
    IF v_entry.value = 'null'::jsonb THEN
      v_submissions := v_submissions - v_entry.key;
    ELSE
      v_submissions := jsonb_set(v_submissions, ARRAY[v_entry.key], v_entry.value, true);
    END IF;
  END LOOP;

  v_custom := jsonb_set(v_custom, '{userSubmissions}', v_submissions, true);

  IF v_changes <> '{}'::jsonb THEN
    IF jsonb_typeof(v_custom->'assigneeIds') = 'array'
       AND jsonb_array_length(v_custom->'assigneeIds') > 0 THEN
      SELECT array_agg(value)
        INTO v_assignee_ids
      FROM jsonb_array_elements_text(v_custom->'assigneeIds') AS ids(value);
    ELSIF v_updated.responsavel_id IS NOT NULL THEN
      v_assignee_ids := ARRAY[v_updated.responsavel_id];
    ELSE
      SELECT array_agg(user_id)
        INTO v_assignee_ids
      FROM jsonb_object_keys(v_changes) AS changed(user_id);
    END IF;

    SELECT count(*),
           count(*) FILTER (WHERE COALESCE(v_submissions->(assignee_id)->>'completed', 'false') = 'true'),
           count(*) FILTER (
             WHERE COALESCE(v_submissions->(assignee_id)->>'completed', 'false') = 'true'
               AND (
                 COALESCE(v_submissions->(assignee_id)->>'completedByAdmin', 'false') = 'true'
                 OR COALESCE(v_submissions->(assignee_id)->>'completed_by_admin', 'false') = 'true'
                 OR COALESCE(v_submissions->(assignee_id)->>'finalizada_por_admin', 'false') = 'true'
               )
           )
      INTO v_total, v_completed, v_completed_by_admin
    FROM unnest(COALESCE(v_assignee_ids, ARRAY[]::text[])) AS assigned(assignee_id);

    IF v_total > 0 THEN
      v_updated.status := CASE
        WHEN v_completed = v_total THEN 'concluida'
        WHEN v_completed > 0 THEN 'em_andamento'
        ELSE 'pendente'
      END;
      v_all_admin := v_completed = v_total AND v_completed_by_admin = v_total;
      v_custom := jsonb_set(v_custom, '{completed_by_admin}', to_jsonb(v_all_admin), true);
      v_custom := jsonb_set(v_custom, '{completedByAdmin}', to_jsonb(v_all_admin), true);
      v_custom := jsonb_set(v_custom, '{finalizada_por_admin}', to_jsonb(v_all_admin), true);

      IF jsonb_typeof(v_custom->'fields') = 'array' THEN
        FOR v_field IN SELECT value FROM jsonb_array_elements(v_custom->'fields')
        LOOP
          SELECT EXISTS (
            SELECT 1
            FROM jsonb_each(v_submissions) AS submission(user_id, body)
            WHERE COALESCE(submission.body->'values'->>(v_field->>'id'), '') <> ''
          ) INTO v_has_value;

          IF NOT v_has_value THEN
            CONTINUE;
          END IF;

          IF v_field->>'type' = 'number' THEN
            SELECT COALESCE(SUM(
              CASE
                WHEN COALESCE(submission.body->'values'->>(v_field->>'id'), '') ~ '^-?[0-9]+([.,][0-9]+)?$'
                THEN replace(submission.body->'values'->>(v_field->>'id'), ',', '.')::numeric
                ELSE 0
              END
            ), 0)
            INTO v_sum
            FROM jsonb_each(v_submissions) AS submission(user_id, body)
            WHERE COALESCE(submission.body->'values'->>(v_field->>'id'), '') <> '';
            v_values := v_values || jsonb_build_array(jsonb_build_object('fieldId', v_field->>'id', 'value', v_sum));
          ELSE
            SELECT submission.body->'values'->>(v_field->>'id')
              INTO v_value_text
            FROM jsonb_each(v_submissions) AS submission(user_id, body)
            WHERE COALESCE(submission.body->'values'->>(v_field->>'id'), '') <> ''
            ORDER BY submission.user_id DESC
            LIMIT 1;
            v_values := v_values || jsonb_build_array(jsonb_build_object('fieldId', v_field->>'id', 'value', v_value_text));
          END IF;
        END LOOP;
        v_custom := jsonb_set(v_custom, '{values}', v_values, true);
      END IF;
    END IF;
  END IF;

  UPDATE public.tarefas AS task
  SET titulo = v_updated.titulo,
      descricao = v_updated.descricao,
      status = v_updated.status,
      prioridade = v_updated.prioridade,
      recorrencia = v_updated.recorrencia,
      bucket = v_updated.bucket,
      tags = v_updated.tags,
      responsavel_id = v_updated.responsavel_id,
      data_inicio = v_updated.data_inicio,
      data_fim = v_updated.data_fim,
      data_agendada = v_updated.data_agendada,
      campos_customizados = v_custom,
      comentarios = v_updated.comentarios
  WHERE task.id = p_task_id
  RETURNING task.* INTO v_updated;

  RETURN to_jsonb(v_updated);
END;
$function$;
