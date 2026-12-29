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

export type PaymentMethod = 'efectivo' | 'transferencia' | 'otro';

export interface Lot {
  id: string;
  name: string;
  variety: string | null;
  area_ha: number | null;
  active: boolean;
  created_at: string;
}

export interface Worker {
  id: string;
  name: string;
  phone: string | null;
  active: boolean;
  created_at: string;
}

export interface CoffeeType {
  id: string;
  name: string;
  sort_order: number;
  active: boolean;
  created_at: string;
}

export interface CoffeeBatch {
  id: string;
  code: string;
  coffee_type: string;
  source_batch_id: string | null;
  lot_id: string | null;
  process_date: string;
  input_kilos: number | null;
  initial_kilos: number;
  available_kilos: number;
  notes: string | null;
  created_at: string;
}

export interface Harvest {
  id: string;
  date: string;
  worker_id: string;
  lot_id: string | null;
  batch_id: string | null;
  coffee_type: string;
  kilos: number;
  rate_per_kilo?: number;
  total_to_pay?: number;
  paid?: boolean;
  payment_id?: string | null;
  paid_at?: string | null;
  notes: string | null;
  created_at: string;
  created_by: string | null;
}

export interface Payment {
  id: string;
  date: string;
  worker_id: string;
  amount: number;
  payment_method: PaymentMethod;
  notes: string | null;
  created_at: string;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  active: boolean;
  created_at: string;
}

export interface Expense {
  id: string;
  date: string;
  category_id: string | null;
  category_name: string;
  description: string;
  amount: number;
  payment_method: PaymentMethod;
  notes: string | null;
  created_at: string;
  created_by: string | null;
}

export interface InvestmentCategory {
  id: string;
  name: string;
  active: boolean;
  created_at: string;
}

export interface Investment {
  id: string;
  date: string;
  category_id: string | null;
  category_name: string;
  description: string;
  amount: number;
  payment_method: PaymentMethod;
  supplier: string | null;
  notes: string | null;
  created_at: string;
  created_by: string | null;
}

export interface Sale {
  id: string;
  date: string;
  payment_date: string;
  payment_method: PaymentMethod;
  batch_id: string | null;
  coffee_type: string;
  kilos: number;
  unit_price: number;
  total_amount: number;
  buyer_name: string;
  notes: string | null;
  created_at: string;
  created_by: string | null;
}

export interface OwnerFinancialSummary {
  sales_total: number;
  sales_kilos: number;
  sales_count: number;
  expenses_total: number;
  expenses_count: number;
  payments_total: number;
  payments_count: number;
  investments_total?: number;
  investments_count?: number;
  harvested_kilos: number;
  harvested_total: number;
  unpaid_total: number;
  unpaid_kilos: number;
  net_profit: number;
  avg_sale_price_per_kilo: number;
  cost_per_harvested_kilo: number;
  expenses_by_category: Array<{
    category_name: string;
    total: number;
    count: number;
  }>;
  investments_by_category?: Array<{
    category_name: string;
    total: number;
    count: number;
  }>;
  sales_by_type: Array<{
    coffee_type: string;
    kilos: number;
    total: number;
    count: number;
  }>;
  monthly_series: Array<{
    month: string;
    income: number;
    expenses: number;
    payments: number;
    net: number;
  }>;
}

export type AppTab =
  | 'recoleccion'
  | 'cafe'
  | 'metricas_cafe'
  | 'recolectores'
  | 'gastos'
  | 'ventas'
  | 'finanzas'
  | 'inversiones'
  | 'usuarios';

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Dueño (Admin)',
  encargado: 'Encargado',
  operativo: 'Operativo',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  otro: 'Otro',
};
