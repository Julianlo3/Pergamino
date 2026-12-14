import { useMemo, useState, type ComponentType } from 'react';
import {
  BarChart3,
  Coffee,
  LogOut,
  Package,
  Receipt,
  Scale,
  ShoppingBag,
  UserCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ROLE_LABELS, type AppTab, type UserRole } from '../types/database';
import { CoffeePanel } from './CoffeePanel';
import { ExpensesPanel } from './ExpensesPanel';
import { FinancePanel } from './FinancePanel';
import { HarvestsPanel } from './HarvestsPanel';
import { SalesPanel } from './SalesPanel';
import { UsersPanel } from './UsersPanel';
import { WorkersPanel } from './WorkersPanel';

interface TabConfig {
  id: AppTab;
  label: string;
  icon: ComponentType<{ className?: string }>;
  allowedRoles: UserRole[];
  phaseLabel: string;
  description: string;
}

const ALL_TABS: TabConfig[] = [
  {
    id: 'recoleccion',
    label: 'Recoger',
    icon: Scale,
    allowedRoles: ['admin', 'encargado', 'operativo'],
    phaseLabel: 'Fase 2',
    description:
      'Registro diario de kilos recogidos por trabajador y tarifa variable por kilo.',
  },
  {
    id: 'cafe',
    label: 'Café',
    icon: Package,
    allowedRoles: ['admin', 'encargado'],
    phaseLabel: 'Fase 2',
    description:
      'Control por tandas/general (cereza, secado, molienda) y gestión de lotes.',
  },
  {
    id: 'recolectores',
    label: 'Ayudante',
    icon: UserCheck,
    allowedRoles: ['admin', 'encargado'],
    phaseLabel: 'Fase 2',
    description:
      'Ayudantes y recolectores: personas, resumen de kilos, historial de entregas y pagos finales.',
  },
  {
    id: 'gastos',
    label: 'Gastos',
    icon: Receipt,
    allowedRoles: ['admin', 'encargado', 'operativo'],
    phaseLabel: 'Fase 3',
    description:
      'Registro de gastos con categorías (guadaña, insumos, etc.). El rol operativo solo ve sus propios gastos menores.',
  },
  {
    id: 'ventas',
    label: 'Ventas',
    icon: ShoppingBag,
    allowedRoles: ['admin', 'encargado'],
    phaseLabel: 'Fase 3',
    description:
      'Ventas de contado por kilos, fecha y medio de pago, con descuento automático del inventario. El encargado solo ve ventas de hoy.',
  },
  {
    id: 'finanzas',
    label: 'Finanzas',
    icon: BarChart3,
    allowedRoles: ['admin'],
    phaseLabel: 'Fase 4',
    description:
      'Tablero exclusivo del Dueño: ingresos, gastos, nómina, ganancia neta y exportación CSV/Excel.',
  },
];

export function AppShell() {
  const { profile, signOut } = useAuth();
  const role = profile?.role ?? 'operativo';

  const visibleTabs = useMemo(
    () => ALL_TABS.filter((t) => t.allowedRoles.includes(role)),
    [role]
  );

  const [activeTab, setActiveTab] = useState<AppTab>('recoleccion');

  const safeActiveTab =
    activeTab === 'usuarios' && role === 'admin'
      ? 'usuarios'
      : visibleTabs.some((t) => t.id === activeTab)
        ? activeTab
        : (visibleTabs[0]?.id ?? 'recoleccion');

  const currentTabInfo = ALL_TABS.find((t) => t.id === safeActiveTab);

  return (
    <div className="min-h-dvh bg-[#faf7f2] pb-24 text-stone-900">
      <header className="sticky top-0 z-20 border-b border-emerald-900/20 bg-[#1b4332] px-4 py-3 text-[#faf7f2] shadow-xs">
        <div className="mx-auto flex max-w-md items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#2d6a4f]">
              <Coffee className="h-5 w-5 text-[#f4d3a1]" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold leading-tight">
                {profile?.full_name || 'Usuario'}
              </p>
              <p className="text-[11px] font-medium text-[#b7e4c7]">
                {ROLE_LABELS[role]}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {role === 'admin' && (
              <button
                type="button"
                onClick={() =>
                  setActiveTab(
                    safeActiveTab === 'usuarios' ? 'recoleccion' : 'usuarios'
                  )
                }
                aria-label="Gestionar equipo"
                className={`flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  safeActiveTab === 'usuarios'
                    ? 'bg-[#f4d3a1] text-[#1b4332]'
                    : 'bg-[#2d6a4f] text-white active:bg-[#245540]'
                }`}
              >
                <Users className="h-4 w-4" />
                Equipo
              </button>
            )}
            <button
              type="button"
              onClick={() => void signOut()}
              aria-label="Cerrar sesión"
              className="flex min-h-[40px] items-center gap-1 rounded-xl bg-[#143326] px-2.5 py-1.5 text-xs font-semibold text-[#d8f3dc] active:bg-black/30"
            >
              <LogOut className="h-4 w-4" />
              Salir
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-md px-4 pt-4">
        {safeActiveTab === 'usuarios' && role === 'admin' ? (
          <UsersPanel />
        ) : safeActiveTab === 'recoleccion' ? (
          <HarvestsPanel />
        ) : safeActiveTab === 'cafe' &&
          (role === 'admin' || role === 'encargado') ? (
          <CoffeePanel />
        ) : safeActiveTab === 'recolectores' &&
          (role === 'admin' || role === 'encargado') ? (
          <WorkersPanel />
        ) : safeActiveTab === 'gastos' ? (
          <ExpensesPanel />
        ) : safeActiveTab === 'ventas' &&
          (role === 'admin' || role === 'encargado') ? (
          <SalesPanel />
        ) : safeActiveTab === 'finanzas' && role === 'admin' ? (
          <FinancePanel />
        ) : (
          currentTabInfo && (
            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-[#e9f5ee] px-2.5 py-1 text-xs font-semibold text-[#1b4332]">
                  {currentTabInfo.phaseLabel}
                </span>
                <span className="text-xs font-medium text-stone-400">
                  Rol activo: {ROLE_LABELS[role]}
                </span>
              </div>

              <h1 className="mt-3 text-xl font-bold text-stone-900">
                Módulo: {currentTabInfo.label}
              </h1>
              <p className="mt-2 text-sm text-stone-600">
                {currentTabInfo.description}
              </p>

              <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-xs text-stone-600">
                <p className="font-semibold text-stone-800">
                  Próxima fase por activar
                </p>
                <p className="mt-1">
                  Sesión iniciada correctamente. Este módulo se habilitará en la{' '}
                  {currentTabInfo.phaseLabel}.
                </p>
              </div>
            </section>
          )
        )}
      </main>

      <nav
        aria-label="Navegación principal"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-white/95 backdrop-blur"
      >
        <div
          className="mx-auto grid max-w-md"
          style={{
            gridTemplateColumns: `repeat(${visibleTabs.length}, minmax(0, 1fr))`,
          }}
        >
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = safeActiveTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex min-h-[60px] flex-col items-center justify-center gap-1 px-0.5 py-2 font-semibold transition ${
                  visibleTabs.length >= 6 ? 'text-[10px]' : 'text-[11px]'
                } ${
                  isActive
                    ? 'text-[#1b4332]'
                    : 'text-stone-400 active:text-stone-700'
                }`}
              >
                <Icon
                  className={`h-5 w-5 ${
                    isActive ? 'text-[#1b4332]' : 'text-stone-400'
                  }`}
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
