-- ============================================================================
-- Pergamino — Migración 006: Limpieza de datos operativos (Solo Admin)
-- - Borra los datos operativos de prueba manteniendo intactos:
--   auth.users, public.profiles, public.allowed_emails,
--   public.coffee_types y public.expense_categories.
-- ============================================================================

create or replace function public.admin_reset_operational_data(
  p_clear_workers_and_lots boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_sales_count integer;
  v_expenses_count integer;
  v_harvests_count integer;
  v_payments_count integer;
  v_batches_count integer;
  v_workers_count integer := 0;
  v_lots_count integer := 0;
begin
  v_role := public.current_user_role();
  if v_role <> 'admin' then
    raise exception 'Acceso denegado: solo el dueño (admin) puede borrar los datos de la finca.';
  end if;

  select count(*) into v_sales_count from public.sales;
  select count(*) into v_expenses_count from public.expenses;
  select count(*) into v_harvests_count from public.harvests;
  select count(*) into v_payments_count from public.payments;
  select count(*) into v_batches_count from public.coffee_batches;

  if p_clear_workers_and_lots then
    select count(*) into v_workers_count from public.workers;
    select count(*) into v_lots_count from public.lots;

    truncate table
      public.sales,
      public.expenses,
      public.harvests,
      public.payments,
      public.coffee_batches,
      public.workers,
      public.lots;
  else
    truncate table
      public.sales,
      public.expenses,
      public.harvests,
      public.payments,
      public.coffee_batches;
  end if;

  return jsonb_build_object(
    'sales', v_sales_count,
    'expenses', v_expenses_count,
    'harvests', v_harvests_count,
    'payments', v_payments_count,
    'batches', v_batches_count,
    'workers', v_workers_count,
    'lots', v_lots_count
  );
end;
$$;
