import { useMemo, useState, type ComponentType } from 'react';
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Landmark,
  LineChart,
  LogOut,
  MoreHorizontal,
  Package,
  Receipt,
  Scale,
  ShoppingBag,
  UserCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ROLE_LABELS, type AppTab, type UserRole } from '../types/database';
import { CoffeeMetricsPanel } from './CoffeeMetricsPanel';
import { CoffeePanel } from './CoffeePanel';
import { ExpensesPanel } from './ExpensesPanel';
import { FinancePanel } from './FinancePanel';
import { HarvestsPanel } from './HarvestsPanel';
import { InvestmentsPanel } from './InvestmentsPanel';
import { SalesPanel } from './SalesPanel';
import { UsersPanel } from './UsersPanel';
import { WorkersPanel } from './WorkersPanel';
import { AvatarInitials } from './ui/AvatarInitials';
import { BottomSheet } from './ui/BottomSheet';

interface TabConfig {
  id: AppTab;
  label: string;
  pageTitle: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
  allowedRoles: UserRole[];
  primary: boolean;
}

const ALL_TABS: TabConfig[] = [
  {
    id: 'recoleccion',
    label: 'Recoger',
    pageTitle: 'Recolección',
    description: 'Kilos diarios recogidos por ayudante.',
    icon: Scale,
    allowedRoles: ['admin', 'encargado', 'operativo'],
    primary: true,
  },
  {
    id: 'cafe',
    label: 'Café',
    pageTitle: 'Café',
    description: 'Tandas, procesos, inventario y lotes.',
    icon: Package,
    allowedRoles: ['admin', 'encargado'],
    primary: true,
  },
  {
    id: 'gastos',
    label: 'Gastos',
    pageTitle: 'Gastos',
    description: 'Salidas por categoría y fecha.',
    icon: Receipt,
    allowedRoles: ['admin', 'encargado', 'operativo'],
    primary: true,
  },
  {
    id: 'ventas',
    label: 'Ventas',
    pageTitle: 'Ventas',
    description: 'Ventas por kilo y descuento de inventario.',
    icon: ShoppingBag,
    allowedRoles: ['admin', 'encargado'],
    primary: true,
  },
  {
    id: 'metricas_cafe',
    label: 'Métricas',
    pageTitle: 'Métricas de café',
    description: 'Gráficas de cereza, lavado, rendimiento y lotes.',
    icon: LineChart,
    allowedRoles: ['admin', 'encargado'],
    primary: false,
  },
  {
    id: 'recolectores',
    label: 'Ayudantes',
    pageTitle: 'Ayudantes',
    description: 'Personas, entregas acumuladas y pagos.',
    icon: UserCheck,
    allowedRoles: ['admin', 'encargado'],
    primary: false,
  },
  {
    id: 'finanzas',
    label: 'Finanzas',
    pageTitle: 'Finanzas',
    description: 'Balance general, gráficas y exportación.',
    icon: BarChart3,
    allowedRoles: ['admin'],
    primary: false,
  },
  {
    id: 'inversiones',
    label: 'Inversiones',
    pageTitle: 'Inversiones',
    description: 'Maquinaria e infraestructura aparte de gastos.',
    icon: Landmark,
    allowedRoles: ['admin'],
    primary: false,
  },
  {
    id: 'usuarios',
    label: 'Equipo',
    pageTitle: 'Equipo autorizado',
    description: 'Quién puede entrar a la aplicación.',
    icon: Users,
    allowedRoles: ['admin'],
    primary: false,
  },
];

export function AppShell() {
  const { profile, signOut } = useAuth();
  const role = profile?.role ?? 'operativo';

  const allowedTabs = useMemo(
    () => ALL_TABS.filter((t) => t.allowedRoles.includes(role)),
    [role]
  );

  const primaryTabs = useMemo(
    () => allowedTabs.filter((t) => t.primary),
    [allowedTabs]
  );

  const secondaryTabs = useMemo(
    () => allowedTabs.filter((t) => !t.primary),
    [allowedTabs]
  );

  const [activeTab, setActiveTab] = useState<AppTab>('recoleccion');
  const [moreOpen, setMoreOpen] = useState(false);

  const safeActiveTab: AppTab = allowedTabs.some((t) => t.id === activeTab)
    ? activeTab
    : (allowedTabs[0]?.id ?? 'recoleccion');

  const currentTabInfo =
    allowedTabs.find((t) => t.id === safeActiveTab) ?? allowedTabs[0];
  const isSecondaryActive = secondaryTabs.some((t) => t.id === safeActiveTab);

  const handleSelectTab = (tabId: AppTab) => {
    setActiveTab(tabId);
    setMoreOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  return (
    <div className="min-h-dvh bg-[#f4f5f3] text-[#111814]">
      {/* Clean native-style top header */}
      <header className="pt-safe sticky top-0 z-20 bg-[#f4f5f3]/92 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-md items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-1.5">
            {isSecondaryActive && (
              <button
                type="button"
                onClick={() => handleSelectTab(primaryTabs[0]?.id ?? 'recoleccion')}
                aria-label="Volver al inicio"
                className="-ml-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#111814] active:bg-[#e6e9e4]"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}
            <h1 className="truncate text-[22px] font-extrabold tracking-[-0.025em] text-[#111814]">
              {currentTabInfo?.pageTitle ?? 'Pergamino'}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-label="Abrir menú y cuenta"
            className="flex shrink-0 items-center gap-2 rounded-full transition active:scale-95"
          >
            <AvatarInitials name={profile?.full_name || 'U'} size="sm" />
          </button>
        </div>
      </header>

      <main className="main-bottom-pad mx-auto w-full max-w-md px-4 pt-1">
        {safeActiveTab === 'usuarios' && role === 'admin' ? (
          <UsersPanel />
        ) : safeActiveTab === 'recoleccion' ? (
          <HarvestsPanel />
        ) : safeActiveTab === 'cafe' &&
          (role === 'admin' || role === 'encargado') ? (
          <CoffeePanel />
        ) : safeActiveTab === 'metricas_cafe' &&
          (role === 'admin' || role === 'encargado') ? (
          <CoffeeMetricsPanel />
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
        ) : safeActiveTab === 'inversiones' && role === 'admin' ? (
          <InvestmentsPanel />
        ) : null}
      </main>

      {/* Bottom navigation bar: max 4 primary tabs + Más */}
      <nav
        aria-label="Navegación principal"
        className="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-[#e5e8e3] bg-white/95 backdrop-blur-md"
      >
        <div
          className="mx-auto grid max-w-md px-1 pt-1.5"
          style={{
            gridTemplateColumns: `repeat(${primaryTabs.length + 1}, minmax(0, 1fr))`,
          }}
        >
          {primaryTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = safeActiveTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                className="flex min-h-[54px] flex-col items-center justify-center gap-1 py-1 transition active:scale-95"
              >
                <span
                  className={`flex h-7 w-12 items-center justify-center rounded-full transition ${
                    isActive ? 'bg-[#e6efe9] text-[#173c2d]' : 'text-[#7c8780]'
                  }`}
                >
                  <Icon className="h-[20px] w-[20px]" />
                </span>
                <span
                  className={`text-[11px] leading-none tracking-[-0.01em] ${
                    isActive
                      ? 'font-bold text-[#173c2d]'
                      : 'font-medium text-[#6f7a73]'
                  }`}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className="flex min-h-[54px] flex-col items-center justify-center gap-1 py-1 transition active:scale-95"
          >
            <span
              className={`flex h-7 w-12 items-center justify-center rounded-full transition ${
                isSecondaryActive || moreOpen
                  ? 'bg-[#e6efe9] text-[#173c2d]'
                  : 'text-[#7c8780]'
              }`}
            >
              <MoreHorizontal className="h-[20px] w-[20px]" />
            </span>
            <span
              className={`text-[11px] leading-none tracking-[-0.01em] ${
                isSecondaryActive || moreOpen
                  ? 'font-bold text-[#173c2d]'
                  : 'font-medium text-[#6f7a73]'
              }`}
            >
              Más
            </span>
          </button>
        </div>
      </nav>

      {/* "Más" Bottom Sheet: profile, secondary modules & sign out */}
      <BottomSheet
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="Menú"
      >
        <div className="space-y-4">
          {/* Account header */}
          <div className="flex items-center gap-3 rounded-2xl bg-[#f4f5f3] p-3.5">
            <AvatarInitials name={profile?.full_name || 'Usuario'} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-bold text-[#111814]">
                {profile?.full_name || 'Usuario'}
              </p>
              {profile?.email && (
                <p className="truncate text-xs text-[#5a655e]">
                  {profile.email}
                </p>
              )}
              <span className="mt-1 inline-flex rounded-full bg-[#e6efe9] px-2 py-0.5 text-[11px] font-semibold text-[#173c2d]">
                {ROLE_LABELS[role]}
              </span>
            </div>
          </div>

          {/* Secondary sections allowed for role */}
          {secondaryTabs.length > 0 && (
            <div className="overflow-hidden rounded-2xl bg-[#f8f9f7] divide-y divide-[#e8ebe6]">
              {secondaryTabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = safeActiveTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleSelectTab(tab.id)}
                    className="flex min-h-[64px] w-full items-center gap-3.5 px-4 py-3 text-left transition active:bg-[#eceee9]"
                  >
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        isActive
                          ? 'bg-[#173c2d] text-white'
                          : 'bg-white text-[#173c2d] shadow-[0_1px_2px_rgba(17,24,20,0.06)]'
                      }`}
                    >
                      <Icon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-semibold text-[#111814]">
                        {tab.pageTitle}
                      </p>
                      <p className="truncate text-xs text-[#5a655e]">
                        {tab.description}
                      </p>
                    </div>
                    <ChevronRight className="h-4.5 w-4.5 shrink-0 text-[#9aa39d]" />
                  </button>
                );
              })}
            </div>
          )}

          {/* Sign out */}
          <button
            type="button"
            onClick={() => {
              setMoreOpen(false);
              void signOut();
            }}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-rose-50 px-4 py-3 text-sm font-semibold text-[#be123c] transition active:bg-rose-100"
          >
            <LogOut className="h-4.5 w-4.5" />
            Cerrar sesión
          </button>
        </div>
      </BottomSheet>
    </div>
  );
}
