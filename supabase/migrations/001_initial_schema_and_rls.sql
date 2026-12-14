-- ============================================================================
-- Pergamino — Migración inicial: Esquema completo + Seguridad RLS (Fase 1)
-- Zona horaria operativa: America/Bogota (Colombia)
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Tabla de perfiles de usuario (RBAC)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text not null default '',
  role text not null default 'operativo' check (role in ('admin', 'encargado', 'operativo')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 2. Funciones auxiliares de seguridad (evitan recursión en RLS)
-- ----------------------------------------------------------------------------
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role
  from public.profiles
  where id = auth.uid()
    and active = true
  limit 1;
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and active = true
  );
$$;

-- Trigger para crear perfil automáticamente cuando se crea un usuario en Auth
-- Por seguridad, siempre inicia con rol 'operativo'; el admin lo promueve si aplica.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role, active)
  values (
    new.id,
    new.email,
    coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(coalesce(new.email, 'usuario'), '@', 1)),
    'operativo',
    true
  )
  on conflict (id) do update
    set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 3. Tablas operativas de la finca
-- ----------------------------------------------------------------------------

-- Lotes de la finca
create table if not exists public.lots (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  variety text,
  area_ha numeric(8,2) check (area_ha is null or area_ha >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) default auth.uid()
);

-- Recolectores (modelo simple: nombre, teléfono y estado)
create table if not exists public.workers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) default auth.uid()
);

-- Tandas de café (control por tanda y saldo general por tipo manual)
create table if not exists public.coffee_batches (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  coffee_type text not null,
  source_batch_id uuid references public.coffee_batches(id) on delete set null,
  lot_id uuid references public.lots(id) on delete set null,
  process_date date not null default ((now() at time zone 'America/Bogota')::date),
  input_kilos numeric(10,2) check (input_kilos is null or input_kilos >= 0),
  initial_kilos numeric(10,2) not null check (initial_kilos >= 0),
  available_kilos numeric(10,2) not null check (available_kilos >= 0),
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) default auth.uid()
);

-- Pagos finales a recolectores (sin adelantos)
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  date date not null default ((now() at time zone 'America/Bogota')::date),
  worker_id uuid not null references public.workers(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  payment_method text not null default 'efectivo' check (payment_method in ('efectivo', 'transferencia', 'otro')),
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) default auth.uid()
);

-- Recolección diaria por recolector (tarifa variable por kilo)
create table if not exists public.harvests (
  id uuid primary key default gen_random_uuid(),
  date date not null default ((now() at time zone 'America/Bogota')::date),
  worker_id uuid not null references public.workers(id) on delete restrict,
  lot_id uuid references public.lots(id) on delete set null,
  batch_id uuid references public.coffee_batches(id) on delete set null,
  coffee_type text not null default 'Cereza',
  kilos numeric(10,2) not null check (kilos > 0),
  rate_per_kilo numeric(12,2) not null check (rate_per_kilo >= 0),
  total_to_pay numeric(12,2) generated always as (round(kilos * rate_per_kilo, 2)) stored,
  paid boolean not null default false,
  payment_id uuid references public.payments(id) on delete set null,
  paid_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) default auth.uid()
);

-- Categorías / etiquetas de gastos
create table if not exists public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) default auth.uid()
);

-- Gastos de la finca (incluye guadaña, jornales y gastos menores)
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  date date not null default ((now() at time zone 'America/Bogota')::date),
  category_id uuid references public.expense_categories(id) on delete set null,
  category_name text not null,
  description text not null,
  amount numeric(12,2) not null check (amount > 0),
  payment_method text not null default 'efectivo' check (payment_method in ('efectivo', 'transferencia', 'otro')),
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) default auth.uid()
);

-- Ventas de café (solo por kilos y siempre de contado)
create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  date date not null default ((now() at time zone 'America/Bogota')::date),
  payment_date date not null default ((now() at time zone 'America/Bogota')::date),
  payment_method text not null default 'efectivo' check (payment_method in ('efectivo', 'transferencia', 'otro')),
  batch_id uuid references public.coffee_batches(id) on delete set null,
  coffee_type text not null,
  kilos numeric(10,2) not null check (kilos > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  total_amount numeric(12,2) generated always as (round(kilos * unit_price, 2)) stored,
  buyer_name text not null,
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) default auth.uid()
);

-- Índices útiles para consultas frecuentes desde celular
create index if not exists idx_harvests_date on public.harvests(date desc);
create index if not exists idx_harvests_worker_paid on public.harvests(worker_id, paid);
create index if not exists idx_payments_date on public.payments(date desc);
create index if not exists idx_expenses_date on public.expenses(date desc);
create index if not exists idx_sales_date on public.sales(date desc);
create index if not exists idx_coffee_batches_type on public.coffee_batches(coffee_type);

-- Categorías iniciales sugeridas
insert into public.expense_categories (name) values
  ('Guadaña / Jornales'),
  ('Fertilizantes'),
  ('Insumos'),
  ('Transporte'),
  ('Alimentación'),
  ('Mantenimiento'),
  ('Otros')
on conflict (name) do nothing;

-- ----------------------------------------------------------------------------
-- 4. Habilitar Row Level Security (RLS) en TODAS las tablas
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.lots enable row level security;
alter table public.workers enable row level security;
alter table public.coffee_batches enable row level security;
alter table public.payments enable row level security;
alter table public.harvests enable row level security;
alter table public.expense_categories enable row level security;
alter table public.expenses enable row level security;
alter table public.sales enable row level security;

-- ---- POLICIES: profiles ----
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles
  for select using (
    id = auth.uid() or public.current_user_role() = 'admin'
  );

drop policy if exists "profiles_insert_admin" on public.profiles;
create policy "profiles_insert_admin" on public.profiles
  for insert with check (
    public.current_user_role() = 'admin'
  );

drop policy if exists "profiles_update_admin" on public.profiles;
create policy "profiles_update_admin" on public.profiles
  for update using (
    public.current_user_role() = 'admin'
  ) with check (
    public.current_user_role() = 'admin'
  );

drop policy if exists "profiles_delete_admin" on public.profiles;
create policy "profiles_delete_admin" on public.profiles
  for delete using (
    public.current_user_role() = 'admin'
  );

-- ---- POLICIES: lots ----
drop policy if exists "lots_select_active" on public.lots;
create policy "lots_select_active" on public.lots
  for select using (public.is_active_user());

drop policy if exists "lots_write_admin_encargado" on public.lots;
create policy "lots_write_admin_encargado" on public.lots
  for all using (
    public.current_user_role() in ('admin', 'encargado')
  ) with check (
    public.current_user_role() in ('admin', 'encargado')
  );

-- ---- POLICIES: workers ----
drop policy if exists "workers_select_active" on public.workers;
create policy "workers_select_active" on public.workers
  for select using (public.is_active_user());

drop policy if exists "workers_write_admin_encargado" on public.workers;
create policy "workers_write_admin_encargado" on public.workers
  for all using (
    public.current_user_role() in ('admin', 'encargado')
  ) with check (
    public.current_user_role() in ('admin', 'encargado')
  );

-- ---- POLICIES: coffee_batches ----
drop policy if exists "coffee_batches_select_active" on public.coffee_batches;
create policy "coffee_batches_select_active" on public.coffee_batches
  for select using (public.is_active_user());

drop policy if exists "coffee_batches_write_admin_encargado" on public.coffee_batches;
create policy "coffee_batches_write_admin_encargado" on public.coffee_batches
  for all using (
    public.current_user_role() in ('admin', 'encargado')
  ) with check (
    public.current_user_role() in ('admin', 'encargado')
  );

-- ---- POLICIES: harvests ----
drop policy if exists "harvests_select_role" on public.harvests;
create policy "harvests_select_role" on public.harvests
  for select using (
    public.current_user_role() in ('admin', 'encargado')
    or (public.current_user_role() = 'operativo' and created_by = auth.uid())
  );

drop policy if exists "harvests_insert_role" on public.harvests;
create policy "harvests_insert_role" on public.harvests
  for insert with check (
    public.current_user_role() in ('admin', 'encargado')
    or (public.current_user_role() = 'operativo' and created_by = auth.uid())
  );

drop policy if exists "harvests_update_role" on public.harvests;
create policy "harvests_update_role" on public.harvests
  for update using (
    public.current_user_role() in ('admin', 'encargado')
    or (public.current_user_role() = 'operativo' and created_by = auth.uid())
  ) with check (
    public.current_user_role() in ('admin', 'encargado')
    or (public.current_user_role() = 'operativo' and created_by = auth.uid())
  );

drop policy if exists "harvests_delete_role" on public.harvests;
create policy "harvests_delete_role" on public.harvests
  for delete using (
    public.current_user_role() in ('admin', 'encargado')
    or (public.current_user_role() = 'operativo' and created_by = auth.uid())
  );

-- ---- POLICIES: payments (bloqueado totalmente para operativo) ----
drop policy if exists "payments_admin_encargado" on public.payments;
create policy "payments_admin_encargado" on public.payments
  for all using (
    public.current_user_role() in ('admin', 'encargado')
  ) with check (
    public.current_user_role() in ('admin', 'encargado')
  );

-- ---- POLICIES: expense_categories ----
drop policy if exists "expense_categories_select_active" on public.expense_categories;
create policy "expense_categories_select_active" on public.expense_categories
  for select using (public.is_active_user());

drop policy if exists "expense_categories_write_admin_encargado" on public.expense_categories;
create policy "expense_categories_write_admin_encargado" on public.expense_categories
  for all using (
    public.current_user_role() in ('admin', 'encargado')
  ) with check (
    public.current_user_role() in ('admin', 'encargado')
  );

-- ---- POLICIES: expenses (operativo solo ve/crea/edita sus gastos menores) ----
drop policy if exists "expenses_select_role" on public.expenses;
create policy "expenses_select_role" on public.expenses
  for select using (
    public.current_user_role() in ('admin', 'encargado')
    or (public.current_user_role() = 'operativo' and created_by = auth.uid())
  );

drop policy if exists "expenses_insert_role" on public.expenses;
create policy "expenses_insert_role" on public.expenses
  for insert with check (
    public.current_user_role() in ('admin', 'encargado')
    or (public.current_user_role() = 'operativo' and created_by = auth.uid())
  );

drop policy if exists "expenses_update_role" on public.expenses;
create policy "expenses_update_role" on public.expenses
  for update using (
    public.current_user_role() in ('admin', 'encargado')
    or (public.current_user_role() = 'operativo' and created_by = auth.uid())
  ) with check (
    public.current_user_role() in ('admin', 'encargado')
    or (public.current_user_role() = 'operativo' and created_by = auth.uid())
  );

drop policy if exists "expenses_delete_role" on public.expenses;
create policy "expenses_delete_role" on public.expenses
  for delete using (
    public.current_user_role() in ('admin', 'encargado')
    or (public.current_user_role() = 'operativo' and created_by = auth.uid())
  );

-- ---- POLICIES: sales (encargado solo hoy; operativo bloqueado) ----
drop policy if exists "sales_select_role" on public.sales;
create policy "sales_select_role" on public.sales
  for select using (
    public.current_user_role() = 'admin'
    or (
      public.current_user_role() = 'encargado'
      and date = ((now() at time zone 'America/Bogota')::date)
    )
  );

drop policy if exists "sales_insert_role" on public.sales;
create policy "sales_insert_role" on public.sales
  for insert with check (
    public.current_user_role() = 'admin'
    or (
      public.current_user_role() = 'encargado'
      and date = ((now() at time zone 'America/Bogota')::date)
    )
  );

drop policy if exists "sales_update_role" on public.sales;
create policy "sales_update_role" on public.sales
  for update using (
    public.current_user_role() = 'admin'
    or (
      public.current_user_role() = 'encargado'
      and date = ((now() at time zone 'America/Bogota')::date)
    )
  ) with check (
    public.current_user_role() = 'admin'
    or (
      public.current_user_role() = 'encargado'
      and date = ((now() at time zone 'America/Bogota')::date)
    )
  );

drop policy if exists "sales_delete_role" on public.sales;
create policy "sales_delete_role" on public.sales
  for delete using (
    public.current_user_role() = 'admin'
    or (
      public.current_user_role() = 'encargado'
      and date = ((now() at time zone 'America/Bogota')::date)
    )
  );
