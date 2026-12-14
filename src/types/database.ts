export type UserRole = 'admin' | 'encargado' | 'operativo';

export interface Profile {
  id: string;
  email: string | null;
  full_name: string;
  role: UserRole;
  active: boolean;
  created_at: string;
}

export interface AllowedEmail {
  email: string;
  full_name: string;
  role: UserRole;
  active: boolean;
  created_at: string;
}

export type AppTab =
  | 'recoleccion'
  | 'cafe'
  | 'gastos'
  | 'ventas'
  | 'finanzas'
  | 'usuarios';

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Dueño (Admin)',
  encargado: 'Encargado',
  operativo: 'Operativo',
};
