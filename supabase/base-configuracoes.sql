-- =====================================================================
-- R9 Hub · Configuração das bases e backup dos dias (menu Base)
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Pode rodar mais de uma vez.
-- Rode DEPOIS de base-contatos.sql (passo 29).
--
-- 1. base_dia passa a aceitar bases criadas em Configurações → Bases de Contato
--    (antes só as seis fixas). A configuração em si fica em app_settings,
--    chave base_definicoes: não precisa de tabela.
-- 2. base_backups: o .zip de cada dia (uma planilha por base e os contatos),
--    guardado sozinho quando a base do dia seguinte é publicada.
--
-- Quem vê e grava os backups: só admin.
-- =====================================================================

-- 1. Bases criadas pelo admin ----------------------------------------------
alter table public.base_dia drop constraint if exists base_dia_base_check;
alter table public.base_dia add constraint base_dia_base_check check (base ~ '^[a-z0-9_]{1,40}$');

-- 2. Backups ---------------------------------------------------------------
create table if not exists public.base_backups (
  data_base date primary key,
  arquivo text not null default '',
  -- O .zip em base64 (cerca de 0,3 MB por dia).
  conteudo text not null,
  -- Tamanho do .zip em bytes.
  tamanho integer not null default 0,
  candidatos integer not null default 0,
  contatos integer not null default 0,
  criado_por text not null default (auth.uid()::text),
  criado_em timestamptz not null default timezone('utc'::text, now())
);

comment on table public.base_backups is
  'Backup (.zip) de cada dia da Base de contatos, gravado ao publicar o dia seguinte. Só admin.';

-- Refazer o backup de um dia atualiza quem e quando.
create or replace function public.base_backups_preenche()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.criado_por := coalesce(auth.uid()::text, new.criado_por);
  new.criado_em := timezone('utc'::text, now());
  return new;
end;
$$;

drop trigger if exists base_backups_preenche on public.base_backups;
create trigger base_backups_preenche
  before insert or update on public.base_backups
  for each row execute function public.base_backups_preenche();

alter table public.base_backups enable row level security;

drop policy if exists "Somente usuários autorizados" on public.base_backups;
create policy "Somente usuários autorizados" on public.base_backups
  as restrictive for all to anon, authenticated
  using (public.is_approved_user()) with check (public.is_approved_user());

drop policy if exists "Admins cuidam dos backups" on public.base_backups;
create policy "Admins cuidam dos backups" on public.base_backups
  for all to authenticated using (public.is_admin_user()) with check (public.is_admin_user());

grant select, insert, update, delete on public.base_backups to authenticated;
