-- =====================================================================
-- R9 Hub · Bot de WhatsApp da Consulta de Preços
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Pode rodar mais de uma vez.
-- Rode DEPOIS de consulta-precos-cursos.sql.
--
-- O bot (função da Vercel em api/whatsapp.js) não tem usuário logado. Esta função
-- entrega a ele SÓ a tabela de preços ativa e o modelo do texto, nada mais do banco.
-- Como o bot responde a qualquer pessoa, os preços já são públicos por ele.
-- =====================================================================

create or replace function public.bot_course_price_data()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', t.id,
    'uploaded_at', t.uploaded_at,
    'offers', t.offers,
    'template', (select s.value from public.course_price_settings s where s.key = 'message_template')
  )
  from public.course_price_tables t
  where t.status = 'active'
  order by t.uploaded_at desc
  limit 1;
$$;

revoke all on function public.bot_course_price_data() from public;
grant execute on function public.bot_course_price_data() to anon, authenticated;

-- ---------------------------------------------------------------------
-- Bolsa extra digitada: quando o vendedor escolhe "Digitar % e nome", o bot
-- guarda por até 30 minutos em que etapa a consulta parou, para entender o
-- texto seguinte. A chave é um código (HMAC) do número, não o número.
-- Ninguém lê a tabela direto (RLS sem políticas): só pelas funções abaixo.
-- ---------------------------------------------------------------------

create table if not exists public.bot_pending_inputs (
  key text primary key check (key ~ '^[0-9a-f]{64}$'),
  state text not null check (length(state) <= 300),
  created_at timestamptz not null default now()
);
alter table public.bot_pending_inputs enable row level security;

create or replace function public.bot_pending_get(p_key text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select state from public.bot_pending_inputs
  where key = p_key and created_at > now() - interval '30 minutes';
$$;

create or replace function public.bot_pending_set(p_key text, p_state text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Apaga a espera deste número e as esquecidas há mais de 1 dia.
  delete from public.bot_pending_inputs where key = p_key or created_at < now() - interval '1 day';
  if p_state is not null then
    insert into public.bot_pending_inputs (key, state) values (p_key, p_state);
  end if;
end;
$$;

revoke all on function public.bot_pending_get(text) from public;
revoke all on function public.bot_pending_set(text, text) from public;
grant execute on function public.bot_pending_get(text) to anon, authenticated;
grant execute on function public.bot_pending_set(text, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Primeira resposta do dia: o bot manda antes a data da tabela de preços.
-- Guarda só o dia (horário de Brasília) da última resposta, por código (HMAC)
-- do número, não o número. Também sem leitura direta (RLS sem políticas).
-- ---------------------------------------------------------------------

create table if not exists public.bot_daily_seen (
  key text primary key check (key ~ '^[0-9a-f]{64}$'),
  day date not null
);
alter table public.bot_daily_seen enable row level security;

-- true = é a primeira resposta de hoje para este número (e já anota o dia).
create or replace function public.bot_first_today(p_key text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_prev date;
begin
  select day into v_prev from public.bot_daily_seen where key = p_key;
  if v_prev = v_today then
    return false;
  end if;
  -- Quem não fala com o bot há mais de 7 dias sai da tabela.
  delete from public.bot_daily_seen where day < v_today - 7;
  insert into public.bot_daily_seen (key, day) values (p_key, v_today)
    on conflict (key) do update set day = excluded.day;
  return true;
end;
$$;

revoke all on function public.bot_first_today(text) from public;
grant execute on function public.bot_first_today(text) to anon, authenticated;

-- Faz a API do Supabase enxergar a função na hora (sem isso pode demorar alguns minutos).
notify pgrst, 'reload schema';
