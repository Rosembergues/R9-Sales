-- =====================================================================
-- R9 Hub · Bloquear alguém tira a pessoa do Planejamento
--
-- Quando um admin bloqueia o acesso (profiles.status → 'rejected') ou exclui
-- o perfil, a pessoa sai de todas as tarefas:
--   · cadastro (tarefas_modelo.responsaveis_ids), o que já atualiza as
--     execuções futuras pendentes;
--   · todas as execuções (tarefas): responsável principal, lista de
--     responsáveis e, nas não concluídas, a parte dela (userSubmissions).
--     Nas concluídas, o que ela preencheu fica guardado como histórico,
--     mas ela deixa de aparecer como responsável.
--
-- Antes, a pessoa sumia da equipe mas o ID continuava nas tarefas e aparecia
-- como "Usuário 6", sem como tirar.
--
-- No fim, limpa quem já está bloqueado hoje.
-- Se a pessoa for desbloqueada depois, ela NÃO volta para as tarefas sozinha.
--
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Pode rodar mais de uma vez.
-- Pré-requisito: supabase/tarefas-modelo.sql.
-- =====================================================================

create or replace function public.remover_usuario_das_tarefas(p_uid text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if p_uid is null or p_uid = '' then
    return;
  end if;

  -- 1. Cadastro (o gatilho do cadastro repassa para as execuções futuras pendentes)
  update public.tarefas_modelo
  set responsaveis_ids = array_remove(responsaveis_ids, p_uid)
  where p_uid = any(responsaveis_ids);

  -- 2. Todas as execuções (passado e concluídas também). r9.sync libera a proteção de edição.
  perform set_config('r9.sync', 'on', true);

  update public.tarefas t
  set campos_customizados =
        coalesce(t.campos_customizados, '{}'::jsonb)
        || jsonb_build_object('assigneeIds', x.ids)
        || case
             when coalesce(t.status, 'pendente') <> 'concluida'
                  and jsonb_typeof(t.campos_customizados->'userSubmissions') = 'object'
             then jsonb_build_object('userSubmissions', (t.campos_customizados->'userSubmissions') - p_uid)
             else '{}'::jsonb
           end,
      responsavel_id = x.ids->>0
  from (
    select t2.id,
           coalesce((
             select jsonb_agg(e order by ord)
             from jsonb_array_elements(
                    case when jsonb_typeof(t2.campos_customizados->'assigneeIds') = 'array'
                         then t2.campos_customizados->'assigneeIds' else '[]'::jsonb end
                  ) with ordinality as a(e, ord)
             where e #>> '{}' <> p_uid
           ), '[]'::jsonb) as ids
    from public.tarefas t2
    where t2.responsavel_id = p_uid
       or (jsonb_typeof(t2.campos_customizados->'assigneeIds') = 'array'
           and t2.campos_customizados->'assigneeIds' @> to_jsonb(array[p_uid]))
  ) x
  where t.id = x.id;

  perform set_config('r9.sync', 'off', true);
end;
$$;

-- Só os gatilhos abaixo (e o SQL Editor) chamam esta rotina.
revoke all on function public.remover_usuario_das_tarefas(text) from public, anon, authenticated;

-- Bloqueio de acesso
create or replace function public.profiles_bloqueio_remove_tarefas()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.status = 'rejected' and old.status is distinct from 'rejected' then
    perform public.remover_usuario_das_tarefas(new.id::text);
  end if;
  return null;
end;
$$;

drop trigger if exists profiles_bloqueio_remove_tarefas on public.profiles;
create trigger profiles_bloqueio_remove_tarefas
  after update of status on public.profiles
  for each row execute function public.profiles_bloqueio_remove_tarefas();

-- Exclusão do perfil
create or replace function public.profiles_exclusao_remove_tarefas()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.remover_usuario_das_tarefas(old.id::text);
  return null;
end;
$$;

drop trigger if exists profiles_exclusao_remove_tarefas on public.profiles;
create trigger profiles_exclusao_remove_tarefas
  after delete on public.profiles
  for each row execute function public.profiles_exclusao_remove_tarefas();

-- Limpeza de quem já está bloqueado
do $$
declare
  r record;
begin
  for r in select id::text as id from public.profiles where status = 'rejected' loop
    perform public.remover_usuario_das_tarefas(r.id);
  end loop;
end $$;

-- Conferência: deve voltar 0 linhas
select t.id, t.titulo, t.data_prevista
from public.tarefas t
join public.profiles p on p.status = 'rejected'
where t.responsavel_id = p.id::text
   or t.campos_customizados->'assigneeIds' @> to_jsonb(array[p.id::text]);
