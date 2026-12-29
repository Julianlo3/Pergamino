-- ============================================================================
-- Pergamino — Migración 008: Apartado de Inversiones (Solo Dueño / Admin)
-- - Tablas investment_categories e investments protegidas por RLS (solo 'admin')
-- - Separa costos altos (maquinaria, infraestructura, terreno, etc.) de los
--   gastos operativos diarios.
-- - Amplía get_owner_financial_summary con datos informativos de inversiones
--   SIN afectar net_profit ni cost_per_harvested_kilo (mantiene limit 24).
-- - Amplía admin_reset_operational_data con p_clear_investments (default false)
--   para conservar inversiones reales al limpiar datos de prueba.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Categorías / etiquetas configurables de inversiones
-- ----------------------------------------------------------------------------
create table if not exists public.investment_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) default auth.uid()
);

-- ----------------------------------------------------------------------------
-- 2. Inversiones de la finca (registro único, fuera de gastos operativos)
-- ----------------------------------------------------------------------------
create table if not exists public.investments (
  id uuid primary key default gen_random_uuid(),
  date date not null default ((now() at time zone 'America/Bogota')::date),
  category_id uuid references public.investment_categories(id) on delete set null,
  category_name text not null,
  description text not null,
  amount numeric(14,2) not null check (amount > 0),
  payment_method text not null default 'efectivo' check (payment_method in ('efectivo', 'transferencia', 'otro')),
  supplier text,
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) default auth.uid()
);

create index if not exists idx_investments_date on public.investments(date desc);
create index if not exists idx_investments_category on public.investments(category_id);

-- Etiquetas iniciales sugeridas
insert into public.investment_categories (name) values
  ('Maquinaria'),
  ('Infraestructura'),
  ('Beneficiadero'),
  ('Secadero'),
  ('Terreno / Siembra'),
  ('Vehículos'),
  ('Otros')
on conflict (name) do nothing;

-- ----------------------------------------------------------------------------
-- 3. Seguridad RLS estricta: exclusivamente rol 'admin' (Dueño)
-- ----------------------------------------------------------------------------
alter table public.investment_categories enable row level security;
alter table public.investments enable row level security;

drop policy if exists "investment_categories_admin_only" on public.investment_categories;
create policy "investment_categories_admin_only" on public.investment_categories
  for all using (
    public.current_user_role() = 'admin'
  ) with check (
    public.current_user_role() = 'admin'
  );

drop policy if exists "investments_admin_only" on public.investments;
create policy "investments_admin_only" on public.investments
  for all using (
    public.current_user_role() = 'admin'
  ) with check (
    public.current_user_role() = 'admin'
  );

-- ----------------------------------------------------------------------------
-- 4. Actualizar get_owner_financial_summary (bloque informativo de inversiones)
--    IMPORTANTE: NO resta inversiones de net_profit ni cost_per_harvested_kilo
-- ----------------------------------------------------------------------------
create or replace function public.get_owner_financial_summary(
  p_start_date date default null,
  p_end_date date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text;
  v_sales_total numeric(14,2) := 0;
  v_sales_kilos numeric(12,2) := 0;
  v_sales_count integer := 0;
  v_expenses_total numeric(14,2) := 0;
  v_expenses_count integer := 0;
  v_payments_total numeric(14,2) := 0;
  v_payments_count integer := 0;
  v_investments_total numeric(14,2) := 0;
  v_investments_count integer := 0;
  v_harvested_kilos numeric(12,2) := 0;
  v_harvested_total numeric(14,2) := 0;
  v_unpaid_total numeric(14,2) := 0;
  v_unpaid_kilos numeric(12,2) := 0;
  v_expenses_by_cat jsonb := '[]'::jsonb;
  v_investments_by_cat jsonb := '[]'::jsonb;
  v_sales_by_type jsonb := '[]'::jsonb;
  v_monthly_series jsonb := '[]'::jsonb;
begin
  v_role := public.current_user_role();
  if v_role <> 'admin' then
    raise exception 'Acceso denegado: solo el dueño (admin) puede consultar el panel financiero.';
  end if;

  select
    coalesce(sum(total_amount), 0),
    coalesce(sum(kilos), 0),
    count(*)
  into v_sales_total, v_sales_kilos, v_sales_count
  from public.sales
  where (p_start_date is null or date >= p_start_date)
    and (p_end_date is null or date <= p_end_date);

  select
    coalesce(sum(amount), 0),
    count(*)
  into v_expenses_total, v_expenses_count
  from public.expenses
  where (p_start_date is null or date >= p_start_date)
    and (p_end_date is null or date <= p_end_date);

  select
    coalesce(sum(amount), 0),
    count(*)
  into v_payments_total, v_payments_count
  from public.payments
  where (p_start_date is null or date >= p_start_date)
    and (p_end_date is null or date <= p_end_date);

  select
    coalesce(sum(amount), 0),
    count(*)
  into v_investments_total, v_investments_count
  from public.investments
  where (p_start_date is null or date >= p_start_date)
    and (p_end_date is null or date <= p_end_date);

  select
    coalesce(sum(kilos), 0),
    coalesce(sum(total_to_pay), 0),
    coalesce(sum(case when not paid then total_to_pay else 0 end), 0),
    coalesce(sum(case when not paid then kilos else 0 end), 0)
  into v_harvested_kilos, v_harvested_total, v_unpaid_total, v_unpaid_kilos
  from public.harvests
  where (p_start_date is null or date >= p_start_date)
    and (p_end_date is null or date <= p_end_date);

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'category_name', t.category_name,
        'total', t.total,
        'count', t.cnt
      )
      order by t.total desc
    ),
    '[]'::jsonb
  )
  into v_expenses_by_cat
  from (
    select
      category_name,
      sum(amount) as total,
      count(*) as cnt
    from public.expenses
    where (p_start_date is null or date >= p_start_date)
      and (p_end_date is null or date <= p_end_date)
    group by category_name
  ) t;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'category_name', t.category_name,
        'total', t.total,
        'count', t.cnt
      )
      order by t.total desc
    ),
    '[]'::jsonb
  )
  into v_investments_by_cat
  from (
    select
      category_name,
      sum(amount) as total,
      count(*) as cnt
    from public.investments
    where (p_start_date is null or date >= p_start_date)
      and (p_end_date is null or date <= p_end_date)
    group by category_name
  ) t;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'coffee_type', t.coffee_type,
        'kilos', t.kilos,
        'total', t.total,
        'count', t.cnt
      )
      order by t.total desc
    ),
    '[]'::jsonb
  )
  into v_sales_by_type
  from (
    select
      coffee_type,
      sum(kilos) as kilos,
      sum(total_amount) as total,
      count(*) as cnt
    from public.sales
    where (p_start_date is null or date >= p_start_date)
      and (p_end_date is null or date <= p_end_date)
    group by coffee_type
  ) t;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'month', m.month_key,
        'income', m.income,
        'expenses', m.expenses,
        'payments', m.payments,
        'net', m.income - m.expenses - m.payments
      )
      order by m.month_key asc
    ),
    '[]'::jsonb
  )
  into v_monthly_series
  from (
    with months as (
      select to_char(date_trunc('month', date), 'YYYY-MM') as month_key
      from public.sales
      where (p_start_date is null or date >= p_start_date)
        and (p_end_date is null or date <= p_end_date)
      union
      select to_char(date_trunc('month', date), 'YYYY-MM') as month_key
      from public.expenses
      where (p_start_date is null or date >= p_start_date)
        and (p_end_date is null or date <= p_end_date)
      union
      select to_char(date_trunc('month', date), 'YYYY-MM') as month_key
      from public.payments
      where (p_start_date is null or date >= p_start_date)
        and (p_end_date is null or date <= p_end_date)
    ),
    s as (
      select to_char(date_trunc('month', date), 'YYYY-MM') as mk, sum(total_amount) as total
      from public.sales
      where (p_start_date is null or date >= p_start_date)
        and (p_end_date is null or date <= p_end_date)
      group by 1
    ),
    e as (
      select to_char(date_trunc('month', date), 'YYYY-MM') as mk, sum(amount) as total
      from public.expenses
      where (p_start_date is null or date >= p_start_date)
        and (p_end_date is null or date <= p_end_date)
      group by 1
    ),
    p as (
      select to_char(date_trunc('month', date), 'YYYY-MM') as mk, sum(amount) as total
      from public.payments
      where (p_start_date is null or date >= p_start_date)
        and (p_end_date is null or date <= p_end_date)
      group by 1
    )
    select
      months.month_key,
      coalesce(s.total, 0) as income,
      coalesce(e.total, 0) as expenses,
      coalesce(p.total, 0) as payments
    from months
    left join s on s.mk = months.month_key
    left join e on e.mk = months.month_key
    left join p on p.mk = months.month_key
    order by months.month_key desc
    limit 24
  ) m;

  return jsonb_build_object(
    'sales_total', v_sales_total,
    'sales_kilos', v_sales_kilos,
    'sales_count', v_sales_count,
    'expenses_total', v_expenses_total,
    'expenses_count', v_expenses_count,
    'payments_total', v_payments_total,
    'payments_count', v_payments_count,
    'investments_total', v_investments_total,
    'investments_count', v_investments_count,
    'harvested_kilos', v_harvested_kilos,
    'harvested_total', v_harvested_total,
    'unpaid_total', v_unpaid_total,
    'unpaid_kilos', v_unpaid_kilos,
    'net_profit', v_sales_total - v_expenses_total - v_payments_total,
    'avg_sale_price_per_kilo', case when v_sales_kilos > 0 then round(v_sales_total / v_sales_kilos, 2) else 0 end,
    'cost_per_harvested_kilo', case when v_harvested_kilos > 0 then round((v_expenses_total + v_payments_total) / v_harvested_kilos, 2) else 0 end,
    'expenses_by_category', v_expenses_by_cat,
    'investments_by_category', v_investments_by_cat,
    'sales_by_type', v_sales_by_type,
    'monthly_series', v_monthly_series
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Actualizar admin_reset_operational_data (conserva inversiones por defecto)
--    Se elimina primero la firma previa (1 parámetro) para evitar sobrecargas
--    ambiguas al invocar vía RPC.
-- ----------------------------------------------------------------------------
drop function if exists public.admin_reset_operational_data(boolean);

create or replace function public.admin_reset_operational_data(
  p_clear_workers_and_lots boolean default true,
  p_clear_investments boolean default false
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
  v_investments_count integer := 0;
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

  if p_clear_investments then
    select count(*) into v_investments_count from public.investments;
    truncate table public.investments;
  end if;

  return jsonb_build_object(
    'sales', v_sales_count,
    'expenses', v_expenses_count,
    'harvests', v_harvests_count,
    'payments', v_payments_count,
    'batches', v_batches_count,
    'workers', v_workers_count,
    'lots', v_lots_count,
    'investments', v_investments_count
  );
end;
$$;
