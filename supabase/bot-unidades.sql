-- =====================================================================
-- R9 Hub · Bot de WhatsApp das unidades da área (segundo número)
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Pode rodar mais de uma vez.
-- Rode DEPOIS de bot-whatsapp.sql (passo 16) e textos-e-parcela-leve.sql (passo 24).
--
-- Ao enviar a planilha TD na Consulta de Preços, o site guarda só as unidades da área
-- (lista em src/lib/priceUnits.ts, coluna "NOME DO CAMPUS"):
--   offers       → só Taquara: tela do site e bot do R9 (sem mudança);
--   area_offers  → todas as unidades da lista: bot das unidades.
-- Tabelas publicadas antes deste arquivo não têm area_offers: o bot das unidades usa
-- as ofertas de Taquara até a próxima publicação.
-- =====================================================================

do $$
begin
  if to_regclass('public.course_price_tables') is null then
    raise exception 'Rode supabase/consulta-precos-cursos.sql antes deste arquivo.';
  end if;
end $$;

alter table public.course_price_tables add column if not exists area_offers jsonb;
alter table public.course_price_tables add column if not exists area_offer_count integer;

comment on column public.course_price_tables.area_offers is
  'CourseOffer[] de todas as unidades da área (bot das unidades). offers fica só com Taquara.';

-- Função do bot das unidades: igual a bot_course_price_data(), com as ofertas da área.
create or replace function public.bot_course_price_data_area()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', t.id,
    'uploaded_at', t.uploaded_at,
    'offers', coalesce(t.area_offers, t.offers),
    'template', (select s.value from public.course_price_settings s where s.key = 'message_template'),
    'parcela_leve_entrada', (select s.value from public.course_price_settings s where s.key = 'parcela_leve_entrada')
  )
  from public.course_price_tables t
  where t.status = 'active'
  order by t.uploaded_at desc
  limit 1;
$$;

revoke all on function public.bot_course_price_data_area() from public;
grant execute on function public.bot_course_price_data_area() to anon, authenticated;

-- Faz a API do Supabase enxergar a coluna e a função na hora.
notify pgrst, 'reload schema';

-- Conferência: quantas ofertas cada bot recebe da tabela ativa.
select
  t.uploaded_at,
  jsonb_array_length(t.offers) as ofertas_taquara,
  case when t.area_offers is null then null else jsonb_array_length(t.area_offers) end as ofertas_unidades
from public.course_price_tables t
where t.status = 'active'
order by t.uploaded_at desc
limit 1;
