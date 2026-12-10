-- =====================================================================
-- R9 Hub · Cursos da Coordenação
--   Cadastro dos cursos acompanhados pelas ferramentas da Coordenação
--   (Desempenho de Cursos x Meta e Planilhas por Curso), editado pelo admin em
--   Configurações → Cursos da Coordenação: nome do curso (como vem nas planilhas),
--   coordenador, meta de fechamento e ordem na arte.
--   Também cria app_settings, configurações gerais do sistema (chave → valor),
--   com o crescimento sobre o ano anterior usado na Meta Dia (padrão 1,2).
--
--   Já vem com os 18 cursos, coordenadores e metas provisórias que estavam no código.
--
-- Rodar no Supabase: SQL Editor → colar tudo → Run.
-- Pode rodar mais de uma vez: não desfaz o que foi editado na tela.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Configurações gerais (uma linha por chave). Todos leem; só admin grava.
-- ---------------------------------------------------------------------
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default timezone('utc'::text, now()),
  updated_by text
);

comment on table public.app_settings is 'Configurações gerais do R9 Hub editadas nas telas de Gestão (chave → valor).';

alter table public.app_settings enable row level security;
drop policy if exists "Somente usuários autorizados" on public.app_settings;
create policy "Somente usuários autorizados" on public.app_settings
  as restrictive for all to anon, authenticated
  using (public.is_approved_user()) with check (public.is_approved_user());
drop policy if exists "Configurações visíveis" on public.app_settings;
create policy "Configurações visíveis" on public.app_settings
  for select to authenticated using (public.is_approved_user());
drop policy if exists "Admins editam configurações" on public.app_settings;
create policy "Admins editam configurações" on public.app_settings
  for all to authenticated using (public.is_admin_user()) with check (public.is_admin_user());
grant select, insert, update, delete on public.app_settings to authenticated;

insert into public.app_settings (key, value)
values ('coordenacao_fator_crescimento', '1.2'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- Cursos da Coordenação
-- ---------------------------------------------------------------------
create table if not exists public.coordenacao_cursos (
  curso text primary key check (length(trim(curso)) > 0),
  coordenador text not null check (length(trim(coordenador)) > 0),
  -- Meta de fechamento do ciclo. Vazia = usa a META FECH da planilha de indicadores.
  meta_fechamento numeric check (meta_fechamento is null or meta_fechamento >= 0),
  ordem integer not null default 0,
  updated_at timestamptz not null default timezone('utc'::text, now())
);

comment on table public.coordenacao_cursos is
  'Cursos da Coordenação (Configurações → Cursos da Coordenação): coordenador, meta de fechamento e ordem na arte.';

alter table public.coordenacao_cursos enable row level security;
drop policy if exists "Somente usuários autorizados" on public.coordenacao_cursos;
create policy "Somente usuários autorizados" on public.coordenacao_cursos
  as restrictive for all to anon, authenticated
  using (public.is_approved_user()) with check (public.is_approved_user());
drop policy if exists "Cursos visíveis" on public.coordenacao_cursos;
create policy "Cursos visíveis" on public.coordenacao_cursos
  for select to authenticated using (public.is_approved_user());
drop policy if exists "Admins editam cursos" on public.coordenacao_cursos;
create policy "Admins editam cursos" on public.coordenacao_cursos
  for all to authenticated using (public.is_admin_user()) with check (public.is_admin_user());
grant select, insert, update, delete on public.coordenacao_cursos to authenticated;

-- Lista inicial (a que estava no código). Só entra se a tabela estiver vazia,
-- para não trazer de volta um curso que o admin removeu.
insert into public.coordenacao_cursos (curso, coordenador, meta_fechamento, ordem)
select v.curso, v.coordenador, v.meta, v.ordem
from (values
  ('PEDAGOGIA', 'ANGELA', 110.4, 1),
  ('ANÁLISE E DESENVOLVIMENTO DE SISTEMAS', 'ANTÔNIO', 34.8, 2),
  ('CIÊNCIA DA COMPUTAÇÃO', 'ANTÔNIO', 15.6, 3),
  ('NUTRIÇÃO', 'ETHEL', 91.2, 4),
  ('BIOMEDICINA', 'FABIO', 132, 5),
  ('ESTÉTICA E COSMÉTICA', 'FABIO', 39.6, 6),
  ('RADIOLOGIA', 'LUCIANO', 34.8, 7),
  ('CIÊNCIAS BIOLÓGICAS - BACHARELADO', 'MAYARA', 13.2, 8),
  ('FARMÁCIA', 'MAYARA', 79.2, 9),
  ('EDUCAÇÃO FÍSICA - BACHARELADO', 'MICHEL', 194.4, 10),
  ('EDUCAÇÃO FÍSICA - LICENCIATURA', 'MICHEL', 44.4, 11),
  ('PSICOLOGIA', 'NIHIL/JOHNNY', 135.6, 12),
  ('DIREITO', 'NILMA', 163.2, 13),
  ('FISIOTERAPIA', 'ROSINELI', 111.6, 14),
  ('ADMINISTRAÇÃO', 'UBIRATAN', 105.6, 15),
  ('CIÊNCIAS CONTÁBEIS', 'UBIRATAN', 24, 16),
  ('GESTÃO DE RECURSOS HUMANOS', 'UBIRATAN', 34.8, 17),
  ('ENFERMAGEM', 'RAPHAELA', 75.6, 18)
) as v(curso, coordenador, meta, ordem)
where not exists (select 1 from public.coordenacao_cursos);

-- ---------------------------------------------------------------------
-- Gravação da tela: troca a lista inteira e o crescimento de uma vez só
-- (ou grava tudo, ou nada). p_cursos = [{curso, coordenador, meta_fechamento}]
-- na ordem da arte. Roda com as permissões de quem chama: só admin consegue.
-- ---------------------------------------------------------------------
create or replace function public.salvar_cursos_coordenacao(p_cursos jsonb, p_fator numeric)
returns void
language plpgsql security invoker set search_path = public
as $$
begin
  if not public.is_admin_user() then
    raise exception 'Só administradores alteram os cursos da Coordenação.';
  end if;
  if p_fator is null or p_fator <= 0 then
    raise exception 'O crescimento precisa ser maior que zero.';
  end if;
  if jsonb_typeof(p_cursos) <> 'array' or jsonb_array_length(p_cursos) = 0 then
    raise exception 'A lista precisa ter pelo menos um curso.';
  end if;

  delete from public.coordenacao_cursos where true;
  insert into public.coordenacao_cursos (curso, coordenador, meta_fechamento, ordem, updated_at)
  select upper(trim(c->>'curso')),
         upper(trim(c->>'coordenador')),
         nullif(c->>'meta_fechamento', '')::numeric,
         i::int,
         timezone('utc'::text, now())
  from jsonb_array_elements(p_cursos) with ordinality as t(c, i);

  insert into public.app_settings (key, value, updated_at, updated_by)
  values ('coordenacao_fator_crescimento', to_jsonb(p_fator), timezone('utc'::text, now()), auth.uid()::text)
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
end;
$$;

revoke all on function public.salvar_cursos_coordenacao(jsonb, numeric) from public, anon;
grant execute on function public.salvar_cursos_coordenacao(jsonb, numeric) to authenticated;

-- Conferência
select ordem, curso, coordenador, meta_fechamento
from public.coordenacao_cursos
order by ordem;
