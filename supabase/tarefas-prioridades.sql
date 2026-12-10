-- =====================================================================
-- R9 Hub · Prioridades das tarefas (Planejamento)
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Pode rodar mais de uma vez.
-- Rode DEPOIS de tarefas-modelo.sql (passo 6) e acesso-autorizacao.sql (passo 5).
--
-- Antes, as prioridades (Urgente, Alta, Média, Baixa) e suas cores ficavam no código.
-- Agora ficam em tarefas_prioridades, editadas em Configurações → Prioridades das Tarefas:
-- nome, cor, ordem e qual é a padrão das tarefas novas.
--
-- A gravação (salvar_prioridades_tarefas) troca a lista inteira de uma vez e:
--   - prioridade renomeada: as tarefas (cadastros e execuções) passam para o nome novo;
--   - prioridade removida: as tarefas que a usavam passam para a prioridade padrão.
-- =====================================================================

create table if not exists public.tarefas_prioridades (
  nome text primary key check (length(trim(nome)) > 0),
  -- Tom da paleta do site (cores em src/planner/utils/priorities.ts).
  cor text not null default 'slate' check (cor in ('rose', 'orange', 'amber', 'emerald', 'blue', 'violet', 'slate')),
  ordem integer not null default 0,
  padrao boolean not null default false,
  updated_at timestamptz not null default timezone('utc'::text, now())
);

comment on table public.tarefas_prioridades is
  'Prioridades das tarefas do Planejamento (Configurações → Prioridades das Tarefas): nome, cor, ordem e a padrão.';

-- Só uma prioridade padrão.
create unique index if not exists tarefas_prioridades_uma_padrao on public.tarefas_prioridades (padrao) where padrao;

alter table public.tarefas_prioridades enable row level security;
drop policy if exists "Somente usuários autorizados" on public.tarefas_prioridades;
create policy "Somente usuários autorizados" on public.tarefas_prioridades
  as restrictive for all to anon, authenticated
  using (public.is_approved_user()) with check (public.is_approved_user());
drop policy if exists "Prioridades visíveis" on public.tarefas_prioridades;
create policy "Prioridades visíveis" on public.tarefas_prioridades
  for select to authenticated using (public.is_approved_user());
drop policy if exists "Admins editam prioridades" on public.tarefas_prioridades;
create policy "Admins editam prioridades" on public.tarefas_prioridades
  for all to authenticated using (public.is_admin_user()) with check (public.is_admin_user());
grant select, insert, update, delete on public.tarefas_prioridades to authenticated;

-- Lista inicial (a que estava no código). Só entra se a tabela estiver vazia.
insert into public.tarefas_prioridades (nome, cor, ordem, padrao)
select v.nome, v.cor, v.ordem, v.padrao
from (values
  ('Urgente', 'rose', 1, false),
  ('Alta', 'amber', 2, true),
  ('Média', 'blue', 3, false),
  ('Baixa', 'slate', 4, false)
) as v(nome, cor, ordem, padrao)
where not exists (select 1 from public.tarefas_prioridades);

-- ---------------------------------------------------------------------
-- Gravação da tela: p_lista = [{nome, cor, padrao, anterior}] na ordem da tela.
-- "anterior" é o nome que a prioridade tinha (vazio = nova). Tudo ou nada.
-- Roda com as permissões de quem chama: só admin consegue.
-- ---------------------------------------------------------------------
create or replace function public.salvar_prioridades_tarefas(p_lista jsonb)
returns void
language plpgsql security invoker set search_path = public
as $$
declare
  v_padrao text;
  r record;
begin
  if not public.is_admin_user() then
    raise exception 'Só administradores alteram as prioridades das tarefas.';
  end if;
  if jsonb_typeof(p_lista) <> 'array' or jsonb_array_length(p_lista) = 0 then
    raise exception 'A lista precisa ter pelo menos uma prioridade.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lista) e where length(trim(coalesce(e->>'nome', ''))) = 0) then
    raise exception 'Toda prioridade precisa de um nome.';
  end if;
  if (select count(distinct lower(trim(e->>'nome'))) from jsonb_array_elements(p_lista) e) <> jsonb_array_length(p_lista) then
    raise exception 'Há prioridades com o mesmo nome.';
  end if;
  if (select count(*) from jsonb_array_elements(p_lista) e where (e->>'padrao')::boolean) <> 1 then
    raise exception 'Escolha uma (e só uma) prioridade padrão.';
  end if;

  -- Trocar nomes entre duas prioridades (A→B e B→A) juntaria as duas: pede duas gravações.
  if exists (
    select 1
    from jsonb_array_elements(p_lista) with ordinality a(e, i)
    join jsonb_array_elements(p_lista) with ordinality b(e, j) on i <> j
    where coalesce(trim(a.e->>'anterior'), '') <> '' and trim(a.e->>'anterior') <> trim(a.e->>'nome')
      and trim(a.e->>'nome') = trim(b.e->>'anterior')
  ) then
    raise exception 'Para trocar o nome entre duas prioridades, salve em duas etapas (use um nome provisório).';
  end if;

  select trim(e->>'nome') into v_padrao from jsonb_array_elements(p_lista) e where (e->>'padrao')::boolean;

  -- 1. Renomeadas: cadastros e execuções passam para o nome novo.
  for r in
    select trim(e->>'anterior') as anterior, trim(e->>'nome') as nome
    from jsonb_array_elements(p_lista) e
    where coalesce(trim(e->>'anterior'), '') <> '' and trim(e->>'anterior') <> trim(e->>'nome')
  loop
    update public.tarefas_modelo set prioridade = r.nome where prioridade = r.anterior;
    update public.tarefas set prioridade = r.nome where prioridade = r.anterior;
  end loop;

  -- 2. Removidas (nem na lista, nem renomeadas): passam para a padrão.
  for r in
    select p.nome from public.tarefas_prioridades p
    where p.nome not in (select trim(e->>'nome') from jsonb_array_elements(p_lista) e)
      and p.nome not in (select trim(e->>'anterior') from jsonb_array_elements(p_lista) e where e->>'anterior' is not null)
  loop
    update public.tarefas_modelo set prioridade = v_padrao where prioridade = r.nome;
    update public.tarefas set prioridade = v_padrao where prioridade = r.nome;
  end loop;

  -- 3. Troca a lista.
  delete from public.tarefas_prioridades where true;
  insert into public.tarefas_prioridades (nome, cor, ordem, padrao, updated_at)
  select trim(e->>'nome'),
         coalesce(nullif(e->>'cor', ''), 'slate'),
         i::int,
         coalesce((e->>'padrao')::boolean, false),
         timezone('utc'::text, now())
  from jsonb_array_elements(p_lista) with ordinality as t(e, i);
end;
$$;

revoke all on function public.salvar_prioridades_tarefas(jsonb) from public, anon;
grant execute on function public.salvar_prioridades_tarefas(jsonb) to authenticated;

-- Conferência: prioridades cadastradas e quantas tarefas usam cada uma.
select p.ordem, p.nome, p.cor, p.padrao,
       (select count(*) from public.tarefas_modelo m where m.prioridade = p.nome) as cadastros,
       (select count(*) from public.tarefas t where t.prioridade = p.nome) as execucoes
from public.tarefas_prioridades p
order by p.ordem;
