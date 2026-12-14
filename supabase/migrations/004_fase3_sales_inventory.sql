-- ============================================================================
-- Pergamino — Migración 004: Operación de Fase 3
-- - Descuento y devolución automática de kilos en coffee_batches al registrar,
--   editar o eliminar ventas (sales).
-- ============================================================================

create or replace function public.sync_sale_to_batch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch public.coffee_batches%rowtype;
begin
  if tg_op = 'INSERT' then
    if new.batch_id is not null then
      select *
      into v_batch
      from public.coffee_batches
      where id = new.batch_id
      for update;

      if not found then
        raise exception 'No se encontró la tanda seleccionada.';
      end if;

      if v_batch.available_kilos < new.kilos then
        raise exception 'Saldo insuficiente en la tanda % (disponibles: % kg).', v_batch.code, v_batch.available_kilos;
      end if;

      update public.coffee_batches
      set available_kilos = available_kilos - new.kilos
      where id = new.batch_id;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.batch_id is not null then
      update public.coffee_batches
      set available_kilos = available_kilos + old.kilos
      where id = old.batch_id;
    end if;
    return old;
  end if;

  -- UPDATE
  if old.batch_id is distinct from new.batch_id or old.kilos is distinct from new.kilos then
    if old.batch_id is not null then
      update public.coffee_batches
      set available_kilos = available_kilos + old.kilos
      where id = old.batch_id;
    end if;

    if new.batch_id is not null then
      select *
      into v_batch
      from public.coffee_batches
      where id = new.batch_id
      for update;

      if not found then
        raise exception 'No se encontró la tanda seleccionada.';
      end if;

      if v_batch.available_kilos < new.kilos then
        raise exception 'Saldo insuficiente en la tanda % (disponibles: % kg).', v_batch.code, v_batch.available_kilos;
      end if;

      update public.coffee_batches
      set available_kilos = available_kilos - new.kilos
      where id = new.batch_id;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sync_sale_to_batch on public.sales;
create trigger trg_sync_sale_to_batch
  before insert or update or delete on public.sales
  for each row execute function public.sync_sale_to_batch();

create index if not exists idx_sales_payment_date on public.sales(payment_date desc);
create index if not exists idx_expenses_category on public.expenses(category_id);
