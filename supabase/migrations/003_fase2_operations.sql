-- ============================================================================
-- Pergamino — Migración 003: Operación de Fase 2
-- - Catálogo configurable de tipos/estados de café (coffee_types)
-- - Sincronización automática de kilos entre harvests y coffee_batches
-- - Protección de entregas pagadas y campos financieros para rol operativo
-- - RPCs atómicas para transformación de tandas y pagos a recolectores
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Tipos/estados de café configurables manualmente
-- ----------------------------------------------------------------------------
create table if not exists public.coffee_types (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) default auth.uid()
);

alter table public.coffee_types enable row level security;

drop policy if exists "coffee_types_select_active" on public.coffee_types;
create policy "coffee_types_select_active" on public.coffee_types
  for select using (public.is_active_user());

drop policy if exists "coffee_types_write_admin_encargado" on public.coffee_types;
create policy "coffee_types_write_admin_encargado" on public.coffee_types
  for all using (
    public.current_user_role() in ('admin', 'encargado')
  ) with check (
    public.current_user_role() in ('admin', 'encargado')
  );

insert into public.coffee_types (name, sort_order) values
  ('Cereza', 10),
  ('Despulpado / Lavado', 20),
  ('Pergamino Seco', 30),
  ('Trillado / Excelso', 40),
  ('Tostado', 50),
  ('Molido', 60)
on conflict (name) do nothing;

-- ----------------------------------------------------------------------------
-- 2. Protección de entregas pagadas y rol operativo en harvests
-- ----------------------------------------------------------------------------
create or replace function public.guard_harvest_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  v_role := public.current_user_role();

  if tg_op = 'INSERT' then
    if v_role = 'operativo' then
      new.rate_per_kilo := 0;
      new.paid := false;
      new.payment_id := null;
      new.paid_at := null;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.paid then
      raise exception 'No se puede eliminar una recolección ya pagada. Anula el pago primero.';
    end if;
    return old;
  end if;

  -- UPDATE
  if v_role = 'operativo' then
    if old.paid then
      raise exception 'Esta recolección ya fue pagada y no puede modificarse.';
    end if;
    new.rate_per_kilo := old.rate_per_kilo;
    new.paid := old.paid;
    new.payment_id := old.payment_id;
    new.paid_at := old.paid_at;
    return new;
  end if;

  -- Para admin/encargado: si sigue marcada como pagada, no permitir alterar datos financieros ni kilos
  if old.paid and new.paid then
    if new.kilos is distinct from old.kilos
       or new.rate_per_kilo is distinct from old.rate_per_kilo
       or new.worker_id is distinct from old.worker_id then
      raise exception 'No puedes cambiar recolector, kilos o tarifa de una entrega pagada. Anula el pago primero.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_harvest_changes on public.harvests;
create trigger trg_guard_harvest_changes
  before insert or update or delete on public.harvests
  for each row execute function public.guard_harvest_changes();

-- ----------------------------------------------------------------------------
-- 3. Sincronización automática de kilos entre harvests y coffee_batches
-- ----------------------------------------------------------------------------
create or replace function public.sync_harvest_to_batch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_available numeric(10,2);
begin
  if tg_op = 'INSERT' then
    if new.batch_id is not null then
      update public.coffee_batches
      set
        initial_kilos = initial_kilos + new.kilos,
        available_kilos = available_kilos + new.kilos
      where id = new.batch_id;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.batch_id is not null then
      select available_kilos into v_available
      from public.coffee_batches
      where id = old.batch_id
      for update;

      if found and v_available < old.kilos then
        raise exception 'No se puede eliminar: los kilos de esta recolección ya fueron transformados o descontados de la tanda.';
      end if;

      update public.coffee_batches
      set
        initial_kilos = greatest(0, initial_kilos - old.kilos),
        available_kilos = available_kilos - old.kilos
      where id = old.batch_id;
    end if;
    return old;
  end if;

  -- UPDATE
  if old.batch_id is distinct from new.batch_id or old.kilos is distinct from new.kilos then
    if old.batch_id is not null then
      select available_kilos into v_available
      from public.coffee_batches
      where id = old.batch_id
      for update;

      if found and v_available < old.kilos then
        raise exception 'No se puede modificar/mover: los kilos en la tanda anterior ya fueron transformados o descontados.';
      end if;

      update public.coffee_batches
      set
        initial_kilos = greatest(0, initial_kilos - old.kilos),
        available_kilos = available_kilos - old.kilos
      where id = old.batch_id;
    end if;

    if new.batch_id is not null then
      update public.coffee_batches
      set
        initial_kilos = initial_kilos + new.kilos,
        available_kilos = available_kilos + new.kilos
      where id = new.batch_id;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sync_harvest_to_batch on public.harvests;
create trigger trg_sync_harvest_to_batch
  after insert or update or delete on public.harvests
  for each row execute function public.sync_harvest_to_batch();

-- ----------------------------------------------------------------------------
-- 4. RPC: Transformar / pasar kilos de una tanda a un nuevo proceso
-- ----------------------------------------------------------------------------
create or replace function public.transform_coffee_batch(
  p_source_batch_id uuid,
  p_new_code text,
  p_new_coffee_type text,
  p_input_kilos numeric,
  p_output_kilos numeric,
  p_process_date date default null,
  p_notes text default null
)
returns public.coffee_batches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_source public.coffee_batches%rowtype;
  v_created public.coffee_batches%rowtype;
  v_code text;
  v_type text;
begin
  v_role := public.current_user_role();
  if v_role not in ('admin', 'encargado') then
    raise exception 'No tienes permisos para transformar tandas de café.';
  end if;

  v_code := trim(coalesce(p_new_code, ''));
  v_type := trim(coalesce(p_new_coffee_type, ''));

  if v_code = '' or v_type = '' then
    raise exception 'El código de tanda y el tipo de café son obligatorios.';
  end if;

  if p_input_kilos is null or p_input_kilos <= 0 then
    raise exception 'Los kilos de entrada deben ser mayores a 0.';
  end if;

  if p_output_kilos is null or p_output_kilos <= 0 then
    raise exception 'Los kilos resultantes deben ser mayores a 0.';
  end if;

  select *
  into v_source
  from public.coffee_batches
  where id = p_source_batch_id
  for update;

  if not found then
    raise exception 'No se encontró la tanda de origen.';
  end if;

  if v_source.available_kilos < p_input_kilos then
    raise exception 'Saldo insuficiente en la tanda % (disponibles: % kg).', v_source.code, v_source.available_kilos;
  end if;

  update public.coffee_batches
  set available_kilos = available_kilos - p_input_kilos
  where id = p_source_batch_id;

  insert into public.coffee_types (name, sort_order)
  values (v_type, 100)
  on conflict (name) do nothing;

  insert into public.coffee_batches (
    code,
    coffee_type,
    source_batch_id,
    lot_id,
    process_date,
    input_kilos,
    initial_kilos,
    available_kilos,
    notes,
    created_by
  )
  values (
    v_code,
    v_type,
    p_source_batch_id,
    v_source.lot_id,
    coalesce(p_process_date, (now() at time zone 'America/Bogota')::date),
    p_input_kilos,
    p_output_kilos,
    p_output_kilos,
    nullif(trim(coalesce(p_notes, '')), ''),
    auth.uid()
  )
  returning * into v_created;

  return v_created;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. RPC: Revertir/eliminar una tanda (devolviendo saldo a tanda origen si aplica)
-- ----------------------------------------------------------------------------
create or replace function public.delete_coffee_batch_safe(p_batch_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_batch public.coffee_batches%rowtype;
  v_has_children boolean;
  v_has_sales boolean;
  v_has_harvests boolean;
begin
  v_role := public.current_user_role();
  if v_role not in ('admin', 'encargado') then
    raise exception 'No tienes permisos para eliminar tandas.';
  end if;

  select *
  into v_batch
  from public.coffee_batches
  where id = p_batch_id
  for update;

  if not found then
    raise exception 'Tanda no encontrada.';
  end if;

  select exists(select 1 from public.coffee_batches where source_batch_id = p_batch_id)
  into v_has_children;
  if v_has_children then
    raise exception 'Esta tanda ya tiene tandas derivadas. Elimina primero las tandas hijas.';
  end if;

  select exists(select 1 from public.sales where batch_id = p_batch_id)
  into v_has_sales;
  if v_has_sales then
    raise exception 'Esta tanda tiene ventas asociadas y no se puede eliminar.';
  end if;

  select exists(select 1 from public.harvests where batch_id = p_batch_id)
  into v_has_harvests;
  if v_has_harvests then
    raise exception 'Esta tanda tiene recolecciones asociadas. Desasócialas primero antes de eliminarla.';
  end if;

  if v_batch.available_kilos <> v_batch.initial_kilos then
    raise exception 'La tanda ya tuvo salidas de kilos y no puede eliminarse directamente.';
  end if;

  if v_batch.source_batch_id is not null and coalesce(v_batch.input_kilos, 0) > 0 then
    update public.coffee_batches
    set available_kilos = available_kilos + v_batch.input_kilos
    where id = v_batch.source_batch_id;
  end if;

  delete from public.coffee_batches where id = p_batch_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. RPC: Crear tanda agrupando recolecciones sin tanda asignada
-- ----------------------------------------------------------------------------
create or replace function public.create_batch_from_harvests(
  p_code text,
  p_coffee_type text,
  p_harvest_ids uuid[],
  p_lot_id uuid default null,
  p_process_date date default null,
  p_notes text default null
)
returns public.coffee_batches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_code text;
  v_type text;
  v_batch_id uuid;
  v_updated_count integer;
  v_result public.coffee_batches%rowtype;
begin
  v_role := public.current_user_role();
  if v_role not in ('admin', 'encargado') then
    raise exception 'No tienes permisos para crear tandas.';
  end if;

  v_code := trim(coalesce(p_code, ''));
  v_type := trim(coalesce(p_coffee_type, ''));

  if v_code = '' or v_type = '' then
    raise exception 'Código y tipo de café son obligatorios.';
  end if;

  if coalesce(array_length(p_harvest_ids, 1), 0) = 0 then
    raise exception 'Selecciona al menos una recolección para agrupar en la tanda.';
  end if;

  insert into public.coffee_types (name, sort_order)
  values (v_type, 100)
  on conflict (name) do nothing;

  insert into public.coffee_batches (
    code,
    coffee_type,
    lot_id,
    process_date,
    initial_kilos,
    available_kilos,
    notes,
    created_by
  )
  values (
    v_code,
    v_type,
    p_lot_id,
    coalesce(p_process_date, (now() at time zone 'America/Bogota')::date),
    0,
    0,
    nullif(trim(coalesce(p_notes, '')), ''),
    auth.uid()
  )
  returning id into v_batch_id;

  update public.harvests
  set batch_id = v_batch_id
  where id = any(p_harvest_ids)
    and batch_id is null;

  get diagnostics v_updated_count = row_count;
  if v_updated_count = 0 then
    raise exception 'Las recolecciones seleccionadas ya estaban asignadas a una tanda.';
  end if;

  select * into v_result
  from public.coffee_batches
  where id = v_batch_id;

  return v_result;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. RPCs: Registrar y anular pago final a recolector (sin adelantos)
-- ----------------------------------------------------------------------------
create or replace function public.pay_worker_harvests(
  p_worker_id uuid,
  p_harvest_ids uuid[],
  p_date date default null,
  p_payment_method text default 'efectivo',
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_ids uuid[];
  v_count integer;
  v_total numeric(12,2);
  v_payment_id uuid;
begin
  v_role := public.current_user_role();
  if v_role not in ('admin', 'encargado') then
    raise exception 'No tienes permisos para registrar pagos.';
  end if;

  select array_agg(distinct u)
  into v_ids
  from unnest(coalesce(p_harvest_ids, array[]::uuid[])) as u;

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    raise exception 'Selecciona al menos una recolección pendiente para pagar.';
  end if;

  if p_payment_method not in ('efectivo', 'transferencia', 'otro') then
    raise exception 'Medio de pago inválido.';
  end if;

  perform 1
  from public.harvests
  where id = any(v_ids)
  for update;

  select count(*), coalesce(sum(total_to_pay), 0)
  into v_count, v_total
  from public.harvests
  where id = any(v_ids)
    and worker_id = p_worker_id
    and paid = false;

  if v_count <> array_length(v_ids, 1) then
    raise exception 'Algunas recolecciones ya fueron pagadas o no pertenecen al recolector.';
  end if;

  if v_total <= 0 then
    raise exception 'El valor total a pagar debe ser mayor a $0. Verifica las tarifas por kilo.';
  end if;

  insert into public.payments (
    date,
    worker_id,
    amount,
    payment_method,
    notes,
    created_by
  )
  values (
    coalesce(p_date, (now() at time zone 'America/Bogota')::date),
    p_worker_id,
    v_total,
    p_payment_method,
    nullif(trim(coalesce(p_notes, '')), ''),
    auth.uid()
  )
  returning id into v_payment_id;

  update public.harvests
  set
    paid = true,
    payment_id = v_payment_id,
    paid_at = now()
  where id = any(v_ids);

  return v_payment_id;
end;
$$;

create or replace function public.delete_payment_safe(p_payment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  v_role := public.current_user_role();
  if v_role not in ('admin', 'encargado') then
    raise exception 'No tienes permisos para anular pagos.';
  end if;

  update public.harvests
  set
    paid = false,
    payment_id = null,
    paid_at = null
  where payment_id = p_payment_id;

  delete from public.payments
  where id = p_payment_id;

  if not found then
    raise exception 'Pago no encontrado.';
  end if;
end;
$$;
