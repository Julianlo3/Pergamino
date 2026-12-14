import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Edit3,
  Plus,
  Receipt,
  RefreshCw,
  Settings2,
  Tag,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import {
  formatCOP,
  formatDateShort,
  getBogotaDaysAgo,
  getBogotaToday,
  parsePositiveNumber,
} from '../lib/format';
import {
  PAYMENT_METHOD_LABELS,
  type Expense,
  type ExpenseCategory,
  type PaymentMethod,
} from '../types/database';
import { ConfirmDialog } from './ConfirmDialog';

type DateRangeFilter = 'today' | 'week' | 'month' | 'all' | 'custom';

interface ExpensePayload {
  date: string;
  category_id: string | null;
  category_name: string;
  description: string;
  amount: number;
  payment_method: PaymentMethod;
  notes: string | null;
}

type PendingConfirm =
  | { kind: 'update'; id: string; payload: ExpensePayload }
  | { kind: 'delete'; item: Expense };

export function ExpensesPanel() {
  const { profile } = useAuth();
  const role = profile?.role ?? 'operativo';
  const canManageCategories = role === 'admin' || role === 'encargado';

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Gestor rápido de categorías (admin/encargado)
  const [showCatManager, setShowCatManager] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  // Filtros
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>('week');
  const [customDate, setCustomDate] = useState(getBogotaToday());
  const [categoryFilter, setCategoryFilter] = useState('');

  // Formulario crear / editar
  const [editingItem, setEditingItem] = useState<Expense | null>(null);
  const [formOpen, setFormOpen] = useState(true);
  const [date, setDate] = useState(getBogotaToday());
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('efectivo');
  const [notes, setNotes] = useState('');

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(
    null
  );

  const fetchData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [expRes, catRes] = await Promise.all([
      supabase
        .from('expenses')
        .select(
          'id, date, category_id, category_name, description, amount, payment_method, notes, created_at, created_by'
        )
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(400),
      supabase
        .from('expense_categories')
        .select('id, name, active, created_at')
        .order('name', { ascending: true }),
    ]);

    if (expRes.error) {
      setError(`No se pudieron cargar los gastos: ${expRes.error.message}`);
    } else {
      setExpenses((expRes.data ?? []) as Expense[]);
    }

    if (!catRes.error) {
      const loadedCats = (catRes.data ?? []) as ExpenseCategory[];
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
    setPaymentMethod('efectivo');
    setNotes('');
  }, [activeCategories]);

  const startEdit = (item: Expense) => {
    setEditingItem(item);
    setFormOpen(true);
    setDate(item.date);
    setSelectedCategoryId(item.category_id ?? '');
    setDescription(item.description);
    setAmountInput(String(item.amount));
    setPaymentMethod(item.payment_method);
    setNotes(item.notes ?? '');
    setError(null);
    setFeedback(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAddCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !canManageCategories) return;
    const clean = newCategoryName.trim();
    if (!clean) return;

    setError(null);
    const { data, error: insertErr } = await supabase
      .from('expense_categories')
      .insert({ name: clean, active: true })
      .select('id, name, active, created_at')
      .single();

    if (insertErr) {
      setError(`No se pudo crear la categoría: ${insertErr.message}`);
      return;
    }

    const created = data as ExpenseCategory;
    setNewCategoryName('');
    setSelectedCategoryId(created.id);
    setFeedback(`Categoría "${created.name}" creada.`);
    await fetchData();
  };

  const handleToggleCategory = async (cat: ExpenseCategory) => {
    if (!supabase || !canManageCategories) return;
    await supabase
      .from('expense_categories')
      .update({ active: !cat.active })
      .eq('id', cat.id);
    await fetchData();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setError(null);
    setFeedback(null);

    const cat = selectedCategoryId
      ? categoriesMap.get(selectedCategoryId)
      : null;
    const categoryName = cat?.name ?? editingItem?.category_name ?? 'Otros';

    const cleanDesc = description.trim();
    if (!cleanDesc) {
      setError('Escribe una descripción corta del gasto.');
      return;
    }

    const parsedAmount = parsePositiveNumber(amountInput);
    if (!parsedAmount || parsedAmount <= 0) {
      setError('Ingresa un valor mayor a $0.');
      return;
    }

    const payload: ExpensePayload = {
      date,
      category_id: cat ? cat.id : null,
      category_name: categoryName,
      description: cleanDesc,
      amount: parsedAmount,
      payment_method: paymentMethod,
      notes: notes.trim() || null,
    };

    if (editingItem) {
      setPendingConfirm({ kind: 'update', id: editingItem.id, payload });
      return;
    }

    setSaving(true);
    const { error: insertErr } = await supabase.from('expenses').insert(payload);
    setSaving(false);

    if (insertErr) {
      setError(`No se pudo guardar el gasto: ${insertErr.message}`);
      return;
    }

    setDescription('');
    setAmountInput('');
    setNotes('');
    setFeedback(
      `Gasto registrado: ${formatCOP(parsedAmount)} en ${categoryName}.`
    );
    await fetchData();
  };

  const executeConfirm = async () => {
    if (!supabase || !pendingConfirm) return;
    setSaving(true);
    setError(null);
    setFeedback(null);

    if (pendingConfirm.kind === 'update') {
      const { error: updateErr } = await supabase
        .from('expenses')
        .update(pendingConfirm.payload)
        .eq('id', pendingConfirm.id);

      if (updateErr) {
        setError(`No se pudo actualizar: ${updateErr.message}`);
      } else {
        resetForm();
        setFeedback('Gasto actualizado correctamente.');
      }
    } else if (pendingConfirm.kind === 'delete') {
      const { error: deleteErr } = await supabase
        .from('expenses')
        .delete()
        .eq('id', pendingConfirm.item.id);

      if (deleteErr) {
        setError(`No se pudo eliminar: ${deleteErr.message}`);
      } else {
        if (editingItem?.id === pendingConfirm.item.id) {
          resetForm();
        }
        setFeedback('Gasto eliminado.');
      }
    }

    setSaving(false);
    setPendingConfirm(null);
    await fetchData();
  };

  const todayStr = getBogotaToday();
  const weekAgoStr = getBogotaDaysAgo(6);
  const monthAgoStr = getBogotaDaysAgo(29);

  const filteredExpenses = useMemo(() => {
    return expenses.filter((item) => {
      if (dateFilter === 'today' && item.date !== todayStr) return false;
      if (dateFilter === 'week' && item.date < weekAgoStr) return false;
      if (dateFilter === 'month' && item.date < monthAgoStr) return false;
      if (dateFilter === 'custom' && customDate && item.date !== customDate)
        return false;
      if (categoryFilter && item.category_name !== categoryFilter) return false;
      return true;
    });
  }, [
    expenses,
    dateFilter,
    todayStr,
    weekAgoStr,
    monthAgoStr,
    customDate,
    categoryFilter,
  ]);

  const summary = useMemo(() => {
    let total = 0;
    const byCategory = new Map<string, number>();
    for (const item of filteredExpenses) {
      const val = Number(item.amount) || 0;
      total += val;
      byCategory.set(
        item.category_name,
        (byCategory.get(item.category_name) ?? 0) + val
      );
    }
    const breakdown = Array.from(byCategory.entries()).sort(
      (a, b) => b[1] - a[1]
    );
    return { total, count: filteredExpenses.length, breakdown };
  }, [filteredExpenses]);

  const categoryFilterOptions = useMemo(() => {
    const set = new Set<string>();
    categories.forEach((c) => set.add(c.name));
    expenses.forEach((e) => set.add(e.category_name));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [categories, expenses]);

  const confirmCopy = (() => {
    if (!pendingConfirm) return { title: '', message: '', danger: false };
    if (pendingConfirm.kind === 'update') {
      return {
        title: 'Confirmar edición de gasto',
        message: `¿Guardar cambios de "${pendingConfirm.payload.description}" por ${formatCOP(pendingConfirm.payload.amount)} (${pendingConfirm.payload.category_name})?`,
        danger: false,
      };
    }
    return {
      title: 'Eliminar gasto',
      message: `¿Eliminar el gasto "${pendingConfirm.item.description}" de ${formatCOP(pendingConfirm.item.amount)}?`,
      danger: true,
    };
  })();

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-stone-900">Gastos</h1>
          <p className="text-xs text-stone-600">
            {canManageCategories
              ? 'Guadaña, jornales, insumos y gastos por categoría.'
              : 'Registra tus gastos menores propios.'}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {canManageCategories && (
            <button
              type="button"
              onClick={() => setShowCatManager((v) => !v)}
              className="flex min-h-[42px] items-center gap-1 rounded-xl border border-stone-300 bg-white px-2.5 py-2 text-xs font-semibold text-stone-700 active:bg-stone-100"
            >
              <Settings2 className="h-4 w-4" />
              Etiquetas
            </button>
          )}
          <button
            type="button"
            onClick={() => void fetchData()}
            disabled={loading}
            aria-label="Actualizar gastos"
            className="flex min-h-[42px] items-center justify-center rounded-xl border border-stone-300 bg-white px-2.5 py-2 text-stone-700 active:bg-stone-100"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Gestor rápido de categorías */}
      {showCatManager && canManageCategories && (
        <section className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-stone-900">
              Categorías / etiquetas de gastos
            </h2>
            <button
              type="button"
              onClick={() => setShowCatManager(false)}
              className="text-xs font-semibold text-stone-500"
            >
              Cerrar
            </button>
          </div>

          <form onSubmit={handleAddCategory} className="flex gap-2">
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="Ej. Herramientas, Empaques..."
              className="min-h-[42px] flex-1 rounded-xl border border-stone-300 bg-stone-50 px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              className="min-h-[42px] rounded-xl bg-[#1b4332] px-3.5 text-xs font-semibold text-white"
            >
              Agregar
            </button>
          </form>

          <div className="flex flex-wrap gap-1.5">
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => void handleToggleCategory(c)}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  c.active
                    ? 'bg-emerald-100 text-emerald-900'
                    : 'bg-stone-100 text-stone-400 line-through'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Resumen */}
      <section className="rounded-2xl border border-emerald-900/10 bg-[#1b4332] p-4 text-white shadow-xs">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-[#b7e4c7]">
              Total gastos (filtro)
            </p>
            <p className="mt-1 text-2xl font-extrabold">
              {formatCOP(summary.total)}
            </p>
          </div>
          <span className="rounded-full bg-[#143326] px-2.5 py-1 text-xs font-semibold text-[#d8f3dc]">
            {summary.count} {summary.count === 1 ? 'registro' : 'registros'}
          </span>
        </div>

        {summary.breakdown.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {summary.breakdown.slice(0, 5).map(([catName, amt]) => (
              <span
                key={catName}
                className="rounded-xl bg-[#143326] px-2.5 py-1 text-[11px]"
              >
                <span className="text-[#b7e4c7]">{catName}: </span>
                <span className="font-bold text-white">{formatCOP(amt)}</span>
              </span>
            ))}
          </div>
        )}
      </section>

      {error && (
        <div className="flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Formulario rápido de gasto */}
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setFormOpen((v) => !v)}
            className="flex items-center gap-2 text-left text-sm font-bold text-stone-900"
          >
            <Receipt className="h-4 w-4 text-[#1b4332]" />
            {editingItem ? 'Editar gasto' : 'Registrar gasto'}
          </button>
          {editingItem ? (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg bg-stone-100 px-2.5 py-1 text-xs font-semibold text-stone-700"
            >
              Cancelar edición
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setFormOpen((v) => !v)}
              className="text-xs font-semibold text-[#1b4332]"
            >
              {formOpen ? 'Ocultar' : 'Mostrar'}
            </button>
          )}
        </div>

        {formOpen && (
          <form onSubmit={handleSubmit} className="mt-3 space-y-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-stone-700">
                Categoría / etiqueta
              </label>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {activeCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                      selectedCategoryId === cat.id
                        ? 'bg-[#1b4332] text-white'
                        : 'bg-stone-100 text-stone-700 active:bg-stone-200'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
              <select
                value={selectedCategoryId}
                onChange={(e) => setSelectedCategoryId(e.target.value)}
                required
                className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Selecciona categoría...</option>
                {activeCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Descripción
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ej. 2 jornales guadaña, bulto abono..."
                required
                className="min-h-[46px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Valor (COP)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  step="any"
                  min="1"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="Ej. 60000"
                  required
                  className="min-h-[48px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-base font-bold text-stone-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Fecha
                </label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  className="min-h-[48px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Medio de pago
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(e.target.value as PaymentMethod)
                  }
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="efectivo">Efectivo</option>
                  <option value="transferencia">Transferencia</option>
                  <option value="otro">Otro</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Notas (opcional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Detalle adicional"
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-[#1b4332] px-4 py-3 text-sm font-bold text-white shadow-xs active:bg-[#143326] disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {saving
                ? 'Guardando...'
                : editingItem
                  ? 'Guardar cambios'
                  : 'Registrar gasto'}
            </button>
          </form>
        )}
      </section>

      {/* Filtros */}
      <section className="space-y-2.5 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['today', 'Hoy'],
              ['week', '7 días'],
              ['month', '30 días'],
              ['all', 'Todos'],
              ['custom', 'Elegir fecha'],
            ] as [DateRangeFilter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setDateFilter(key)}
              className={`min-h-[36px] rounded-xl px-3 py-1 text-xs font-semibold transition ${
                dateFilter === key
                  ? 'bg-[#1b4332] text-white'
                  : 'bg-stone-100 text-stone-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {dateFilter === 'custom' && (
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-stone-500" />
            <input
              type="date"
              value={customDate}
              onChange={(e) => setCustomDate(e.target.value)}
              className="min-h-[42px] flex-1 rounded-xl border border-stone-300 px-3 py-1.5 text-sm"
            />
          </div>
        )}

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="min-h-[42px] w-full rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium"
        >
          <option value="">Todas las categorías</option>
          {categoryFilterOptions.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </section>

      {/* Listado de gastos */}
      {loading ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Cargando gastos...
        </div>
      ) : filteredExpenses.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-500">
          No hay gastos para los filtros seleccionados.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredExpenses.map((item) => (
            <article
              key={item.id}
              className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#e9f5ee] px-2.5 py-0.5 text-[11px] font-semibold text-[#1b4332]">
                    <Tag className="h-3 w-3" />
                    {item.category_name}
                  </span>
                  <p className="mt-1.5 text-sm font-bold text-stone-900">
                    {item.description}
                  </p>
                  <p className="mt-0.5 text-xs text-stone-500">
                    {formatDateShort(item.date)} ·{' '}
                    {PAYMENT_METHOD_LABELS[item.payment_method]}
                  </p>
                </div>

                <p className="shrink-0 text-base font-extrabold text-stone-900">
                  {formatCOP(item.amount)}
                </p>
              </div>

              {item.notes && (
                <p className="mt-2 rounded-lg bg-stone-50 px-2.5 py-1.5 text-xs text-stone-600">
                  {item.notes}
                </p>
              )}

              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => startEdit(item)}
                  className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-800 active:bg-stone-100"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => setPendingConfirm({ kind: 'delete', item })}
                  aria-label={`Eliminar gasto ${item.description}`}
                  className="flex min-h-[42px] items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-rose-700 active:bg-rose-100"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={pendingConfirm !== null}
        title={confirmCopy.title}
        message={confirmCopy.message}
        confirmLabel={confirmCopy.danger ? 'Sí, eliminar' : 'Guardar cambios'}
        danger={confirmCopy.danger}
        loading={saving}
        onConfirm={() => void executeConfirm()}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
}
