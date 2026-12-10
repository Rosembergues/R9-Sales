-- =====================================================================
-- R9 Hub · Valor da Parcela Leve no bot e textos editáveis
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Pode rodar mais de uma vez.
-- Rode DEPOIS de bot-whatsapp.sql (passo 16) e coordenacao-cursos.sql (passo 23).
--
-- 1. Valor da Parcela Leve: fica em course_price_settings ("parcela_leve_entrada"),
--    editado na Consulta de Preços (painel do admin). Esta versão da função do bot
--    passa a entregar esse valor também; sem configuração, site e bot usam R$ 79.
--
-- 2. Textos do Fechamento Diário e do Bom Dia: ficam em app_settings
--    ("fechamento_diario_textos" e "bom_dia_textos"), editados nas próprias telas
--    pelo admin. Não precisam de tabela nova; sem configuração, valem os textos de antes.
-- =====================================================================

do $$
begin
  if to_regclass('public.course_price_settings') is null then
    raise exception 'Rode supabase/consulta-precos-cursos.sql antes deste arquivo.';
  end if;
  if to_regclass('public.app_settings') is null then
    raise exception 'Rode supabase/coordenacao-cursos.sql antes deste arquivo (ele cria app_settings).';
  end if;
end $$;

-- 1. Função do bot: tabela ativa, modelo do texto e valor da Parcela Leve.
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
    'template', (select s.value from public.course_price_settings s where s.key = 'message_template'),
    'parcela_leve_entrada', (select s.value from public.course_price_settings s where s.key = 'parcela_leve_entrada')
  )
  from public.course_price_tables t
  where t.status = 'active'
  order by t.uploaded_at desc
  limit 1;
$$;

revoke all on function public.bot_course_price_data() from public;
grant execute on function public.bot_course_price_data() to anon, authenticated;

-- Valor atual, para aparecer no banco (o admin muda na Consulta de Preços).
insert into public.course_price_settings (key, value)
values ('parcela_leve_entrada', '79'::jsonb)
on conflict (key) do nothing;

-- Conferência: o que o bot vai receber.
select
  (public.bot_course_price_data() ->> 'parcela_leve_entrada') as parcela_leve_no_bot,
  (select count(*) from public.app_settings where key in ('fechamento_diario_textos', 'bom_dia_textos')) as textos_ja_editados;
