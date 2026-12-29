import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  AlertCircle,
  Calendar,
  ChevronDown,
  ChevronUp,
  Download,
  Edit3,
  Landmark,
  RefreshCw,
  SlidersHorizontal,
  Tag,
  Trash2,
} from 'lucide-react';
import { downloadCsv } from '../lib/csv';
import {
  formatCOP,
  formatDateShort,
  getBogotaDaysAgo,
  getBogotaToday,
  parsePositiveNumber,
} from '../lib/format';
import { supabase } from '../lib/supabase';
import {
  PAYMENT_METHOD_LABELS,
  type Investment,
  type InvestmentCategory,
  type PaymentMethod,
} from '../types/database';
import { ConfirmDialog } from './ConfirmDialog';
import { BottomSheet } from './ui/BottomSheet';
import { groupByDate } from './ui/dateLabel';
import { Fab } from './ui/Fab';
import { FilterChips } from './ui/FilterChips';
import { EmptyState, ListSkeleton } from './ui/ListStates';
import {
  MonthYearPicker,
  buildYearOptions,
  formatMonthYearLabel,
  getCurrentBogotaMonthYear,
  getMonthDateBounds,
} from './ui/MonthYearPicker';
import { SegmentedControl } from './ui/SegmentedControl';
import { Toast } from './ui/Toast';

type DateRangeFilter = 'all' | 'year' | '12m' | 'month_year' | 'custom';
type GroupMode = 'category' | 'date';

interface InvestmentPayload {
  date: string;
  category_id: string | null;
  category_name: string;
  description: string;
  amount: number;
  payment_method: PaymentMethod;
  supplier: string | null;
  notes: string | null;
}

type PendingConfirm =
  | { kind: 'update'; id: string; payload: InvestmentPayload }
  | { kind: 'delete'; item: Investment };

export function InvestmentsPanel() {
  const [investments, setInvestments] = useState<Investment[]>([]);
  const [categories, setCategories] = useState<InvestmentCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Gestor de etiquetas
  const [showCatManager, setShowCatManager] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  // Filtros y modo de agrupación
  const [groupMode, setGroupMode] = useState<GroupMode>('category');
  const [expandedCategories, setExpandedCategories] = useState<
    Record<string, boolean>
  >({});
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>('all');
  const [selectedMonthYear, setSelectedMonthYear] = useState(
    getCurrentBogotaMonthYear
  );
  const [customDate, setCustomDate] = useState(getBogotaToday());
  const [categoryFilter, setCategoryFilter] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Sheets de formulario y detalle
  const [editingItem, setEditingItem] = useState<Investment | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<Investment | null>(null);
  const [sessionSavedCount, setSessionSavedCount] = useState(0);
  const amountRef = useRef<HTMLInputElement>(null);

  const [date, setDate] = useState(getBogotaToday());
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>('transferencia');
  const [supplier, setSupplier] = useState('');
  const [notes, setNotes] = useState('');

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(
    null
  );

  const fetchData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [invRes, catRes] = await Promise.all([
      supabase
        .from('investments')
        .select(
          'id, date, category_id, category_name, description, amount, payment_method, supplier, notes, created_at, created_by'
        )
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(400),
      supabase
        .from('investment_categories')
        .select('id, name, active, created_at')
        .order('name', { ascending: true }),
    ]);

    if (invRes.error) {
      setError(`No se pudieron cargar las inversiones: ${invRes.error.message}`);
    } else {
      setInvestments((invRes.data ?? []) as Investment[]);
    }

    if (!catRes.error) {
      const loadedCats = (catRes.data ?? []) as InvestmentCategory[];
      setCategories(loadedCats);
      setSelectedCategoryId((prev) => {
        if (prev && loadedCats.some((c) => c.id === prev)) return prev;
        return loadedCats.find((c) => c.active)?.id ?? '';
      });
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const activeCategories = useMemo(
    () => categories.filter((c) => c.active),
    [categories]
  );

  const categoriesMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const resetForm = useCallback(() => {
    setEditingItem(null);
    setDate(getBogotaToday());
    setSelectedCategoryId(activeCategories[0]?.id ?? '');
    setDescription('');
    setAmountInput('');
    setPaymentMethod('transferencia');
    setSupplier('');
    setNotes('');
  }, [activeCategories]);

  const openCreateSheet = () => {
    resetForm();
    setSessionSavedCount(0);
    setError(null);
    setFormOpen(true);
  };

  const closeFormSheet = () => {
    setFormOpen(false);
    setSessionSavedCount(0);
    setError(null);
    resetForm();
  };

  const startEdit = (item: Investment) => {
    setDetailItem(null);
    setEditingItem(item);
    setDate(item.date);
    setSelectedCategoryId(item.category_id ?? '');
    setDescription(item.description);
    setAmountInput(String(item.amount));
    setPaymentMethod(item.payment_method);
    setSupplier(item.supplier ?? '');
    setNotes(item.notes ?? '');
    setError(null);
    setFeedback(null);
    setFormOpen(true);
  };

  const handleAddCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    const clean = newCategoryName.trim();
    if (!clean) return;

    setError(null);
    const { data, error: insertErr } = await supabase
      .from('investment_categories')
      .insert({ name: clean, active: true })
      .select('id, name, active, created_at')
      .single();

    if (insertErr) {
      setError(`No se pudo crear la categoría: ${insertErr.message}`);
      return;
    }

    const created = data as InvestmentCategory;
    setNewCategoryName('');
    setSelectedCategoryId(created.id);
    setFeedback(`Etiqueta "${created.name}" creada.`);
    await fetchData();
  };

  const handleToggleCategory = async (cat: InvestmentCategory) => {
    if (!supabase) return;
    const { error: updateErr } = await supabase
      .from('investment_categories')
      .update({ active: !cat.active })
      .eq('id', cat.id);

    if (updateErr) {
      setError(`No se pudo actualizar la etiqueta: ${updateErr.message}`);
      return;
    }
    await fetchData();
  };

  const submitInvestment = async (keepOpen: boolean) => {
    if (!supabase) return;
    setError(null);
    setFeedback(null);

    const cat = selectedCategoryId
      ? categoriesMap.get(selectedCategoryId)
      : null;
    const categoryName = cat?.name ?? editingItem?.category_name ?? 'Otros';

    const cleanDesc = description.trim();
    if (!cleanDesc) {
      setError('Escribe una descripción corta de la inversión.');
      return;
    }

    const parsedAmount = parsePositiveNumber(amountInput);
    if (!parsedAmount || parsedAmount <= 0) {
      setError('Ingresa un valor mayor a $0.');
      return;
    }

    const payload: InvestmentPayload = {
      date,
      category_id: cat ? cat.id : null,
      category_name: categoryName,
      description: cleanDesc,
      amount: parsedAmount,
      payment_method: paymentMethod,
      supplier: supplier.trim() || null,
      notes: notes.trim() || null,
    };

    if (editingItem) {
      setPendingConfirm({ kind: 'update', id: editingItem.id, payload });
      return;
    }

    setSaving(true);
    const { error: insertErr } = await supabase
      .from('investments')
      .insert(payload);
    setSaving(false);

    if (insertErr) {
      setError(`No se pudo guardar la inversión: ${insertErr.message}`);
      return;
    }

    if (keepOpen) {
      const nextCount = sessionSavedCount + 1;
      setSessionSavedCount(nextCount);
      setAmountInput('');
      setDescription('');
      setSupplier('');
      setNotes('');
      setFeedback(
        `Guardada #${nextCount}: ${formatCOP(parsedAmount)} · ${categoryName}`
      );
      void fetchData();
      window.setTimeout(() => amountRef.current?.focus(), 60);
      return;
    }

    setFormOpen(false);
    setSessionSavedCount(0);
    resetForm();
    setFeedback(
      `Inversión guardada: ${formatCOP(parsedAmount)} · ${categoryName}`
    );
    await fetchData();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await submitInvestment(false);
  };

  const executeConfirm = async () => {
    if (!supabase || !pendingConfirm) return;
    setSaving(true);
    setError(null);
    setFeedback(null);

    if (pendingConfirm.kind === 'update') {
      const { error: updateErr } = await supabase
        .from('investments')
        .update(pendingConfirm.payload)
        .eq('id', pendingConfirm.id);

      if (updateErr) {
        setError(`No se pudo actualizar: ${updateErr.message}`);
      } else {
        setFormOpen(false);
        resetForm();
        setFeedback('Inversión actualizada.');
      }
    } else if (pendingConfirm.kind === 'delete') {
      const { error: deleteErr } = await supabase
        .from('investments')
        .delete()
        .eq('id', pendingConfirm.item.id);

      if (deleteErr) {
        setError(`No se pudo eliminar: ${deleteErr.message}`);
      } else {
        if (editingItem?.id === pendingConfirm.item.id) {
          setFormOpen(false);
          resetForm();
        }
        setDetailItem(null);
        setFeedback('Inversión eliminada.');
      }
    }

    setSaving(false);
    setPendingConfirm(null);
    await fetchData();
  };

  const todayStr = getBogotaToday();
  const currentYearPrefix = `${todayStr.slice(0, 4)}-01-01`;
  const yearAgoStr = getBogotaDaysAgo(364);
  const monthBounds = useMemo(
    () => getMonthDateBounds(selectedMonthYear.year, selectedMonthYear.month),
    [selectedMonthYear]
  );
  const availableYears = useMemo(
    () =>
      buildYearOptions(
        selectedMonthYear.year,
        investments.map((i) => i.date)
      ),
    [selectedMonthYear.year, investments]
  );

  const filteredInvestments = useMemo(() => {
    return investments.filter((item) => {
      if (dateFilter === 'year' && item.date < currentYearPrefix) return false;
      if (dateFilter === '12m' && item.date < yearAgoStr) return false;
      if (
        dateFilter === 'month_year' &&
        (item.date < monthBounds.start || item.date > monthBounds.end)
      )
        return false;
      if (dateFilter === 'custom' && customDate && item.date !== customDate)
        return false;
      if (categoryFilter && item.category_name !== categoryFilter) return false;
      return true;
    });
  }, [
    investments,
    dateFilter,
    currentYearPrefix,
    yearAgoStr,
    monthBounds,
    customDate,
    categoryFilter,
  ]);

  const groupedByDate = useMemo(
    () => groupByDate(filteredInvestments),
    [filteredInvestments]
  );

  const summary = useMemo(() => {
    let total = 0;
    const byCategory = new Map<string, { total: number; items: Investment[] }>();
    for (const item of filteredInvestments) {
      const val = Number(item.amount) || 0;
      total += val;
      const entry = byCategory.get(item.category_name);
      if (entry) {
        entry.total += val;
        entry.items.push(item);
      } else {
        byCategory.set(item.category_name, { total: val, items: [item] });
      }
    }
    const categoryGroups = Array.from(byCategory.entries())
      .map(([categoryName, data]) => ({
        categoryName,
        total: data.total,
        items: data.items,
        pct: total > 0 ? Math.round((data.total / total) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total);

    return { total, count: filteredInvestments.length, categoryGroups };
  }, [filteredInvestments]);

  const allCategoriesExpanded =
    summary.categoryGroups.length > 0 &&
    summary.categoryGroups.every((g) =>
      Boolean(expandedCategories[g.categoryName])
    );

  const toggleAllCategories = () => {
    if (allCategoriesExpanded) {
      setExpandedCategories({});
    } else {
      const next: Record<string, boolean> = {};
      summary.categoryGroups.forEach((g) => {
        next[g.categoryName] = true;
      });
      setExpandedCategories(next);
    }
  };

  const categoryFilterOptions = useMemo(() => {
    const set = new Set<string>();
    categories.forEach((c) => set.add(c.name));
    investments.forEach((i) => set.add(i.category_name));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [categories, investments]);

  const periodCaption =
    dateFilter === 'year'
      ? `Año ${todayStr.slice(0, 4)}`
      : dateFilter === '12m'
        ? 'Últimos 12 meses'
        : dateFilter === 'month_year'
          ? formatMonthYearLabel(
              selectedMonthYear.year,
              selectedMonthYear.month
            )
          : dateFilter === 'custom'
            ? formatDateShort(customDate)
            : 'Histórico';

  const handleExportCsv = () => {
    if (filteredInvestments.length === 0) return;
    const suffix =
      dateFilter === 'year'
        ? todayStr.slice(0, 4)
        : dateFilter === 'month_year'
          ? `${selectedMonthYear.year}-${String(selectedMonthYear.month).padStart(2, '0')}`
          : dateFilter === 'custom'
            ? customDate
            : 'historico';

    const rows = filteredInvestments.map((i) => [
      i.date,
      i.category_name,
      i.description,
      i.supplier ?? '',
      i.amount,
      PAYMENT_METHOD_LABELS[i.payment_method],
      i.notes ?? '',
    ]);

    downloadCsv(
      `pergamino_inversiones_${suffix}.csv`,
      [
        'Fecha',
        'Categoría',
        'Descripción',
        'Proveedor',
        'Valor',
        'Medio Pago',
        'Notas',
      ],
      rows
    );
  };

  const confirmCopy = (() => {
    if (!pendingConfirm) return { title: '', message: '', danger: false };
    if (pendingConfirm.kind === 'update') {
      return {
        title: 'Guardar cambios',
        message: `¿Confirmar cambios en "${pendingConfirm.payload.description}" por ${formatCOP(pendingConfirm.payload.amount)}?`,
        danger: false,
      };
    }
    return {
      title: 'Eliminar inversión',
      message: `¿Eliminar "${pendingConfirm.item.description}" por ${formatCOP(pendingConfirm.item.amount)}?`,
      danger: true,
    };
  })();

  return (
    <div className="space-y-4">
      {/* Summary card */}
      <section className="rounded-[22px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#5a655e]">
              Total invertido · {periodCaption}
            </p>
            <p className="tabular-nums mt-1 text-[30px] font-extrabold leading-none tracking-[-0.03em] text-[#111814]">
              {formatCOP(summary.total)}
            </p>
            <p className="mt-1.5 text-[11px] font-medium text-[#2f5b7c]">
              Aparte de gastos operativos
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-[#eaf0f5] px-2.5 py-1 text-xs font-semibold text-[#2f5b7c]">
            {summary.count} {summary.count === 1 ? 'inversión' : 'inversiones'}
          </span>
        </div>

        <div className="mt-3.5">
          <SegmentedControl
            size="sm"
            options={[
              { value: 'category', label: 'Por categoría' },
              { value: 'date', label: 'Por fecha' },
            ]}
            value={groupMode}
            onChange={setGroupMode}
          />
        </div>
      </section>

      {/* Top actions + filter bar separated to avoid mobile overlap */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-[#5a655e]">
            Maquinaria, obras y activos
          </p>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredInvestments.length === 0}
              aria-label="Exportar CSV"
              className="flex min-h-[36px] items-center gap-1.5 rounded-full bg-white px-3 text-xs font-semibold text-[#173c2d] ring-1 ring-[#e2e5e0] transition active:scale-95 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>

            <button
              type="button"
              onClick={() => setShowCatManager(true)}
              aria-label="Gestionar etiquetas"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#4f5a53] ring-1 ring-[#e2e5e0] transition active:scale-95"
            >
              <Tag className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => void fetchData()}
              disabled={loading}
              aria-label="Actualizar"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#4f5a53] ring-1 ring-[#e2e5e0] transition active:scale-95 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
              />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <FilterChips
              options={[
                { value: 'all', label: 'Todo' },
                { value: 'year', label: 'Este año' },
                { value: '12m', label: '12 meses' },
                { value: 'month_year', label: 'Mes' },
                { value: 'custom', label: 'Fecha' },
              ]}
              value={dateFilter}
              onChange={setDateFilter}
            />
          </div>

          <button
            type="button"
            onClick={() => setFiltersOpen(true)}
            aria-label="Filtrar por categoría"
            className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition active:scale-95 ${
              categoryFilter
                ? 'bg-[#2f5b7c] text-white'
                : 'bg-white text-[#4f5a53] ring-1 ring-[#e2e5e0]'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </div>
      </div>

      {dateFilter === 'month_year' && (
        <MonthYearPicker
          value={selectedMonthYear}
          onChange={setSelectedMonthYear}
          years={availableYears}
        />
      )}

      {dateFilter === 'custom' && (
        <div className="flex items-center gap-2.5 rounded-2xl bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(17,24,20,0.04)]">
          <Calendar className="h-4 w-4 shrink-0 text-[#5a655e]" />
          <input
            type="date"
            value={customDate}
            onChange={(e) => setCustomDate(e.target.value)}
            className="min-h-[36px] flex-1 bg-transparent text-sm font-medium text-[#111814] outline-none"
          />
        </div>
      )}

      {/* List content */}
      {loading ? (
        <ListSkeleton rows={4} />
      ) : filteredInvestments.length === 0 ? (
        <EmptyState
          icon={Landmark}
          title="Sin inversiones registradas"
          description="Registra aquí maquinaria, beneficiadero, secadero u obras mayores aparte de los gastos diarios."
        />
      ) : groupMode === 'category' ? (
        <div className="space-y-3">
          {summary.categoryGroups.length > 1 && (
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-semibold tracking-wide text-[#5a655e] uppercase">
                {summary.categoryGroups.length} categorías
              </span>
              <button
                type="button"
                onClick={toggleAllCategories}
                className="text-xs font-semibold text-[#173c2d]"
              >
                {allCategoriesExpanded ? 'Contraer todo' : 'Ver todo'}
              </button>
            </div>
          )}

          {summary.categoryGroups.map((group) => {
            const isExpanded =
              Boolean(expandedCategories[group.categoryName]) ||
              summary.categoryGroups.length === 1;

            return (
              <section
                key={group.categoryName}
                className="overflow-hidden rounded-[22px] bg-white shadow-[0_1px_3px_rgba(17,24,20,0.04)]"
              >
                <button
                  type="button"
                  onClick={() =>
                    setExpandedCategories((prev) => ({
                      ...prev,
                      [group.categoryName]: !prev[group.categoryName],
                    }))
                  }
                  className="w-full px-4 py-3.5 text-left transition active:bg-[#f6f7f5]"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#eaf0f5] text-[#2f5b7c]">
                      <Landmark className="h-4.5 w-4.5" />
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-bold text-[#111814]">
                        {group.categoryName}
                      </p>
                      <p className="tabular-nums mt-0.5 text-xs text-[#69746d]">
                        {group.items.length}{' '}
                        {group.items.length === 1 ? 'inversión' : 'inversiones'}{' '}
                        · {group.pct}% del total
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <p className="tabular-nums text-[15px] font-extrabold text-[#111814]">
                        {formatCOP(group.total)}
                      </p>
                      {summary.categoryGroups.length > 1 &&
                        (isExpanded ? (
                          <ChevronUp className="h-4 w-4 text-[#7c8780]" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-[#7c8780]" />
                        ))}
                    </div>
                  </div>

                  {/* Subtle share bar */}
                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#f0f2ef]">
                    <div
                      className="h-full rounded-full bg-[#2f5b7c]"
                      style={{ width: `${Math.max(group.pct, 3)}%` }}
                    />
                  </div>
                </button>

                {isExpanded && (
                  <div className="border-t border-[#f0f2ef] bg-[#fafbfa] divide-y divide-[#eff1ee]">
                    {group.items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setDetailItem(item)}
                        className="flex min-h-[58px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition active:bg-[#f0f2ef]"
                      >
                        <div className="min-w-0 flex-1 pl-1">
                          <p className="truncate text-[14px] font-medium text-[#111814]">
                            {item.description}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-[#69746d]">
                            {formatDateShort(item.date)}
                            {item.supplier ? ` · ${item.supplier}` : ''} ·{' '}
                            {PAYMENT_METHOD_LABELS[item.payment_method]}
                          </p>
                        </div>
                        <p className="tabular-nums shrink-0 text-[14px] font-semibold text-[#111814]">
                          {formatCOP(item.amount)}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <div className="space-y-4">
          {groupedByDate.map((group) => {
            const groupTotal = group.items.reduce(
              (sum, i) => sum + (Number(i.amount) || 0),
              0
            );
            return (
              <section key={group.date}>
                <div className="mb-2 flex items-baseline justify-between px-1">
                  <h2 className="text-xs font-semibold tracking-wide text-[#5a655e] uppercase">
                    {group.label}
                  </h2>
                  <span className="tabular-nums text-xs font-semibold text-[#7c8780]">
                    {formatCOP(groupTotal)}
                  </span>
                </div>

                <div className="overflow-hidden rounded-[20px] bg-white shadow-[0_1px_3px_rgba(17,24,20,0.04)] divide-y divide-[#f0f2ef]">
                  {group.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setDetailItem(item)}
                      className="flex min-h-[68px] w-full items-center gap-3 px-4 py-3 text-left transition active:bg-[#f6f7f5]"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#eaf0f5] text-[#2f5b7c]">
                        <Landmark className="h-4.5 w-4.5" />
                      </span>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] font-semibold text-[#111814]">
                          {item.description}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-[#69746d]">
                          {item.category_name}
                          {item.supplier ? ` · ${item.supplier}` : ''} ·{' '}
                          {PAYMENT_METHOD_LABELS[item.payment_method]}
                        </p>
                      </div>

                      <p className="tabular-nums shrink-0 text-[15px] font-bold text-[#111814]">
                        {formatCOP(item.amount)}
                      </p>
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <Fab label="Nueva inversión" onClick={openCreateSheet} />

      {/* Category filter sheet */}
      <BottomSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filtrar inversiones"
        footer={
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setCategoryFilter('')}
              className="min-h-[48px] rounded-[14px] bg-[#eceee9] text-sm font-semibold text-[#111814]"
            >
              Limpiar
            </button>
            <button
              type="button"
              onClick={() => setFiltersOpen(false)}
              className="min-h-[48px] rounded-[14px] bg-[#173c2d] text-sm font-semibold text-white"
            >
              Aplicar
            </button>
          </div>
        }
      >
        <div>
          <label className="field-label">Categoría</label>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="field-base"
          >
            <option value="">Todas las categorías</option>
            {categoryFilterOptions.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
      </BottomSheet>

      {/* Detail sheet */}
      <BottomSheet
        open={detailItem !== null}
        onClose={() => setDetailItem(null)}
        title={detailItem?.description ?? 'Inversión'}
        subtitle={detailItem ? formatDateShort(detailItem.date) : ''}
        footer={
          detailItem && (
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => startEdit(detailItem)}
                className="flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-[14px] bg-[#173c2d] px-4 text-sm font-semibold text-white active:bg-[#102c21]"
              >
                <Edit3 className="h-4 w-4" />
                Editar
              </button>
              <button
                type="button"
                onClick={() =>
                  setPendingConfirm({ kind: 'delete', item: detailItem })
                }
                aria-label="Eliminar inversión"
                className="flex min-h-[50px] w-[54px] items-center justify-center rounded-[14px] bg-rose-50 text-[#be123c] active:bg-rose-100"
              >
                <Trash2 className="h-4.5 w-4.5" />
              </button>
            </div>
          )
        }
      >
        {detailItem && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[#f4f5f3] p-4 text-center">
              <p className="tabular-nums text-[34px] font-extrabold leading-none tracking-[-0.03em] text-[#111814]">
                {formatCOP(detailItem.amount)}
              </p>
              <span className="mt-2 inline-flex rounded-full bg-[#eaf0f5] px-2.5 py-0.5 text-[11px] font-semibold text-[#2f5b7c]">
                {detailItem.category_name}
              </span>
            </div>

            <div className="overflow-hidden rounded-2xl bg-[#f8f9f7] divide-y divide-[#eceee9] text-sm">
              {detailItem.supplier && (
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="text-[#5a655e]">Proveedor</span>
                  <span className="truncate font-semibold text-[#111814]">
                    {detailItem.supplier}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-[#5a655e]">Medio de pago</span>
                <span className="font-semibold text-[#111814]">
                  {PAYMENT_METHOD_LABELS[detailItem.payment_method]}
                </span>
              </div>
              {detailItem.notes && (
                <div className="px-4 py-3">
                  <p className="text-xs text-[#5a655e]">Notas</p>
                  <p className="mt-1 text-sm text-[#111814]">
                    {detailItem.notes}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Create / Edit Bottom Sheet */}
      <BottomSheet
        open={formOpen}
        onClose={closeFormSheet}
        title={editingItem ? 'Editar inversión' : 'Nueva inversión'}
        subtitle={
          !editingItem && sessionSavedCount > 0
            ? `${sessionSavedCount} ${sessionSavedCount === 1 ? 'guardada' : 'guardadas'} · Mantiene fecha, categoría y medio`
            : undefined
        }
        footer={
          editingItem ? (
            <button
              type="submit"
              form="investment-form"
              disabled={saving}
              className="flex min-h-[52px] w-full items-center justify-center rounded-[16px] bg-[#173c2d] px-4 py-3 text-[15px] font-semibold text-white transition active:scale-[0.99] active:bg-[#102c21] disabled:opacity-50"
            >
              {saving ? 'Guardando...' : 'Guardar cambios'}
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => void submitInvestment(true)}
                className="flex min-h-[50px] items-center justify-center rounded-[14px] bg-[#e6efe9] px-3 py-2.5 text-[14px] font-semibold text-[#173c2d] transition active:scale-[0.98] active:bg-[#d7e6dd] disabled:opacity-50"
              >
                {saving ? 'Guardando...' : 'Guardar y seguir'}
              </button>
              <button
                type="submit"
                form="investment-form"
                disabled={saving}
                className="flex min-h-[50px] items-center justify-center rounded-[14px] bg-[#173c2d] px-3 py-2.5 text-[14px] font-semibold text-white transition active:scale-[0.98] active:bg-[#102c21] disabled:opacity-50"
              >
                {saving ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          )
        }
      >
        <form id="investment-form" onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">Valor (COP)</label>
              <input
                ref={amountRef}
                type="number"
                inputMode="numeric"
                step="any"
                min="1"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="0"
                required
                className="field-base tabular-nums text-xl font-bold"
              />
            </div>

            <div>
              <label className="field-label">Fecha</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="field-base text-sm"
              />
            </div>
          </div>

          <div>
            <label className="field-label">Descripción</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ej. Despulpadora, marquesina, secador..."
              required
              className="field-base text-sm"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold text-[#4f5a53]">
                Categoría
              </label>
              <button
                type="button"
                onClick={() => setShowCatManager(true)}
                className="text-xs font-semibold text-[#173c2d]"
              >
                Gestionar
              </button>
            </div>
            {activeCategories.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {activeCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className={`min-h-[38px] rounded-full px-3.5 text-xs font-semibold transition ${
                      selectedCategoryId === cat.id
                        ? 'bg-[#2f5b7c] text-white'
                        : 'bg-[#f1f3f0] text-[#434e47]'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#7c8780]">
                Sin etiquetas activas — se guardará como «Otros».
              </p>
            )}
          </div>

          <div>
            <label className="field-label">Proveedor (opcional)</label>
            <input
              type="text"
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              placeholder="Ej. Casa del Café, ferretería..."
              className="field-base text-sm"
            />
          </div>

          <div>
            <label className="field-label">Medio de pago</label>
            <SegmentedControl
              size="sm"
              options={[
                { value: 'efectivo', label: 'Efectivo' },
                { value: 'transferencia', label: 'Transferencia' },
                { value: 'otro', label: 'Otro' },
              ]}
              value={paymentMethod}
              onChange={(val) => setPaymentMethod(val as PaymentMethod)}
            />
          </div>

          <div>
            <label className="field-label">Notas (opcional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Garantía, serial o detalle adicional"
              className="field-base text-sm"
            />
          </div>
        </form>
      </BottomSheet>

      {/* Categories manager sheet (rendered after form so it stacks above it) */}
      <BottomSheet
        open={showCatManager}
        onClose={() => setShowCatManager(false)}
        title="Etiquetas de inversiones"
        subtitle="Toca una etiqueta para activarla o desactivarla"
      >
        <div className="space-y-4">
          <form onSubmit={handleAddCategory} className="flex gap-2">
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="Ej. Tecnología, Bodega..."
              className="field-base flex-1 text-sm"
            />
            <button
              type="submit"
              className="min-h-[48px] shrink-0 rounded-[14px] bg-[#173c2d] px-4 text-sm font-semibold text-white active:bg-[#102c21]"
            >
              Agregar
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => void handleToggleCategory(c)}
                className={`min-h-[38px] rounded-full px-3.5 text-xs font-semibold transition active:scale-95 ${
                  c.active
                    ? 'bg-[#eaf0f5] text-[#2f5b7c]'
                    : 'bg-[#f1f3f0] text-[#8d9791] line-through'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>
      </BottomSheet>

      <Toast
        message={feedback ?? (!formOpen ? error : null)}
        tone={feedback ? 'success' : 'error'}
        onDismiss={() => {
          setFeedback(null);
          if (!formOpen) setError(null);
        }}
      />

      <ConfirmDialog
        open={pendingConfirm !== null}
        title={confirmCopy.title}
        message={confirmCopy.message}
        confirmLabel={confirmCopy.danger ? 'Eliminar' : 'Guardar'}
        danger={confirmCopy.danger}
        loading={saving}
        onConfirm={() => void executeConfirm()}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
}
