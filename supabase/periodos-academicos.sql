-- =====================================================================
-- R9 Hub · Períodos acadêmicos
--   Cadastro único dos períodos (2026.4, 2027.1...), editado pelo admin em
--   Configurações → Períodos Acadêmicos: código, data limite e situação
--   ("em captação" ou "encerrado"). Substitui a tabela academic_period_deadlines.
--
--   - Copia as datas limite já cadastradas e cadastra os períodos que já têm
--     dados (metas importadas, funil, ranking de unidades, períodos de metas).
--   - Período novo que chegar em qualquer importação entra sozinho, como
--     "em captação" (gatilho r9_registrar_periodo). O admin só completa a data limite.
--
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Depois de desempenho-funil.sql.
-- Pode rodar mais de uma vez: não desfaz o que foi editado na tela.
-- =====================================================================

create table if not exists public.academic_periods (
  code text primary key check (code ~ '^[0-9]{4}\.[0-9]+$'),
  closing_date date,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc'::text, now()),
  updated_at timestamptz not null default timezone('utc'::text, now())
);

comment on table public.academic_periods is
  'Períodos acadêmicos (Configurações → Períodos Acadêmicos). is_active = em captação; closing_date = data limite do período.';

alter table public.academic_periods enable row level security;
drop policy if exists "Somente usuários autorizados" on public.academic_periods;
create policy "Somente usuários autorizados" on public.academic_periods
  as restrictive for all to anon, authenticated
  using (public.is_approved_user()) with check (public.is_approved_user());
drop policy if exists "Períodos visíveis" on public.academic_periods;
create policy "Períodos visíveis" on public.academic_periods
  for select to authenticated using (public.is_approved_user());
drop policy if exists "Admins editam períodos" on public.academic_periods;
create policy "Admins editam períodos" on public.academic_periods
  for all to authenticated using (public.is_admin_user()) with check (public.is_admin_user());
grant select, insert, update, delete on public.academic_periods to authenticated;

-- ---------------------------------------------------------------------
-- 1. Datas limite já cadastradas na tabela antiga.
--    Em captação: data limite de hoje em diante, ou os períodos que a
--    Coordenação usava até aqui (2026.4 em diante).
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.academic_period_deadlines') is not null then
    insert into public.academic_periods (code, closing_date, is_active)
    select academic_period, closing_date, (closing_date >= current_date or academic_period >= '2026.4')
    from public.academic_period_deadlines
    where academic_period ~ '^[0-9]{4}\.[0-9]+$'
    on conflict (code) do nothing;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 2. Gatilho: período novo numa importação entra no cadastro sozinho.
-- ---------------------------------------------------------------------
create or replace function public.r9_registrar_periodo()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.academic_period ~ '^[0-9]{4}\.[0-9]+$' then
    insert into public.academic_periods (code) values (new.academic_period)
    on conflict (code) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.r9_registrar_periodo() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Períodos que já têm dados + gatilho em cada tabela que recebe período.
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['goal_imports', 'goal_periods', 'official_funnel_snapshots', 'unit_ranking_daily'] loop
    if to_regclass('public.' || t) is not null then
      execute format(
        'insert into public.academic_periods (code, is_active)
         select distinct academic_period, academic_period >= %L
         from public.%I
         where academic_period ~ %L
         on conflict (code) do nothing',
        '2026.4', t, '^[0-9]{4}\.[0-9]+$'
      );
      execute format('drop trigger if exists r9_registrar_periodo on public.%I', t);
      execute format(
        'create trigger r9_registrar_periodo after insert on public.%I
         for each row execute function public.r9_registrar_periodo()',
        t
      );
    end if;
  end loop;
end $$;

-- Conferência: o que ficou cadastrado.
select code as periodo,
       case when is_active then 'em captação' else 'encerrado' end as situacao,
       to_char(closing_date, 'DD/MM/YYYY') as data_limite
from public.academic_periods
order by split_part(code, '.', 1)::int, split_part(code, '.', 2)::int;
