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

-- Faz a API do Supabase enxergar a função na hora (sem isso pode demorar alguns minutos).
notify pgrst, 'reload schema';
