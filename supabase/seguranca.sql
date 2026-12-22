-- =====================================================================
-- R9 Hub · Reforço de segurança do banco
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Pode rodar mais de uma vez.
-- Rode DEPOIS de todos os outros (passo 31). Não apaga nem altera nenhum dado.
--
-- As regras de acesso (RLS) já impedem quem não está autorizado de ler os dados.
-- Este arquivo acrescenta uma segunda barreira, para um descuido futuro numa regra
-- não abrir a tabela inteira:
--   1. visitante sem login (anon) perde a permissão nas tabelas;
--   2. visitante só executa as funções da importação diária e do bot;
--   3. gerar tarefas exige acesso autorizado e tem limite de dias;
--   4. cadastro novo ignora a função (role) enviada pelo navegador;
--   5. consultor não troca o próprio nome, e-mail ou meta no cadastro;
--   6. Planejamento reconhece a pessoa pelo id da conta, não pelo e-mail;
--   7. tabelas antigas hub_*: só admin altera;
--   8. bot: chaves e textos com formato e tamanho limitados;
--   9. remove a função que revelava se um e-mail tem conta.
-- =====================================================================

begin;

-- 1. Tabelas: nada para quem não fez login ---------------------------------
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke truncate, references, trigger on tables from authenticated;

-- 2. Funções ---------------------------------------------------------------
do $$
declare
  f record;
  tinha_auth boolean;
  tinha_service boolean;
begin
  for f in
    select p.oid, p.oid::regprocedure as assinatura, p.proname, p.prorettype = 'trigger'::regtype as gatilho
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    tinha_auth := has_function_privilege('authenticated', f.oid, 'execute');
    tinha_service := has_function_privilege('service_role', f.oid, 'execute');
    execute format('revoke execute on function %s from public, anon, authenticated', f.assinatura);
    if tinha_service then
      execute format('grant execute on function %s to service_role', f.assinatura);
    end if;
    -- Função de gatilho roda sozinha: ninguém precisa poder chamá-la pela internet.
    if tinha_auth and not f.gatilho and f.proname <> 'base_nome_do_perfil' then
      execute format('grant execute on function %s to authenticated', f.assinatura);
    end if;
    if f.proname in (
      -- importação diária (exige o token)
      'ingest_funnel_snapshot', 'ingest_report_detail', 'ingest_unit_ranking',
      -- bot de WhatsApp
      'bot_course_price_data', 'bot_course_price_data_area', 'bot_first_today', 'bot_pending_get', 'bot_pending_set'
    ) then
      execute format('grant execute on function %s to anon', f.assinatura);
    end if;
  end loop;
end $$;
alter default privileges in schema public revoke execute on functions from anon;
alter default privileges revoke execute on functions from public;

-- search_path fixo: ninguém troca uma função interna por outra de mesmo nome.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as assinatura from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
       and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('alter function %s set search_path = public', f.assinatura);
  end loop;
end $$;

-- 3. Gerador de tarefas ----------------------------------------------------
-- Conta ainda não aprovada podia chamar, e com qualquer número de dias (encheria o banco).
-- A rotina que já existia vira interna; a que o site chama confere antes.
do $$
begin
  if to_regprocedure('public.gerar_execucoes_tarefas_interna(uuid, integer)') is null then
    alter function public.gerar_execucoes_tarefas(uuid, integer) rename to gerar_execucoes_tarefas_interna;
  end if;
end $$;
revoke all on function public.gerar_execucoes_tarefas_interna(uuid, integer) from public, anon, authenticated;

create or replace function public.gerar_execucoes_tarefas(p_modelo uuid default null, p_dias integer default 56)
returns integer
language plpgsql security definer set search_path = public
as $$
begin
  -- Rotina agendada e SQL Editor não têm auth.uid(): passam direto.
  if auth.uid() is not null and not public.is_approved_user() then
    raise exception 'Só usuários autorizados geram tarefas.' using errcode = '42501';
  end if;
  return public.gerar_execucoes_tarefas_interna(p_modelo, least(greatest(coalesce(p_dias, 56), 0), 120));
end;
$$;
revoke all on function public.gerar_execucoes_tarefas(uuid, integer) from public, anon;
grant execute on function public.gerar_execucoes_tarefas(uuid, integer) to authenticated;

-- 4. Cadastro novo ---------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  -- A função (role) nunca vem do navegador: todo mundo entra como consultor, aguardando autorização.
  insert into public.profiles (id, name, email, role, avatar_url)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data->>'name'), ''), split_part(new.email, '@', 1)), 120),
    new.email, 'seller', ''
  );
  return new;
end;
$$;

-- 5. Dados do próprio cadastro ---------------------------------------------
create or replace function public.protect_profile_identity()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin_user()
     and (new.id, new.name, new.email, new.target_monthly, new.created_at)
         is distinct from (old.id, old.name, old.email, old.target_monthly, old.created_at) then
    raise exception 'Apenas administradores podem mudar nome, e-mail ou meta de um usuário' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.protect_profile_identity() from public, anon, authenticated;
drop trigger if exists protect_profile_identity on public.profiles;
create trigger protect_profile_identity before update on public.profiles
  for each row execute function public.protect_profile_identity();

-- 6. Planejamento: regra pelo id da conta ----------------------------------
-- (as quatro primeiras só existem em banco montado do zero pelo schema.sql: liberavam para qualquer conta)
drop policy if exists "Authenticated users can read tarefas" on public.tarefas;
drop policy if exists "Authenticated users can insert tarefas" on public.tarefas;
drop policy if exists "Authenticated users can update tarefas" on public.tarefas;
drop policy if exists "Authenticated users can delete tarefas" on public.tarefas;
drop policy if exists planner_tasks_read_authenticated on public.tarefas;
create policy planner_tasks_read_authenticated on public.tarefas for select to authenticated
  using ((select public.is_approved_user()));
drop policy if exists planner_tasks_insert_authenticated on public.tarefas;
create policy planner_tasks_insert_authenticated on public.tarefas for insert to authenticated
  with check ((select public.is_approved_user()));
drop policy if exists planner_tasks_delete_admin on public.tarefas;
create policy planner_tasks_delete_admin on public.tarefas for delete to authenticated
  using ((select public.is_admin_user()));
drop policy if exists planner_tasks_update_admin_or_assignee on public.tarefas;
create policy planner_tasks_update_admin_or_assignee on public.tarefas for update to authenticated
  using ((select public.is_admin_user()) or responsavel_id = (select auth.uid())::text
         or coalesce(campos_customizados->'assigneeIds', '[]'::jsonb) ? (select auth.uid())::text)
  with check ((select public.is_admin_user()) or responsavel_id = (select auth.uid())::text
         or coalesce(campos_customizados->'assigneeIds', '[]'::jsonb) ? (select auth.uid())::text);

do $$
begin
  if to_regclass('public.tags_bucket') is not null then
    drop policy if exists planner_tags_admin_manage on public.tags_bucket;
    create policy planner_tags_admin_manage on public.tags_bucket for all to authenticated
      using ((select public.is_admin_user())) with check ((select public.is_admin_user()));
  end if;
  if to_regclass('public.templates_acao') is not null then
    drop policy if exists planner_templates_admin_manage on public.templates_acao;
    create policy planner_templates_admin_manage on public.templates_acao for all to authenticated
      using ((select public.is_admin_user())) with check ((select public.is_admin_user()));
  end if;
  if to_regclass('public.respostas_formulario') is not null then
    drop policy if exists planner_forms_read_authenticated on public.respostas_formulario;
    create policy planner_forms_read_authenticated on public.respostas_formulario for select to authenticated
      using ((select public.is_approved_user()));
    drop policy if exists planner_forms_insert_self_or_admin on public.respostas_formulario;
    create policy planner_forms_insert_self_or_admin on public.respostas_formulario for insert to authenticated
      with check ((select public.is_admin_user()) or respondido_por = (select auth.uid())::text);
    drop policy if exists planner_forms_update_self_or_admin on public.respostas_formulario;
    create policy planner_forms_update_self_or_admin on public.respostas_formulario for update to authenticated
      using ((select public.is_admin_user()) or respondido_por = (select auth.uid())::text)
      with check ((select public.is_admin_user()) or respondido_por = (select auth.uid())::text);
    drop policy if exists planner_forms_delete_admin on public.respostas_formulario;
    create policy planner_forms_delete_admin on public.respostas_formulario for delete to authenticated
      using ((select public.is_admin_user()));
  end if;

  -- 7. Tabelas antigas do hub: a regra "Admin gerencia" valia para qualquer conta
  if to_regclass('public.hub_systems') is not null then
    drop policy if exists "Admin gerencia sistemas" on public.hub_systems;
    create policy "Admin gerencia sistemas" on public.hub_systems for all to authenticated
      using ((select public.is_admin_user())) with check ((select public.is_admin_user()));
  end if;
  if to_regclass('public.hub_banners') is not null then
    drop policy if exists "Admin gerencia banners" on public.hub_banners;
    create policy "Admin gerencia banners" on public.hub_banners for all to authenticated
      using ((select public.is_admin_user())) with check ((select public.is_admin_user()));
  end if;
  if to_regclass('public.hub_announcements') is not null then
    drop policy if exists "Admin gerencia avisos" on public.hub_announcements;
    create policy "Admin gerencia avisos" on public.hub_announcements for all to authenticated
      using ((select public.is_admin_user())) with check ((select public.is_admin_user()));
  end if;
end $$;

-- 8. Bot de WhatsApp -------------------------------------------------------
-- As funções aceitam a chave pública: só chave no formato do bot (código de 64 letras/números)
-- e com teto de linhas, para ninguém encher o banco por elas.
create or replace function public.bot_pending_set(p_key text, p_state text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' or length(p_state) > 300 then
    raise exception 'chave ou texto inválido' using errcode = '22023';
  end if;
  -- Apaga a espera deste número e as esquecidas há mais de 1 dia.
  delete from public.bot_pending_inputs where key = p_key or created_at < now() - interval '1 day';
  if p_state is not null and (select count(*) from public.bot_pending_inputs) < 5000 then
    insert into public.bot_pending_inputs (key, state) values (p_key, p_state);
  end if;
end;
$$;

create or replace function public.bot_first_today(p_key text)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_prev date;
begin
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' then
    raise exception 'chave inválida' using errcode = '22023';
  end if;
  select day into v_prev from public.bot_daily_seen where key = p_key;
  if v_prev = v_today then
    return false;
  end if;
  -- Quem não fala com o bot há mais de 7 dias sai da tabela.
  delete from public.bot_daily_seen where day < v_today - 7;
  if v_prev is null and (select count(*) from public.bot_daily_seen) >= 20000 then
    return false;
  end if;
  insert into public.bot_daily_seen (key, day) values (p_key, v_today)
    on conflict (key) do update set day = excluded.day;
  return true;
end;
$$;

-- 9. Descobrir quem tem conta ----------------------------------------------
drop function if exists public.email_cadastrado(text);

commit;

-- Conferência: tudo tem de dar 0 -------------------------------------------
select 'tabelas sem RLS' as conferencia, count(*) as deve_ser_zero
  from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity
union all
select 'tabelas com permissão para visitante', count(*)
  from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm')
   and has_table_privilege('anon', oid, 'select, insert, update, delete, truncate')
union all
select 'funções abertas a visitante fora da lista', count(*)
  from pg_proc p where pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')
   and proname not in ('ingest_funnel_snapshot', 'ingest_report_detail', 'ingest_unit_ranking', 'bot_course_price_data',
                       'bot_course_price_data_area', 'bot_first_today', 'bot_pending_get', 'bot_pending_set')
   and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e');
