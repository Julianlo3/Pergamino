import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Banknote,
  Edit3,
  Phone,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  formatCOP,
  formatDateShort,
  formatKilos,
  getBogotaDaysAgo,
  getBogotaToday,
  parsePositiveNumber,
} from '../lib/format';
import {
  PAYMENT_METHOD_LABELS,
  type Harvest,
  type Lot,
  type Payment,
  type PaymentMethod,
  type Worker,
} from '../types/database';
import { ConfirmDialog } from './ConfirmDialog';
import { AvatarInitials } from './ui/AvatarInitials';
import { BottomSheet } from './ui/BottomSheet';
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

type PeriodFilter = 'today' | 'week' | 'month' | 'month_year' | 'all';
type StatusFilter = 'active' | 'all' | 'pending_pay';

type ConfirmAction =
  | {
      kind: 'update_worker';
      worker: Worker;
      name: string;
      phone: string | null;
      active: boolean;
    }
  | {
      kind: 'pay_worker';
      worker: Worker;
      harvestIds: string[];
      totalAmount: number;
      date: string;
      method: PaymentMethod;
      notes: string | null;
    }
  | {
      kind: 'pay_all';
      items: Array<{
        worker: Worker;
        harvestIds: string[];
        totalAmount: number;
      }>;
      totalAmount: number;
      date: string;
      method: PaymentMethod;
      notes: string | null;
    }
  | { kind: 'revert_payment'; payment: Payment; workerName: string };

export function WorkersPanel() {
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [harvests, setHarvests] = useState<Harvest[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Filtros
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('all');
  const [selectedMonthYear, setSelectedMonthYear] = useState(
    getCurrentBogotaMonthYear
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Alta nueva persona
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');

  // Detalle en sheet por persona
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'entregas' | 'pagos'>('entregas');

  // Edición de persona en sheet
  const [editingWorker, setEditingWorker] = useState<Worker | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editActive, setEditActive] = useState(true);

  // Pago final en sheet
  const [payingWorkerId, setPayingWorkerId] = useState<string | null>(null);
  const [selectedHarvestIds, setSelectedHarvestIds] = useState<string[]>([]);
  const [payDate, setPayDate] = useState(getBogotaToday());
  const [payMethod, setPayMethod] = useState<PaymentMethod>('efectivo');
  const [payNotes, setPayNotes] = useState('');
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});

  // Pago masivo ("Pagar a todos") en sheet
  const [bulkPayOpen, setBulkPayOpen] = useState(false);
  const [bulkSelectedWorkerIds, setBulkSelectedWorkerIds] = useState<string[]>(
    []
  );
  const [bulkPayDate, setBulkPayDate] = useState(getBogotaToday());
  const [bulkPayMethod, setBulkPayMethod] = useState<PaymentMethod>('efectivo');
  const [bulkPayNotes, setBulkPayNotes] = useState('');

  const [pendingConfirm, setPendingConfirm] = useState<ConfirmAction | null>(
    null
  );

  const fetchData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [workersRes, harvestsRes, paymentsRes, lotsRes] = await Promise.all([
      supabase
        .from('workers')
        .select('id, name, phone, active, created_at')
        .order('name', { ascending: true }),
      supabase
        .from('harvests')
        .select(
          'id, date, worker_id, lot_id, batch_id, coffee_type, kilos, rate_per_kilo, total_to_pay, paid, payment_id, paid_at, notes, created_at, created_by'
        )
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(600),
      supabase
        .from('payments')
        .select('id, date, worker_id, amount, payment_method, notes, created_at')
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(300),
      supabase
        .from('lots')
        .select('id, name, variety, area_ha, active, created_at')
        .order('name', { ascending: true }),
    ]);

    const firstError =
      workersRes.error ?? harvestsRes.error ?? paymentsRes.error ?? lotsRes.error;

    if (firstError) {
      setError(`Error cargando datos: ${firstError.message}`);
    }

    if (!workersRes.error) setWorkers((workersRes.data ?? []) as Worker[]);
    if (!harvestsRes.error) setHarvests((harvestsRes.data ?? []) as Harvest[]);
    if (!paymentsRes.error) setPayments((paymentsRes.data ?? []) as Payment[]);
    if (!lotsRes.error) setLots((lotsRes.data ?? []) as Lot[]);

    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const lotsMap = useMemo(() => new Map(lots.map((l) => [l.id, l])), [lots]);
  const workersMap = useMemo(
    () => new Map(workers.map((w) => [w.id, w])),
    [workers]
  );

  const periodBounds = useMemo<{
    start: string | null;
    end: string | null;
  }>(() => {
    if (periodFilter === 'today') {
      const today = getBogotaToday();
      return { start: today, end: null };
    }
    if (periodFilter === 'week') {
      return { start: getBogotaDaysAgo(6), end: null };
    }
    if (periodFilter === 'month') {
      return { start: getBogotaDaysAgo(29), end: null };
    }
    if (periodFilter === 'month_year') {
      return getMonthDateBounds(
        selectedMonthYear.year,
        selectedMonthYear.month
      );
    }
    return { start: null, end: null };
  }, [periodFilter, selectedMonthYear]);

  const availableYears = useMemo(
    () =>
      buildYearOptions(selectedMonthYear.year, [
        ...harvests.map((h) => h.date),
        ...payments.map((p) => p.date),
      ]),
    [selectedMonthYear.year, harvests, payments]
  );

  const periodHarvests = useMemo(() => {
    return harvests.filter((h) => {
      if (periodBounds.start && h.date < periodBounds.start) return false;
      if (periodBounds.end && h.date > periodBounds.end) return false;
      return true;
    });
  }, [harvests, periodBounds]);

  const periodPayments = useMemo(() => {
    return payments.filter((p) => {
      if (periodBounds.start && p.date < periodBounds.start) return false;
      if (periodBounds.end && p.date > periodBounds.end) return false;
      return true;
    });
  }, [payments, periodBounds]);

  const statsByWorker = useMemo(() => {
    const map = new Map<
      string,
      {
        periodKilos: number;
        periodDeliveries: number;
        periodEarned: number;
        periodPaid: number;
        unpaidHarvests: Harvest[];
        unpaidKilos: number;
        unpaidAmount: number;
        allHarvests: Harvest[];
        allPayments: Payment[];
        lastDate: string | null;
      }
    >();

    const ensure = (id: string) => {
      let entry = map.get(id);
      if (!entry) {
        entry = {
          periodKilos: 0,
          periodDeliveries: 0,
          periodEarned: 0,
          periodPaid: 0,
          unpaidHarvests: [],
          unpaidKilos: 0,
          unpaidAmount: 0,
          allHarvests: [],
          allPayments: [],
          lastDate: null,
        };
        map.set(id, entry);
      }
      return entry;
    };

    for (const w of workers) ensure(w.id);

    for (const h of harvests) {
      const s = ensure(h.worker_id);
      s.allHarvests.push(h);
      if (!s.lastDate || h.date > s.lastDate) s.lastDate = h.date;
      if (!h.paid) {
        s.unpaidHarvests.push(h);
        s.unpaidKilos += Number(h.kilos || 0);
        s.unpaidAmount += Number(h.total_to_pay || 0);
      }
    }

    for (const h of periodHarvests) {
      const s = ensure(h.worker_id);
      s.periodKilos += Number(h.kilos || 0);
      s.periodDeliveries += 1;
      s.periodEarned += Number(h.total_to_pay || 0);
    }

    for (const p of payments) {
      const s = ensure(p.worker_id);
      s.allPayments.push(p);
    }

    for (const p of periodPayments) {
      const s = ensure(p.worker_id);
      s.periodPaid += Number(p.amount || 0);
    }

    return map;
  }, [workers, harvests, periodHarvests, payments, periodPayments]);

  const globalTotals = useMemo(() => {
    const activeCount = workers.filter((w) => w.active).length;
    const totalKilos = periodHarvests.reduce(
      (acc, h) => acc + Number(h.kilos || 0),
      0
    );
    const totalPaid = periodPayments.reduce(
      (acc, p) => acc + Number(p.amount || 0),
      0
    );
    const pendingHarvests = harvests.filter((h) => !h.paid);
    const pendingAmount = pendingHarvests.reduce(
      (acc, h) => acc + Number(h.total_to_pay || 0),
      0
    );
    const pendingKilos = pendingHarvests.reduce(
      (acc, h) => acc + Number(h.kilos || 0),
      0
    );

    return {
      activeCount,
      totalCount: workers.length,
      totalKilos,
      totalPaid,
      pendingAmount,
      pendingKilos,
    };
  }, [workers, periodHarvests, periodPayments, harvests]);

  const filteredWorkers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return workers.filter((w) => {
      if (statusFilter === 'active' && !w.active) return false;
      if (statusFilter === 'pending_pay') {
        const s = statsByWorker.get(w.id);
        if (!s || s.unpaidHarvests.length === 0) return false;
      }
      if (q) {
        const matchName = w.name.toLowerCase().includes(q);
        const matchPhone = (w.phone ?? '').toLowerCase().includes(q);
        if (!matchName && !matchPhone) return false;
      }
      return true;
    });
  }, [workers, statusFilter, searchQuery, statsByWorker]);

  const handleAddWorker = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setError(null);
    setFeedback(null);

    const cleanName = newName.trim();
    if (!cleanName) {
      setError('Escribe el nombre de la persona.');
      return;
    }

    setSaving(true);
    const { error: insertErr } = await supabase.from('workers').insert({
      name: cleanName,
      phone: newPhone.trim() || null,
      active: true,
    });
    setSaving(false);

    if (insertErr) {
      setError(`No se pudo registrar: ${insertErr.message}`);
      return;
    }

    setNewName('');
    setNewPhone('');
    setShowAddForm(false);
    setFeedback(`"${cleanName}" agregado.`);
    await fetchData();
  };

  const startEditWorker = (w: Worker) => {
    setSelectedWorkerId(null);
    setPayingWorkerId(null);
    setEditingWorker(w);
    setEditName(w.name);
    setEditPhone(w.phone ?? '');
    setEditActive(w.active);
    setError(null);
    setFeedback(null);
  };

  const handleEditWorkerSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingWorker) return;
    if (!editName.trim()) {
      setError('El nombre no puede estar vacío.');
      return;
    }
    setPendingConfirm({
      kind: 'update_worker',
      worker: editingWorker,
      name: editName.trim(),
      phone: editPhone.trim() || null,
      active: editActive,
    });
  };

  const openPayWorker = (worker: Worker) => {
    setSelectedWorkerId(null);
    setEditingWorker(null);
    setPayingWorkerId(worker.id);
    const pending = statsByWorker.get(worker.id)?.unpaidHarvests ?? [];
    setSelectedHarvestIds(pending.map((h) => h.id));
    setPayDate(getBogotaToday());
    setPayMethod('efectivo');
    setPayNotes('');
    setError(null);
    setFeedback(null);
  };

  const toggleHarvest = (id: string) => {
    setSelectedHarvestIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSaveInlineRate = async (harvest: Harvest) => {
    if (!supabase) return;
    const raw = rateDrafts[harvest.id] ?? '';
    const parsed = parsePositiveNumber(raw);
    if (parsed === null || parsed < 0) {
      setError('Ingresa una tarifa válida.');
      return;
    }

    setSaving(true);
    setError(null);
    const { error: updateErr } = await supabase
      .from('harvests')
      .update({ rate_per_kilo: parsed })
      .eq('id', harvest.id);
    setSaving(false);

    if (updateErr) {
      setError(`No se pudo asignar la tarifa: ${updateErr.message}`);
      return;
    }

    setFeedback('Tarifa actualizada.');
    await fetchData();
  };

  const payingWorker = payingWorkerId
    ? (workersMap.get(payingWorkerId) ?? null)
    : null;
  const payingWorkerPending = useMemo(() => {
    if (!payingWorkerId) return [];
    return statsByWorker.get(payingWorkerId)?.unpaidHarvests ?? [];
  }, [payingWorkerId, statsByWorker]);

  const selectedPayTotal = useMemo(() => {
    const selectedSet = new Set(selectedHarvestIds);
    return payingWorkerPending
      .filter((h) => selectedSet.has(h.id))
      .reduce((acc, h) => acc + Number(h.total_to_pay || 0), 0);
  }, [payingWorkerPending, selectedHarvestIds]);

  const selectedZeroRateCount = useMemo(() => {
    const selectedSet = new Set(selectedHarvestIds);
    return payingWorkerPending.filter(
      (h) => selectedSet.has(h.id) && Number(h.rate_per_kilo ?? 0) <= 0
    ).length;
  }, [payingWorkerPending, selectedHarvestIds]);

  // Workers eligible for bulk payment (only unpaid harvests with total > 0).
  const bulkPayableData = useMemo(() => {
    const items: Array<{
      worker: Worker;
      harvestIds: string[];
      kilos: number;
      totalAmount: number;
      skippedZeroCount: number;
    }> = [];
    let skippedZeroTotal = 0;

    for (const w of workers) {
      const s = statsByWorker.get(w.id);
      if (!s || s.unpaidHarvests.length === 0) continue;

      const payable = s.unpaidHarvests.filter(
        (h) => Number(h.total_to_pay ?? 0) > 0
      );
      const skipped = s.unpaidHarvests.length - payable.length;
      skippedZeroTotal += skipped;

      if (payable.length === 0) continue;
      items.push({
        worker: w,
        harvestIds: payable.map((h) => h.id),
        kilos: payable.reduce((acc, h) => acc + (Number(h.kilos) || 0), 0),
        totalAmount: payable.reduce(
          (acc, h) => acc + (Number(h.total_to_pay) || 0),
          0
        ),
        skippedZeroCount: skipped,
      });
    }

    const grandTotal = items.reduce((acc, i) => acc + i.totalAmount, 0);
    return { items, grandTotal, skippedZeroTotal };
  }, [workers, statsByWorker]);

  const bulkSelectedItems = useMemo(() => {
    const selectedSet = new Set(bulkSelectedWorkerIds);
    return bulkPayableData.items.filter((i) => selectedSet.has(i.worker.id));
  }, [bulkPayableData.items, bulkSelectedWorkerIds]);

  const bulkSelectedTotal = useMemo(
    () => bulkSelectedItems.reduce((acc, i) => acc + i.totalAmount, 0),
    [bulkSelectedItems]
  );

  const openBulkPay = () => {
    setSelectedWorkerId(null);
    setEditingWorker(null);
    setPayingWorkerId(null);
    setError(null);
    setFeedback(null);
    setBulkSelectedWorkerIds(bulkPayableData.items.map((i) => i.worker.id));
    setBulkPayDate(getBogotaToday());
    setBulkPayMethod('efectivo');
    setBulkPayNotes('');
    setBulkPayOpen(true);
  };

  const toggleBulkWorker = (workerId: string) => {
    setBulkSelectedWorkerIds((prev) =>
      prev.includes(workerId)
        ? prev.filter((id) => id !== workerId)
        : [...prev, workerId]
    );
  };

  const executeConfirm = async () => {
    if (!supabase || !pendingConfirm) return;
    setSaving(true);
    setError(null);
    setFeedback(null);

    if (pendingConfirm.kind === 'update_worker') {
      const { error: updateErr } = await supabase
        .from('workers')
        .update({
          name: pendingConfirm.name,
          phone: pendingConfirm.phone,
          active: pendingConfirm.active,
        })
        .eq('id', pendingConfirm.worker.id);

      if (updateErr) {
        setError(`No se pudo actualizar: ${updateErr.message}`);
      } else {
        setEditingWorker(null);
        setFeedback(`"${pendingConfirm.name}" actualizado.`);
      }
    } else if (pendingConfirm.kind === 'pay_worker') {
      const { error: rpcErr } = await supabase.rpc('pay_worker_harvests', {
        p_worker_id: pendingConfirm.worker.id,
        p_harvest_ids: pendingConfirm.harvestIds,
        p_date: pendingConfirm.date,
        p_payment_method: pendingConfirm.method,
        p_notes: pendingConfirm.notes,
      });

      if (rpcErr) {
        setError(`No se pudo registrar el pago: ${rpcErr.message}`);
      } else {
        setPayingWorkerId(null);
        setFeedback(
          `Pago de ${formatCOP(pendingConfirm.totalAmount)} registrado a ${pendingConfirm.worker.name}.`
        );
      }
    } else if (pendingConfirm.kind === 'pay_all') {
      let okCount = 0;
      let okTotal = 0;
      const failedNames: string[] = [];

      for (const entry of pendingConfirm.items) {
        const { error: rpcErr } = await supabase.rpc('pay_worker_harvests', {
          p_worker_id: entry.worker.id,
          p_harvest_ids: entry.harvestIds,
          p_date: pendingConfirm.date,
          p_payment_method: pendingConfirm.method,
          p_notes: pendingConfirm.notes,
        });

        if (rpcErr) {
          failedNames.push(entry.worker.name);
        } else {
          okCount += 1;
          okTotal += entry.totalAmount;
        }
      }

      if (failedNames.length === 0) {
        setBulkPayOpen(false);
        setFeedback(
          `Listo: ${okCount} ${okCount === 1 ? 'pago' : 'pagos'} por ${formatCOP(okTotal)}.`
        );
      } else {
        setError(
          `Se registraron ${okCount} pagos, pero fallaron: ${failedNames.join(', ')}.`
        );
      }
    } else if (pendingConfirm.kind === 'revert_payment') {
      const { error: rpcErr } = await supabase.rpc('delete_payment_safe', {
        p_payment_id: pendingConfirm.payment.id,
      });

      if (rpcErr) {
        setError(`No se pudo anular el pago: ${rpcErr.message}`);
      } else {
        setFeedback(
          `Pago a ${pendingConfirm.workerName} anulado. Entregas en pendiente.`
        );
      }
    }

    setSaving(false);
    setPendingConfirm(null);
    await fetchData();
  };

  const confirmCopy = (() => {
    if (!pendingConfirm) return { title: '', message: '', danger: false };
    if (pendingConfirm.kind === 'update_worker') {
      return {
        title: 'Guardar cambios',
        message: `¿Confirmas guardar los cambios de ${pendingConfirm.name} (${pendingConfirm.active ? 'Activo' : 'Inactivo'})?`,
        danger: !pendingConfirm.active,
      };
    }
    if (pendingConfirm.kind === 'pay_worker') {
      return {
        title: 'Confirmar pago',
        message: `¿Registrar pago de ${formatCOP(pendingConfirm.totalAmount)} a ${pendingConfirm.worker.name} (${PAYMENT_METHOD_LABELS[pendingConfirm.method]}) por ${pendingConfirm.harvestIds.length} ${pendingConfirm.harvestIds.length === 1 ? 'entrega' : 'entregas'}?`,
        danger: false,
      };
    }
    if (pendingConfirm.kind === 'pay_all') {
      return {
        title: 'Confirmar pago a todos',
        message: `¿Registrar ${pendingConfirm.items.length} ${pendingConfirm.items.length === 1 ? 'pago' : 'pagos'} por un total de ${formatCOP(pendingConfirm.totalAmount)} (${PAYMENT_METHOD_LABELS[pendingConfirm.method]}) el ${formatDateShort(pendingConfirm.date)}?`,
        danger: false,
      };
    }
    return {
      title: 'Anular pago',
      message: `¿Anular el pago de ${formatCOP(pendingConfirm.payment.amount)} a ${pendingConfirm.workerName}? Las entregas volverán a pendiente.`,
      danger: true,
    };
  })();

  const periodLabel =
    periodFilter === 'today'
      ? 'Hoy'
      : periodFilter === 'week'
        ? '7 días'
        : periodFilter === 'month'
          ? '30 días'
          : periodFilter === 'month_year'
            ? formatMonthYearLabel(
                selectedMonthYear.year,
                selectedMonthYear.month
              )
            : 'Todo';

  const selectedWorker = selectedWorkerId
    ? (workersMap.get(selectedWorkerId) ?? null)
    : null;
  const selectedStats = selectedWorker
    ? statsByWorker.get(selectedWorker.id)
    : null;

  const anySheetOpen =
    showAddForm ||
    editingWorker !== null ||
    payingWorker !== null ||
    bulkPayOpen;

  return (
    <div className="space-y-4">
      {/* Global summary card */}
      <section className="rounded-[22px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
        <div className="grid grid-cols-2 divide-x divide-[#edf0ec]">
          <div className="pr-3">
            <p className="text-xs font-medium text-[#5a655e]">
              Kilos · {periodLabel}
            </p>
            <p className="tabular-nums mt-1 text-[24px] font-extrabold leading-none tracking-[-0.03em] text-[#111814]">
              {formatKilos(globalTotals.totalKilos)}
            </p>
            <p className="mt-1.5 text-xs text-[#7c8780]">
              {globalTotals.activeCount} activos de {globalTotals.totalCount}
            </p>
          </div>

          <div className="pl-4">
            <p className="text-xs font-medium text-[#5a655e]">Por pagar</p>
            <p
              className={`tabular-nums mt-1 text-[22px] font-extrabold leading-none tracking-[-0.03em] ${
                globalTotals.pendingAmount > 0
                  ? 'text-[#b45309]'
                  : 'text-[#0f6a44]'
              }`}
            >
              {formatCOP(globalTotals.pendingAmount)}
            </p>
            <p className="tabular-nums mt-1.5 truncate text-xs text-[#7c8780]">
              Pagado {formatCOP(globalTotals.totalPaid)}
            </p>
          </div>
        </div>

        {bulkPayableData.items.length > 0 && (
          <button
            type="button"
            onClick={openBulkPay}
            className="tabular-nums mt-3.5 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[14px] bg-[#173c2d] px-4 py-2.5 text-[13px] font-semibold text-white transition active:scale-[0.99] active:bg-[#102c21]"
          >
            <Banknote className="h-4.5 w-4.5" />
            Pagar a todos ({bulkPayableData.items.length}) ·{' '}
            {formatCOP(bulkPayableData.grandTotal)}
          </button>
        )}
      </section>

      {/* Search bar */}
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#7c8780]" />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Buscar por nombre o teléfono"
          className="min-h-[44px] w-full rounded-full bg-white py-2 pr-4 pl-10 text-sm text-[#111814] shadow-[0_1px_2px_rgba(17,24,20,0.04)] ring-1 ring-[#e4e7e3] outline-none focus:ring-[#173c2d]"
        />
      </div>

      {/* Period chips & filters */}
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <FilterChips
            options={[
              { value: 'today', label: 'Hoy' },
              { value: 'week', label: '7 días' },
              { value: 'month', label: '30 días' },
              { value: 'month_year', label: 'Mes' },
              { value: 'all', label: 'Todo' },
            ]}
            value={periodFilter}
            onChange={setPeriodFilter}
          />
        </div>

        <button
          type="button"
          onClick={() => setFiltersOpen(true)}
          aria-label="Filtrar personas"
          className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition active:scale-95 ${
            statusFilter !== 'active'
              ? 'bg-[#173c2d] text-white'
              : 'bg-white text-[#4f5a53] ring-1 ring-[#e2e5e0]'
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => void fetchData()}
          disabled={loading}
          aria-label="Actualizar"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#4f5a53] ring-1 ring-[#e2e5e0] transition active:scale-95 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Month/Year picker when active */}
      {periodFilter === 'month_year' && (
        <MonthYearPicker
          value={selectedMonthYear}
          onChange={setSelectedMonthYear}
          years={availableYears}
        />
      )}

      {/* Workers inset list (Khatabook/Monzo-inspired) */}
      {loading ? (
        <ListSkeleton rows={4} />
      ) : filteredWorkers.length === 0 ? (
        <EmptyState
          icon={Users}
          title="Sin personas aquí"
          description="No hay ayudantes para este filtro. Toca «Nuevo» para agregar uno."
        />
      ) : (
        <div className="overflow-hidden rounded-[20px] bg-white shadow-[0_1px_3px_rgba(17,24,20,0.04)] divide-y divide-[#f0f2ef]">
          {filteredWorkers.map((worker) => {
            const s = statsByWorker.get(worker.id);
            const periodKilos = s?.periodKilos ?? 0;
            const periodDeliveries = s?.periodDeliveries ?? 0;
            const unpaidAmount = s?.unpaidAmount ?? 0;
            const unpaidKilos = s?.unpaidKilos ?? 0;

            return (
              <button
                key={worker.id}
                type="button"
                onClick={() => {
                  setSelectedWorkerId(worker.id);
                  setDetailTab('entregas');
                }}
                className="flex min-h-[70px] w-full items-center gap-3 px-4 py-3 text-left transition active:bg-[#f6f7f5]"
              >
                <AvatarInitials
                  name={worker.name}
                  size="md"
                  muted={!worker.active}
                />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-[15px] font-semibold text-[#111814]">
                      {worker.name}
                    </p>
                    {!worker.active && (
                      <span className="shrink-0 rounded-full bg-[#eceee9] px-2 py-0.5 text-[10px] font-semibold text-[#69746d]">
                        Inactivo
                      </span>
                    )}
                  </div>
                  <p className="tabular-nums mt-0.5 truncate text-xs text-[#69746d]">
                    {formatKilos(periodKilos)} · {periodDeliveries}{' '}
                    {periodDeliveries === 1 ? 'vez' : 'veces'}
                    {s?.lastDate ? ` · ${formatDateShort(s.lastDate)}` : ''}
                  </p>
                </div>

                <div className="shrink-0 text-right">
                  <p
                    className={`tabular-nums text-[15px] font-bold ${
                      unpaidAmount > 0 ? 'text-[#b45309]' : 'text-[#0f6a44]'
                    }`}
                  >
                    {unpaidAmount > 0 ? formatCOP(unpaidAmount) : 'Al día'}
                  </p>
                  {unpaidAmount > 0 && (
                    <p className="tabular-nums mt-0.5 text-[11px] text-[#7c8780]">
                      {formatKilos(unpaidKilos)} pend.
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Recent payments list */}
      {periodPayments.length > 0 && (
        <section className="pt-2">
          <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-[#5a655e] uppercase">
            Últimos pagos ({periodPayments.length})
          </h2>
          <div className="overflow-hidden rounded-[20px] bg-white shadow-[0_1px_3px_rgba(17,24,20,0.04)] divide-y divide-[#f0f2ef]">
            {periodPayments.slice(0, 15).map((p) => {
              const wName = workersMap.get(p.worker_id)?.name ?? 'Ayudante';
              return (
                <div
                  key={p.id}
                  className="flex min-h-[64px] items-center gap-3 px-4 py-3"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#e6efe9] text-[#173c2d]">
                    <Banknote className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[#111814]">
                      {wName}
                    </p>
                    <p className="truncate text-xs text-[#69746d]">
                      {formatDateShort(p.date)} ·{' '}
                      {PAYMENT_METHOD_LABELS[p.payment_method]}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="tabular-nums text-sm font-bold text-[#111814]">
                      {formatCOP(p.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingConfirm({
                          kind: 'revert_payment',
                          payment: p,
                          workerName: wName,
                        })
                      }
                      aria-label={`Anular pago de ${wName}`}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-rose-50 text-[#be123c] active:bg-rose-100"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <Fab
        label="Nuevo"
        onClick={() => {
          setError(null);
          setShowAddForm(true);
        }}
      />

      {/* Status filter sheet */}
      <BottomSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Mostrar personas"
      >
        <div className="overflow-hidden rounded-2xl bg-[#f8f9f7] divide-y divide-[#eceee9]">
          {(
            [
              ['active', 'Solo activas'],
              ['pending_pay', 'Con pago pendiente'],
              ['all', 'Todas (incluye inactivas)'],
            ] as [StatusFilter, string][]
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => {
                setStatusFilter(val);
                setFiltersOpen(false);
              }}
              className={`flex min-h-[52px] w-full items-center justify-between px-4 text-left text-sm ${
                statusFilter === val
                  ? 'font-bold text-[#173c2d]'
                  : 'font-medium text-[#434e47]'
              }`}
            >
              <span>{label}</span>
              {statusFilter === val && (
                <span className="h-2.5 w-2.5 rounded-full bg-[#173c2d]" />
              )}
            </button>
          ))}
        </div>
      </BottomSheet>

      {/* Worker Detail Bottom Sheet */}
      <BottomSheet
        open={selectedWorker !== null}
        onClose={() => setSelectedWorkerId(null)}
        title={selectedWorker?.name ?? 'Ayudante'}
        subtitle={
          selectedWorker?.phone
            ? selectedWorker.phone
            : selectedWorker?.active
              ? 'Activo'
              : 'Inactivo'
        }
        headerAction={
          selectedWorker && (
            <button
              type="button"
              onClick={() => startEditWorker(selectedWorker)}
              aria-label="Editar persona"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f1f3f0] text-[#434e47] active:bg-[#e4e7e2]"
            >
              <Edit3 className="h-4 w-4" />
            </button>
          )
        }
        fullHeight
        footer={
          selectedWorker && (selectedStats?.unpaidHarvests.length ?? 0) > 0 ? (
            <button
              type="button"
              onClick={() => openPayWorker(selectedWorker)}
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[16px] bg-[#173c2d] px-4 text-[15px] font-semibold text-white active:bg-[#102c21]"
            >
              <Banknote className="h-4.5 w-4.5" />
              Pagar {formatCOP(selectedStats?.unpaidAmount ?? 0)}
            </button>
          ) : undefined
        }
      >
        {selectedWorker && selectedStats && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-2xl bg-[#f4f5f3] p-3.5">
              <AvatarInitials
                name={selectedWorker.name}
                size="lg"
                muted={!selectedWorker.active}
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-[#5a655e]">
                  Por pagar ahora
                </p>
                <p
                  className={`tabular-nums text-2xl font-extrabold leading-tight ${
                    selectedStats.unpaidAmount > 0
                      ? 'text-[#b45309]'
                      : 'text-[#0f6a44]'
                  }`}
                >
                  {selectedStats.unpaidAmount > 0
                    ? formatCOP(selectedStats.unpaidAmount)
                    : 'Al día'}
                </p>
              </div>
              {selectedWorker.phone && (
                <a
                  href={`tel:${selectedWorker.phone}`}
                  aria-label="Llamar"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#173c2d] shadow-[0_1px_2px_rgba(17,24,20,0.06)]"
                >
                  <Phone className="h-4.5 w-4.5" />
                </a>
              )}
            </div>

            <div className="grid grid-cols-3 divide-x divide-[#edf0ec] rounded-2xl bg-[#f8f9f7] py-3 text-center">
              <div>
                <p className="text-[11px] text-[#69746d]">
                  Kilos ({periodLabel})
                </p>
                <p className="tabular-nums mt-0.5 text-sm font-bold text-[#111814]">
                  {formatKilos(selectedStats.periodKilos)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#69746d]">Entregas</p>
                <p className="tabular-nums mt-0.5 text-sm font-bold text-[#111814]">
                  {selectedStats.periodDeliveries}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#69746d]">Pagado</p>
                <p className="tabular-nums mt-0.5 text-sm font-bold text-[#0f6a44]">
                  {formatCOP(selectedStats.periodPaid)}
                </p>
              </div>
            </div>

            <SegmentedControl
              size="sm"
              options={[
                {
                  value: 'entregas',
                  label: `Entregas (${selectedStats.allHarvests.length})`,
                },
                {
                  value: 'pagos',
                  label: `Pagos (${selectedStats.allPayments.length})`,
                },
              ]}
              value={detailTab}
              onChange={setDetailTab}
            />

            {detailTab === 'entregas' ? (
              selectedStats.allHarvests.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#7c8780]">
                  Aún no registra entregas de café.
                </p>
              ) : (
                <div className="overflow-hidden rounded-2xl bg-[#f8f9f7] divide-y divide-[#eceee9]">
                  {selectedStats.allHarvests.map((h) => {
                    const lotName = h.lot_id
                      ? lotsMap.get(h.lot_id)?.name
                      : null;
                    return (
                      <div
                        key={h.id}
                        className="flex items-center justify-between gap-2 px-3.5 py-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-[#111814]">
                            {formatDateShort(h.date)} · {h.coffee_type}
                            {lotName ? ` · ${lotName}` : ''}
                          </p>
                          <p className="tabular-nums mt-0.5 text-[11px] text-[#69746d]">
                            {formatKilos(h.kilos)} × {formatCOP(h.rate_per_kilo)}
                            /kg
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="tabular-nums font-bold text-[#111814]">
                            {formatCOP(h.total_to_pay)}
                          </p>
                          <span
                            className={`mt-0.5 inline-block rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                              h.paid
                                ? 'bg-[#e1f3ea] text-[#0f6a44]'
                                : 'bg-amber-100 text-[#92400e]'
                            }`}
                          >
                            {h.paid ? 'Pagado' : 'Pendiente'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : selectedStats.allPayments.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#7c8780]">
                Aún no tiene pagos registrados.
              </p>
            ) : (
              <div className="overflow-hidden rounded-2xl bg-[#f8f9f7] divide-y divide-[#eceee9]">
                {selectedStats.allPayments.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 px-3.5 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#111814]">
                        {formatDateShort(p.date)} ·{' '}
                        {PAYMENT_METHOD_LABELS[p.payment_method]}
                      </p>
                      {p.notes && (
                        <p className="mt-0.5 truncate text-[11px] text-[#69746d]">
                          {p.notes}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span className="tabular-nums font-bold text-[#173c2d]">
                        {formatCOP(p.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingConfirm({
                            kind: 'revert_payment',
                            payment: p,
                            workerName: selectedWorker.name,
                          })
                        }
                        aria-label={`Anular pago de ${selectedWorker.name}`}
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-rose-50 text-[#be123c] active:bg-rose-100"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </BottomSheet>

      {/* Pay Worker Bottom Sheet */}
      <BottomSheet
        open={payingWorker !== null}
        onClose={() => {
          setPayingWorkerId(null);
          setError(null);
        }}
        title={payingWorker ? `Pagar a ${payingWorker.name}` : 'Registrar pago'}
        subtitle="Selecciona las entregas que vas a pagar"
        fullHeight
        footer={
          payingWorker && (
            <button
              type="button"
              disabled={selectedHarvestIds.length === 0 || selectedPayTotal <= 0}
              onClick={() =>
                setPendingConfirm({
                  kind: 'pay_worker',
                  worker: payingWorker,
                  harvestIds: selectedHarvestIds,
                  totalAmount: selectedPayTotal,
                  date: payDate || getBogotaToday(),
                  method: payMethod,
                  notes: payNotes.trim() || null,
                })
              }
              className="tabular-nums flex min-h-[52px] w-full items-center justify-center rounded-[16px] bg-[#173c2d] px-4 text-[15px] font-semibold text-white active:bg-[#102c21] disabled:opacity-40"
            >
              Pagar {formatCOP(selectedPayTotal)}
            </button>
          )
        }
      >
        <div className="space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          <div className="max-h-60 space-y-2 overflow-y-auto rounded-2xl bg-[#f4f5f3] p-2">
            {payingWorkerPending.map((h) => {
              const checked = selectedHarvestIds.includes(h.id);
              const zeroRate = Number(h.rate_per_kilo ?? 0) <= 0;
              return (
                <div
                  key={h.id}
                  className="rounded-xl bg-white p-3 text-xs"
                >
                  <label className="flex cursor-pointer items-center justify-between gap-2">
                    <span className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleHarvest(h.id)}
                        className="h-4.5 w-4.5 accent-[#173c2d]"
                      />
                      <span>
                        <strong className="tabular-nums text-[13px] text-[#111814]">
                          {formatKilos(h.kilos)}
                        </strong>{' '}
                        <span className="text-[#69746d]">
                          · {formatDateShort(h.date)}
                        </span>
                        <span className="tabular-nums block text-[11px] text-[#7c8780]">
                          Tarifa: {formatCOP(h.rate_per_kilo)}/kg
                        </span>
                      </span>
                    </span>
                    <span className="tabular-nums text-sm font-bold text-[#111814]">
                      {formatCOP(h.total_to_pay)}
                    </span>
                  </label>

                  {zeroRate && (
                    <div className="mt-2.5 flex items-center gap-2 border-t border-amber-100 pt-2.5">
                      <input
                        type="number"
                        inputMode="numeric"
                        min="0"
                        step="any"
                        value={rateDrafts[h.id] ?? ''}
                        onChange={(e) =>
                          setRateDrafts((prev) => ({
                            ...prev,
                            [h.id]: e.target.value,
                          }))
                        }
                        placeholder="Tarifa COP/kg"
                        className="min-h-[38px] flex-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveInlineRate(h)}
                        className="min-h-[38px] rounded-xl bg-amber-700 px-3 text-[11px] font-bold text-white"
                      >
                        Fijar tarifa
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {selectedZeroRateCount > 0 && (
            <p className="text-xs font-medium text-amber-800">
              Hay {selectedZeroRateCount} entrega(s) con tarifa $0. Fija la
              tarifa antes de pagar si corresponde.
            </p>
          )}

          <div>
            <label className="field-label">Fecha de pago</label>
            <input
              type="date"
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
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
              value={payMethod}
              onChange={(val) => setPayMethod(val as PaymentMethod)}
            />
          </div>

          <div>
            <label className="field-label">Notas (opcional)</label>
            <input
              type="text"
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              placeholder="Detalle del pago"
              className="field-base text-sm"
            />
          </div>
        </div>
      </BottomSheet>

      {/* Bulk Pay ("Pagar a todos") Bottom Sheet */}
      <BottomSheet
        open={bulkPayOpen}
        onClose={() => {
          setBulkPayOpen(false);
          setError(null);
        }}
        title="Pagar a todos"
        subtitle="Desmarca si a alguien no le pagas hoy"
        fullHeight
        footer={
          <button
            type="button"
            disabled={bulkSelectedItems.length === 0 || bulkSelectedTotal <= 0}
            onClick={() =>
              setPendingConfirm({
                kind: 'pay_all',
                items: bulkSelectedItems.map((i) => ({
                  worker: i.worker,
                  harvestIds: i.harvestIds,
                  totalAmount: i.totalAmount,
                })),
                totalAmount: bulkSelectedTotal,
                date: bulkPayDate || getBogotaToday(),
                method: bulkPayMethod,
                notes: bulkPayNotes.trim() || null,
              })
            }
            className="tabular-nums flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[16px] bg-[#173c2d] px-4 text-[15px] font-semibold text-white active:bg-[#102c21] disabled:opacity-40"
          >
            Pagar a {bulkSelectedItems.length} ·{' '}
            {formatCOP(bulkSelectedTotal)}
          </button>
        }
      >
        <div className="space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {bulkPayableData.skippedZeroTotal > 0 && (
            <div className="rounded-2xl bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900">
              Hay {bulkPayableData.skippedZeroTotal}{' '}
              {bulkPayableData.skippedZeroTotal === 1
                ? 'entrega con tarifa $0 que se omitirá.'
                : 'entregas con tarifa $0 que se omitirán.'}{' '}
              Puedes fijarlas desde el perfil de cada ayudante.
            </div>
          )}

          <div>
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-[#4f5a53]">
                Ayudantes seleccionados ({bulkSelectedItems.length}/
                {bulkPayableData.items.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  setBulkSelectedWorkerIds(
                    bulkSelectedItems.length === bulkPayableData.items.length
                      ? []
                      : bulkPayableData.items.map((i) => i.worker.id)
                  )
                }
                className="font-semibold text-[#173c2d]"
              >
                {bulkSelectedItems.length === bulkPayableData.items.length
                  ? 'Ninguno'
                  : 'Todos'}
              </button>
            </div>

            <div className="max-h-60 space-y-1.5 overflow-y-auto rounded-2xl bg-[#f4f5f3] p-2">
              {bulkPayableData.items.map((item) => {
                const checked = bulkSelectedWorkerIds.includes(item.worker.id);
                return (
                  <label
                    key={item.worker.id}
                    className="flex min-h-[56px] cursor-pointer items-center justify-between gap-2.5 rounded-xl bg-white px-3 py-2 text-xs"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleBulkWorker(item.worker.id)}
                        className="h-4.5 w-4.5 shrink-0 accent-[#173c2d]"
                      />
                      <AvatarInitials
                        name={item.worker.name}
                        size="sm"
                        muted={!item.worker.active}
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-semibold text-[#111814]">
                          {item.worker.name}
                        </span>
                        <span className="tabular-nums block text-[11px] text-[#69746d]">
                          {item.harvestIds.length}{' '}
                          {item.harvestIds.length === 1
                            ? 'entrega'
                            : 'entregas'}{' '}
                          · {formatKilos(item.kilos)}
                        </span>
                      </span>
                    </span>
                    <span className="tabular-nums shrink-0 text-sm font-bold text-[#111814]">
                      {formatCOP(item.totalAmount)}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div>
            <label className="field-label">Fecha de pago (para todos)</label>
            <input
              type="date"
              value={bulkPayDate}
              onChange={(e) => setBulkPayDate(e.target.value)}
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
              value={bulkPayMethod}
              onChange={(val) => setBulkPayMethod(val as PaymentMethod)}
            />
          </div>

          <div>
            <label className="field-label">Notas (opcional)</label>
            <input
              type="text"
              value={bulkPayNotes}
              onChange={(e) => setBulkPayNotes(e.target.value)}
              placeholder="Ej. Pago semanal del sábado"
              className="field-base text-sm"
            />
          </div>
        </div>
      </BottomSheet>

      {/* Add Worker Bottom Sheet */}
      <BottomSheet
        open={showAddForm}
        onClose={() => {
          setShowAddForm(false);
          setError(null);
        }}
        title="Nuevo ayudante"
        footer={
          <button
            type="submit"
            form="add-worker-form"
            disabled={saving}
            className="flex min-h-[52px] w-full items-center justify-center rounded-[16px] bg-[#173c2d] px-4 text-[15px] font-semibold text-white active:bg-[#102c21] disabled:opacity-50"
          >
            {saving ? 'Guardando...' : 'Guardar persona'}
          </button>
        }
      >
        <form
          id="add-worker-form"
          onSubmit={handleAddWorker}
          className="space-y-4"
        >
          {error && (
            <div className="flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="field-label">Nombre completo</label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Ej. Carlos Pérez"
              required
              className="field-base text-sm"
            />
          </div>

          <div>
            <label className="field-label">Teléfono / WhatsApp (opcional)</label>
            <input
              type="tel"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="Ej. 300 123 4567"
              className="field-base text-sm"
            />
          </div>
        </form>
      </BottomSheet>

      {/* Edit Worker Bottom Sheet */}
      <BottomSheet
        open={editingWorker !== null}
        onClose={() => {
          setEditingWorker(null);
          setError(null);
        }}
        title={editingWorker?.name ?? 'Editar persona'}
        footer={
          <button
            type="submit"
            form="edit-worker-form"
            className="flex min-h-[52px] w-full items-center justify-center rounded-[16px] bg-[#173c2d] px-4 text-[15px] font-semibold text-white active:bg-[#102c21]"
          >
            Guardar cambios
          </button>
        }
      >
        <form
          id="edit-worker-form"
          onSubmit={handleEditWorkerSubmit}
          className="space-y-4"
        >
          {error && (
            <div className="flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="field-label">Nombre</label>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
              className="field-base text-sm"
            />
          </div>

          <div>
            <label className="field-label">Teléfono</label>
            <input
              type="tel"
              value={editPhone}
              onChange={(e) => setEditPhone(e.target.value)}
              placeholder="Opcional"
              className="field-base text-sm"
            />
          </div>

          <label className="flex min-h-[50px] cursor-pointer items-center justify-between rounded-2xl bg-[#f4f5f3] px-4 text-sm">
            <span className="font-medium text-[#111814]">Persona activa</span>
            <input
              type="checkbox"
              checked={editActive}
              onChange={(e) => setEditActive(e.target.checked)}
              className="h-5 w-5 accent-[#173c2d]"
            />
          </label>
        </form>
      </BottomSheet>

      <Toast
        message={feedback ?? (!anySheetOpen ? error : null)}
        tone={feedback ? 'success' : 'error'}
        onDismiss={() => {
          setFeedback(null);
          if (!anySheetOpen) setError(null);
        }}
      />

      <ConfirmDialog
        open={pendingConfirm !== null}
        title={confirmCopy.title}
        message={confirmCopy.message}
        confirmLabel={confirmCopy.danger ? 'Confirmar' : 'Guardar'}
        danger={confirmCopy.danger}
        loading={saving}
        onConfirm={() => void executeConfirm()}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
}
