-- =====================================================================
-- R9 Hub · Promessas de Pagamento (Vendas → Promessas de Pagamento)
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Pode rodar mais de uma vez.
-- Rode DEPOIS de acesso-autorizacao.sql (passo 5).
--
-- Pré-cadastro de candidatos que ficaram de pagar e ainda não pagaram.
-- Guarda o básico (consultor, oportunidade, candidato, telefone, produto) e
-- o dia em que o candidato disse que vai pagar. Quando ele paga, a promessa é
-- convertida em venda: o formulário de Nova venda abre com esses dados e o
-- consultor preenche só o que falta. A promessa fica com status 'convertida'
-- e o id da venda criada.
--
-- status:
--   pendente   = ainda não pagou
--   convertida = virou venda (sale_id aponta para a venda)
--   desistiu   = não vai mais pagar (sai da lista de pendentes, fica no histórico)
--
-- Quem vê: todos os autorizados (igual às vendas).
-- Quem cadastra: qualquer autorizado, para si ou para um colega.
-- Quem altera/exclui: o consultor da promessa, quem cadastrou ou um admin.
-- Quem converte em venda: qualquer autorizado (converter_promessa_pagamento).
-- =====================================================================

create table if not exists public.payment_promises (
  id uuid primary key default gen_random_uuid(),
  seller_id text not null references public.profiles(id),
  seller_name text not null default '',
  opportunity_number text not null default '',
  candidate_name text not null check (length(trim(candidate_name)) > 0),
  candidate_phone text not null default '',
  -- Graduação · Pós Graduação · Curso Técnico (vazio = ainda não sabe).
  main_product text not null default '' check (main_product in ('', 'Graduação', 'Pós Graduação', 'Curso Técnico')),
  -- "Vai pagar que dia?"
  promised_date date not null,
  notes text not null default '',
  status text not null default 'pendente' check (status in ('pendente', 'convertida', 'desistiu')),
  sale_id text,
  converted_at timestamptz,
  created_by text not null default (auth.uid()::text),
  created_at timestamptz not null default timezone('utc'::text, now()),
  updated_at timestamptz not null default timezone('utc'::text, now())
);

comment on table public.payment_promises is
  'Promessas de pagamento: candidatos que ficaram de pagar (Vendas → Promessas de Pagamento). Convertidas viram vendas.';
comment on column public.payment_promises.promised_date is 'Dia em que o candidato disse que vai pagar.';

create index if not exists payment_promises_status_data on public.payment_promises (status, promised_date);
create index if not exists payment_promises_seller on public.payment_promises (seller_id);

-- Nome do consultor vem do cadastro e updated_at acompanha cada alteração.
create or replace function public.payment_promises_preenche()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_nome text;
  v_status text;
begin
  if tg_op = 'INSERT' or new.seller_id is distinct from old.seller_id then
    select name, status into v_nome, v_status from public.profiles where id::text = new.seller_id;
    if v_nome is null then
      raise exception 'Consultor da promessa não encontrado no cadastro';
    end if;
    if auth.uid() is not null and v_status in ('rejected', 'pending') then
      raise exception 'O consultor % está sem acesso ao sistema.', v_nome;
    end if;
    new.seller_name := v_nome;
  end if;
  if tg_op = 'UPDATE' then
    -- Quem cadastrou nunca muda.
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  if new.status = 'convertida' and new.converted_at is null then
    new.converted_at := timezone('utc'::text, now());
  elsif new.status <> 'convertida' then
    new.converted_at := null;
    new.sale_id := null;
  end if;
  new.updated_at := timezone('utc'::text, now());
  return new;
end;
$$;

drop trigger if exists payment_promises_preenche on public.payment_promises;
create trigger payment_promises_preenche
  before insert or update on public.payment_promises
  for each row execute function public.payment_promises_preenche();

alter table public.payment_promises enable row level security;

drop policy if exists "Somente usuários autorizados" on public.payment_promises;
create policy "Somente usuários autorizados" on public.payment_promises
  as restrictive for all to anon, authenticated
  using (public.is_approved_user()) with check (public.is_approved_user());

drop policy if exists "Promessas visíveis" on public.payment_promises;
create policy "Promessas visíveis" on public.payment_promises
  for select to authenticated using (true);

drop policy if exists "Autorizados cadastram promessas" on public.payment_promises;
create policy "Autorizados cadastram promessas" on public.payment_promises
  for insert to authenticated
  with check (created_by = auth.uid()::text or public.is_admin_user());

drop policy if exists "Dono, autor ou admin alteram promessas" on public.payment_promises;
create policy "Dono, autor ou admin alteram promessas" on public.payment_promises
  for update to authenticated
  using (seller_id = auth.uid()::text or created_by = auth.uid()::text or public.is_admin_user())
  with check (seller_id = auth.uid()::text or created_by = auth.uid()::text or public.is_admin_user());

drop policy if exists "Dono, autor ou admin excluem promessas" on public.payment_promises;
create policy "Dono, autor ou admin excluem promessas" on public.payment_promises
  for delete to authenticated
  using (seller_id = auth.uid()::text or created_by = auth.uid()::text or public.is_admin_user());

grant select, insert, update, delete on public.payment_promises to authenticated;

-- ---------------------------------------------------------------------
-- Conversão em venda: qualquer autorizado converte qualquer promessa pendente
-- (o candidato pode pagar com outro consultor). Só muda a situação para
-- 'convertida' e guarda a venda; editar, desistir e excluir continuam só
-- com o consultor da promessa, quem cadastrou ou admin (políticas acima).
-- ---------------------------------------------------------------------
create or replace function public.converter_promessa_pagamento(p_id uuid, p_sale_id text default null)
returns public.payment_promises
language plpgsql security definer set search_path = public
as $$
declare
  v_row public.payment_promises;
begin
  if not public.is_approved_user() then
    raise exception 'Só usuários autorizados convertem promessas.';
  end if;
  update public.payment_promises
     set status = 'convertida', sale_id = nullif(trim(coalesce(p_sale_id, '')), '')
   where id = p_id and status = 'pendente'
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Promessa não encontrada ou já não está pendente.';
  end if;
  return v_row;
end;
$$;

revoke all on function public.converter_promessa_pagamento(uuid, text) from public, anon;
grant execute on function public.converter_promessa_pagamento(uuid, text) to authenticated;
