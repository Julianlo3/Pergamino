-- ============================================================================
-- Pergamino — Migración 002: Lista blanca de correos + Google OAuth (Fase 1)
-- ============================================================================

-- 1. Tabla de correos autorizados (manejada solo por admin)
create table if not exists public.allowed_emails (
  email text primary key,
  full_name text not null default '',
  role text not null default 'operativo' check (role in ('admin', 'encargado', 'operativo')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) default auth.uid(),
  constraint allowed_emails_lowercase check (email = lower(trim(email)))
);

alter table public.allowed_emails enable row level security;

drop policy if exists "allowed_emails_admin_all" on public.allowed_emails;
create policy "allowed_emails_admin_all" on public.allowed_emails
  for all using (
    public.current_user_role() = 'admin'
  ) with check (
    public.current_user_role() = 'admin'
  );

-- Migrar a la lista blanca cualquier perfil existente de la migración 001
insert into public.allowed_emails (email, full_name, role, active)
select
  lower(trim(email)),
  coalesce(full_name, ''),
  role,
  active
from public.profiles
where email is not null and trim(email) <> ''
on conflict (email) do nothing;

-- 2. Actualizar trigger de creación de usuario para exigir lista blanca
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_email text;
  whitelist_row public.allowed_emails%rowtype;
begin
  normalized_email := lower(trim(coalesce(new.email, '')));

  if normalized_email = '' then
    raise exception 'Acceso denegado: la cuenta no tiene correo válido.';
  end if;

  select *
  into whitelist_row
  from public.allowed_emails
  where email = normalized_email
    and active = true
  limit 1;

  if not found then
    raise exception 'Acceso denegado: el correo % no está en la lista blanca.', normalized_email;
  end if;

  insert into public.profiles (id, email, full_name, role, active)
  values (
    new.id,
    normalized_email,
    coalesce(
      nullif(trim(whitelist_row.full_name), ''),
      nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
      split_part(normalized_email, '@', 1)
    ),
    whitelist_row.role,
    whitelist_row.active
  )
  on conflict (id) do update
    set
      email = excluded.email,
      role = excluded.role,
      active = excluded.active;

  return new;
end;
$$;

-- 3. Sincronizar cambios de allowed_emails hacia profiles existentes
create or replace function public.sync_whitelist_to_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    update public.profiles
    set active = false
    where lower(trim(email)) = old.email;
    return old;
  end if;

  update public.profiles
  set
    role = new.role,
    active = new.active,
    full_name = case
      when trim(new.full_name) <> '' then new.full_name
      else full_name
    end
  where lower(trim(email)) = new.email;

  return new;
end;
$$;

drop trigger if exists on_allowed_email_change on public.allowed_emails;
create trigger on_allowed_email_change
  after insert or update or delete on public.allowed_emails
  for each row execute function public.sync_whitelist_to_profile();
