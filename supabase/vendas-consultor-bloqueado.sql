-- =====================================================================
-- R9 Hub · Venda nova não pode ir para consultor bloqueado
--
-- O site já esconde quem está bloqueado (profiles.status = 'rejected') ou
-- aguardando autorização ('pending') na lista de consultores da Nova venda.
-- Esta regra garante o mesmo no banco: ninguém (nem admin) lança uma venda
-- nova, nem passa uma venda existente, para uma dessas pessoas.
--
-- O histórico fica como está: as vendas antigas do consultor bloqueado
-- continuam com o nome dele e podem ser editadas normalmente, desde que o
-- consultor da venda não seja trocado para outro bloqueado.
--
-- Rodar no Supabase: SQL Editor → colar tudo → Run. Pode rodar mais de uma vez.
-- =====================================================================

create or replace function public.sales_bloqueia_consultor_sem_acesso()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_status text;
  v_nome text;
begin
  -- Rotinas internas (SQL Editor / service role / importações) não têm auth.uid(): passam direto.
  if auth.uid() is null or new.seller_id is null or new.seller_id = '' then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.seller_id is not distinct from old.seller_id then
    return new;
  end if;

  select status, name into v_status, v_nome
  from public.profiles where id::text = new.seller_id;

  if v_status in ('rejected', 'pending') then
    raise exception 'O consultor % está sem acesso ao sistema e não pode receber vendas novas.', coalesce(v_nome, '');
  end if;

  return new;
end;
$$;

drop trigger if exists sales_bloqueia_consultor_sem_acesso on public.sales;
create trigger sales_bloqueia_consultor_sem_acesso
  before insert or update of seller_id on public.sales
  for each row execute function public.sales_bloqueia_consultor_sem_acesso();

-- Conferência: consultores bloqueados e quantas vendas (histórico) cada um tem.
select p.name, p.status, count(s.id) as vendas_no_historico
from public.profiles p
left join public.sales s on s.seller_id = p.id::text
where p.status in ('rejected', 'pending')
group by p.name, p.status
order by p.name;
