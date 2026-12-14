import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  Phone,
  RefreshCw,
  RotateCcw,
  Search,
  UserPlus,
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

type PeriodFilter = 'today' | 'week' | 'month' | 'all';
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
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');
  const [searchQuery, setSearchQuery] = useState('');

  // Alta nueva persona
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');

  // Detalle expandido por persona
  const [expandedWorkerId, setExpandedWorkerId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'entregas' | 'pagos'>('entregas');

  // Edición de persona
  const [editingWorkerId, setEditingWorkerId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editActive, setEditActive] = useState(true);

  // Pago final a persona
  const [payingWorkerId, setPayingWorkerId] = useState<string | null>(null);
  const [selectedHarvestIds, setSelectedHarvestIds] = useState<string[]>([]);
  const [payDate, setPayDate] = useState(getBogotaToday());
  const [payMethod, setPayMethod] = useState<PaymentMethod>('efectivo');
  const [payNotes, setPayNotes] = useState('');
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});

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

  const periodStartDate = useMemo(() => {
    if (periodFilter === 'today') return getBogotaToday();
    if (periodFilter === 'week') return getBogotaDaysAgo(6);
    if (periodFilter === 'month') return getBogotaDaysAgo(29);
    return null;
  }, [periodFilter]);

  const periodHarvests = useMemo(() => {
    if (!periodStartDate) return harvests;
    return harvests.filter((h) => h.date >= periodStartDate);
  }, [harvests, periodStartDate]);

  const periodPayments = useMemo(() => {
    if (!periodStartDate) return payments;
    return payments.filter((p) => p.date >= periodStartDate);
  }, [payments, periodStartDate]);

  // Estadísticas por persona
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

  // Totales globales del resumen superior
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
    setFeedback(`"${cleanName}" agregado a Ayudante / Recolector.`);
    await fetchData();
  };

  const startEditWorker = (w: Worker) => {
    setPayingWorkerId(null);
    setEditingWorkerId(w.id);
    setEditName(w.name);
    setEditPhone(w.phone ?? '');
    setEditActive(w.active);
    setError(null);
    setFeedback(null);
  };

  const openPayWorker = (worker: Worker) => {
    setEditingWorkerId(null);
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
        setEditingWorkerId(null);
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
    } else if (pendingConfirm.kind === 'revert_payment') {
      const { error: rpcErr } = await supabase.rpc('delete_payment_safe', {
        p_payment_id: pendingConfirm.payment.id,
      });

      if (rpcErr) {
        setError(`No se pudo anular el pago: ${rpcErr.message}`);
      } else {
        setFeedback(
          `Pago a ${pendingConfirm.workerName} anulado. Sus entregas volvieron a Pendiente.`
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
        title: 'Confirmar pago final',
        message: `¿Registrar pago de ${formatCOP(pendingConfirm.totalAmount)} a ${pendingConfirm.worker.name} (${PAYMENT_METHOD_LABELS[pendingConfirm.method]}) por ${pendingConfirm.harvestIds.length} ${pendingConfirm.harvestIds.length === 1 ? 'entrega' : 'entregas'}?`,
        danger: false,
      };
    }
    return {
      title: 'Anular pago',
      message: `¿Anular el pago de ${formatCOP(pendingConfirm.payment.amount)} a ${pendingConfirm.workerName}? Las entregas volverán a quedar pendientes de pago.`,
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
          : 'Histórico';

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-stone-900">
            Ayudante / Recolector
          </h1>
          <p className="text-xs text-stone-600">
            Personas, resumen de kilos recogidos, entregas y pagos.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="flex min-h-[42px] items-center gap-1 rounded-xl bg-[#1b4332] px-3 py-2 text-xs font-bold text-white active:bg-[#143326]"
          >
            <UserPlus className="h-4 w-4" />
            Nuevo
          </button>
          <button
            type="button"
            onClick={() => void fetchData()}
            disabled={loading}
            aria-label="Actualizar"
            className="flex min-h-[42px] items-center justify-center rounded-xl border border-stone-300 bg-white px-2.5 py-2 text-stone-700 active:bg-stone-100"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Formulario nueva persona */}
      {showAddForm && (
        <form
          onSubmit={handleAddWorker}
          className="space-y-2.5 rounded-2xl border border-emerald-200 bg-white p-4 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <p className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
              <UserPlus className="h-4 w-4 text-[#1b4332]" />
              Agregar ayudante / recolector
            </p>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-xs font-semibold text-stone-500"
            >
              Cerrar
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nombre completo"
              required
              className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
            />
            <input
              type="tel"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="Teléfono / WhatsApp (opcional)"
              className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[46px] w-full rounded-xl bg-[#1b4332] px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
          >
            Guardar persona
          </button>
        </form>
      )}

      {/* Tarjetas de resumen global */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-2xl border border-emerald-900/10 bg-[#1b4332] p-3.5 text-white shadow-xs">
          <p className="text-[11px] font-medium text-[#b7e4c7]">
            Kilos ({periodLabel})
          </p>
          <p className="mt-1 text-xl font-extrabold">
            {formatKilos(globalTotals.totalKilos)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#d8f3dc]">
            {globalTotals.activeCount} activas de {globalTotals.totalCount}
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs">
          <p className="text-[11px] font-medium text-stone-500">
            Pendiente por pagar
          </p>
          <p className="mt-1 text-xl font-extrabold text-amber-700">
            {formatCOP(globalTotals.pendingAmount)}
          </p>
          <p className="mt-0.5 text-[11px] text-stone-500">
            {formatKilos(globalTotals.pendingKilos)} · Pagado ({periodLabel}):{' '}
            {formatCOP(globalTotals.totalPaid)}
          </p>
        </div>
      </div>

      {/* Filtros de periodo, estado y búsqueda */}
      <section className="space-y-2.5 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['today', 'Hoy'],
              ['week', '7 días'],
              ['month', '30 días'],
              ['all', 'Todo'],
            ] as [PeriodFilter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setPeriodFilter(key)}
              className={`min-h-[36px] rounded-xl px-3 py-1 text-xs font-semibold transition ${
                periodFilter === key
                  ? 'bg-[#1b4332] text-white'
                  : 'bg-stone-100 text-stone-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar nombre o teléfono..."
              className="min-h-[42px] w-full rounded-xl border border-stone-300 bg-stone-50 py-1.5 pr-3 pl-9 text-xs"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="min-h-[42px] rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
          >
            <option value="active">Solo activas</option>
            <option value="pending_pay">Con pago pendiente</option>
            <option value="all">Todas (incluye inactivas)</option>
          </select>
        </div>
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

      {/* Listado de personas */}
      {loading ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Cargando personas y resúmenes...
        </div>
      ) : filteredWorkers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-500">
          <Users className="mx-auto mb-2 h-6 w-6 text-stone-400" />
          No hay personas que coincidan con el filtro.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredWorkers.map((worker) => {
            const s = statsByWorker.get(worker.id);
            const pending = s?.unpaidHarvests ?? [];
            const periodKilos = s?.periodKilos ?? 0;
            const periodDeliveries = s?.periodDeliveries ?? 0;
            const periodPaid = s?.periodPaid ?? 0;
            const unpaidAmount = s?.unpaidAmount ?? 0;
            const unpaidKilos = s?.unpaidKilos ?? 0;
            const allHarvests = s?.allHarvests ?? [];
            const allPayments = s?.allPayments ?? [];

            const isExpanded = expandedWorkerId === worker.id;
            const isEditing = editingWorkerId === worker.id;
            const isPaying = payingWorkerId === worker.id;

            return (
              <article
                key={worker.id}
                className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
              >
                {/* Cabecera de la persona */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="truncate text-base font-bold text-stone-900">
                        {worker.name}
                      </h2>
                      {!worker.active && (
                        <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[10px] font-semibold text-stone-600">
                          Inactivo
                        </span>
                      )}
                    </div>

                    {worker.phone ? (
                      <a
                        href={`tel:${worker.phone}`}
                        className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-[#1b4332]"
                      >
                        <Phone className="h-3.5 w-3.5" />
                        {worker.phone}
                      </a>
                    ) : (
                      <p className="mt-0.5 text-xs text-stone-400">
                        Sin teléfono
                      </p>
                    )}
                  </div>

                  <div className="text-right">
                    <p
                      className={`text-base font-extrabold ${
                        unpaidAmount > 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {unpaidAmount > 0 ? formatCOP(unpaidAmount) : 'Al día'}
                    </p>
                    <p className="text-[11px] text-stone-500">
                      {unpaidAmount > 0
                        ? `${formatKilos(unpaidKilos)} por pagar`
                        : s?.lastDate
                          ? `Última: ${formatDateShort(s.lastDate)}`
                          : 'Sin entregas'}
                    </p>
                  </div>
                </div>

                {/* Mini resumen de kilos y pagos */}
                <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-stone-50 p-2.5 text-center">
                  <div>
                    <p className="text-[10px] font-medium text-stone-500">
                      Kilos ({periodLabel})
                    </p>
                    <p className="text-xs font-extrabold text-stone-900">
                      {formatKilos(periodKilos)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-medium text-stone-500">
                      Entregas
                    </p>
                    <p className="text-xs font-extrabold text-stone-900">
                      {periodDeliveries}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-medium text-stone-500">
                      Pagado ({periodLabel})
                    </p>
                    <p className="text-xs font-extrabold text-[#1b4332]">
                      {formatCOP(periodPaid)}
                    </p>
                  </div>
                </div>

                {/* Botones principales */}
                {!isEditing && !isPaying && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {pending.length > 0 && (
                      <button
                        type="button"
                        onClick={() => openPayWorker(worker)}
                        className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#1b4332] px-3 py-1.5 text-xs font-bold text-white active:bg-[#143326]"
                      >
                        <Banknote className="h-4 w-4" />
                        Pagar ({pending.length})
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setExpandedWorkerId(isExpanded ? null : worker.id);
                        setDetailTab('entregas');
                      }}
                      className="flex min-h-[42px] flex-1 items-center justify-center gap-1 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 active:bg-stone-100"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="h-4 w-4" />
                          Ocultar detalle
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-4 w-4" />
                          Ver detalle
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => startEditWorker(worker)}
                      aria-label={`Editar ${worker.name}`}
                      className="flex min-h-[42px] items-center justify-center rounded-xl border border-stone-300 bg-stone-50 px-3 py-1.5 text-stone-700 active:bg-stone-100"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                  </div>
                )}

                {/* Panel editar persona */}
                {isEditing && (
                  <div className="mt-3 space-y-2.5 border-t border-stone-100 pt-3">
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="Nombre"
                      className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                    />
                    <input
                      type="tel"
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      placeholder="Teléfono"
                      className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                    />
                    <label className="flex min-h-[44px] items-center justify-between rounded-xl border border-stone-200 px-3 py-2 text-sm">
                      <span className="font-medium text-stone-800">
                        Persona activa
                      </span>
                      <input
                        type="checkbox"
                        checked={editActive}
                        onChange={(e) => setEditActive(e.target.checked)}
                        className="h-5 w-5 accent-[#1b4332]"
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingWorkerId(null)}
                        className="min-h-[44px] rounded-xl border border-stone-300 bg-white text-xs font-semibold text-stone-700"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!editName.trim()) {
                            setError('El nombre no puede estar vacío.');
                            return;
                          }
                          setPendingConfirm({
                            kind: 'update_worker',
                            worker,
                            name: editName.trim(),
                            phone: editPhone.trim() || null,
                            active: editActive,
                          });
                        }}
                        className="min-h-[44px] rounded-xl bg-[#1b4332] text-xs font-bold text-white"
                      >
                        Guardar
                      </button>
                    </div>
                  </div>
                )}

                {/* Panel de pago final */}
                {isPaying && (
                  <div className="mt-3 space-y-3 border-t border-stone-100 pt-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-stone-800">
                        Selecciona entregas a pagar
                      </p>
                      <button
                        type="button"
                        onClick={() => setPayingWorkerId(null)}
                        className="text-xs font-semibold text-stone-500"
                      >
                        Cerrar
                      </button>
                    </div>

                    <div className="max-h-56 space-y-2 overflow-y-auto rounded-xl bg-stone-50 p-2">
                      {pending.map((h) => {
                        const checked = selectedHarvestIds.includes(h.id);
                        const zeroRate = Number(h.rate_per_kilo ?? 0) <= 0;
                        return (
                          <div
                            key={h.id}
                            className="rounded-xl border border-stone-200 bg-white p-2.5 text-xs"
                          >
                            <label className="flex cursor-pointer items-center justify-between gap-2">
                              <span className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleHarvest(h.id)}
                                  className="h-4 w-4 accent-[#1b4332]"
                                />
                                <span>
                                  <strong>{formatKilos(h.kilos)}</strong> ·{' '}
                                  {formatDateShort(h.date)}
                                  <span className="block text-[11px] text-stone-500">
                                    Tarifa: {formatCOP(h.rate_per_kilo)}/kg
                                  </span>
                                </span>
                              </span>
                              <span className="font-bold text-stone-900">
                                {formatCOP(h.total_to_pay)}
                              </span>
                            </label>

                            {zeroRate && (
                              <div className="mt-2 flex items-center gap-1.5 border-t border-amber-100 pt-2">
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
                                  className="min-h-[36px] flex-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveInlineRate(h)}
                                  className="min-h-[36px] rounded-lg bg-amber-700 px-2.5 text-[11px] font-bold text-white"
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
                        Hay {selectedZeroRateCount} entrega(s) con tarifa $0.
                        Fija la tarifa antes de pagar si corresponde.
                      </p>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                          Fecha de pago
                        </label>
                        <input
                          type="date"
                          value={payDate}
                          onChange={(e) => setPayDate(e.target.value)}
                          className="min-h-[42px] w-full rounded-xl border border-stone-300 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                          Medio de pago
                        </label>
                        <select
                          value={payMethod}
                          onChange={(e) =>
                            setPayMethod(e.target.value as PaymentMethod)
                          }
                          className="min-h-[42px] w-full rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="efectivo">Efectivo</option>
                          <option value="transferencia">Transferencia</option>
                          <option value="otro">Otro</option>
                        </select>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={payNotes}
                      onChange={(e) => setPayNotes(e.target.value)}
                      placeholder="Notas del pago (opcional)"
                      className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 py-1.5 text-xs"
                    />

                    <button
                      type="button"
                      disabled={
                        selectedHarvestIds.length === 0 || selectedPayTotal <= 0
                      }
                      onClick={() =>
                        setPendingConfirm({
                          kind: 'pay_worker',
                          worker,
                          harvestIds: selectedHarvestIds,
                          totalAmount: selectedPayTotal,
                          date: payDate || getBogotaToday(),
                          method: payMethod,
                          notes: payNotes.trim() || null,
                        })
                      }
                      className="min-h-[48px] w-full rounded-xl bg-[#1b4332] px-4 py-2 text-sm font-bold text-white disabled:opacity-45"
                    >
                      Pagar {formatCOP(selectedPayTotal)}
                    </button>
                  </div>
                )}

                {/* Detalle expandible de entregas y pagos de la persona */}
                {isExpanded && !isEditing && !isPaying && (
                  <div className="mt-3 space-y-2.5 border-t border-stone-100 pt-3">
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => setDetailTab('entregas')}
                        className={`min-h-[34px] rounded-lg ${
                          detailTab === 'entregas'
                            ? 'bg-white text-[#1b4332] shadow-xs'
                            : 'text-stone-600'
                        }`}
                      >
                        Entregas ({allHarvests.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setDetailTab('pagos')}
                        className={`min-h-[34px] rounded-lg ${
                          detailTab === 'pagos'
                            ? 'bg-white text-[#1b4332] shadow-xs'
                            : 'text-stone-600'
                        }`}
                      >
                        Pagos ({allPayments.length})
                      </button>
                    </div>

                    {detailTab === 'entregas' ? (
                      allHarvests.length === 0 ? (
                        <p className="py-3 text-center text-xs text-stone-500">
                          Aún no registra entregas de café.
                        </p>
                      ) : (
                        <div className="max-h-60 space-y-1.5 overflow-y-auto">
                          {allHarvests.map((h) => {
                            const lotName = h.lot_id
                              ? lotsMap.get(h.lot_id)?.name
                              : null;
                            return (
                              <div
                                key={h.id}
                                className="flex items-center justify-between gap-2 rounded-xl bg-stone-50 px-3 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <p className="font-semibold text-stone-800">
                                    {formatDateShort(h.date)} · {h.coffee_type}
                                    {lotName ? ` · ${lotName}` : ''}
                                  </p>
                                  <p className="text-[11px] text-stone-500">
                                    {formatKilos(h.kilos)} ×{' '}
                                    {formatCOP(h.rate_per_kilo)}/kg
                                  </p>
                                </div>
                                <div className="text-right">
                                  <p className="font-bold text-stone-900">
                                    {formatCOP(h.total_to_pay)}
                                  </p>
                                  <span
                                    className={`inline-block rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                      h.paid
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-amber-100 text-amber-800'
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
                    ) : allPayments.length === 0 ? (
                      <p className="py-3 text-center text-xs text-stone-500">
                        Aún no tiene pagos registrados.
                      </p>
                    ) : (
                      <div className="max-h-60 space-y-1.5 overflow-y-auto">
                        {allPayments.map((p) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-between gap-2 rounded-xl bg-stone-50 px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-stone-800">
                                {formatDateShort(p.date)} ·{' '}
                                {PAYMENT_METHOD_LABELS[p.payment_method]}
                              </p>
                              {p.notes && (
                                <p className="truncate text-[11px] text-stone-500">
                                  {p.notes}
                                </p>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              <span className="font-bold text-[#1b4332]">
                                {formatCOP(p.amount)}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingConfirm({
                                    kind: 'revert_payment',
                                    payment: p,
                                    workerName: worker.name,
                                  })
                                }
                                title="Anular pago"
                                aria-label={`Anular pago de ${worker.name}`}
                                className="flex min-h-[32px] items-center justify-center rounded-lg border border-rose-200 bg-rose-50 px-2 text-rose-700 active:bg-rose-100"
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
              </article>
            );
          })}
        </div>
      )}

      {/* Historial reciente de pagos */}
      <section className="space-y-2.5 pt-2">
        <h3 className="text-sm font-bold text-stone-900">
          Últimos pagos realizados ({periodPayments.length})
        </h3>

        {periodPayments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-5 text-center text-xs text-stone-500">
            No hay pagos registrados en este período.
          </div>
        ) : (
          periodPayments.slice(0, 20).map((p) => {
            const wName = workersMap.get(p.worker_id)?.name ?? 'Recolector';
            return (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-stone-900">
                    {wName}
                  </p>
                  <p className="text-xs text-stone-500">
                    {formatDateShort(p.date)} ·{' '}
                    {PAYMENT_METHOD_LABELS[p.payment_method]}
                  </p>
                  {p.notes && (
                    <p className="mt-0.5 truncate text-[11px] text-stone-500">
                      {p.notes}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-sm font-extrabold text-[#1b4332]">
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
                    title="Anular pago"
                    aria-label={`Anular pago de ${wName}`}
                    className="flex min-h-[38px] items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-2.5 text-rose-700 active:bg-rose-100"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </section>

      <ConfirmDialog
        open={pendingConfirm !== null}
        title={confirmCopy.title}
        message={confirmCopy.message}
        confirmLabel={confirmCopy.danger ? 'Sí, confirmar' : 'Confirmar'}
        danger={confirmCopy.danger}
        loading={saving}
        onConfirm={() => void executeConfirm()}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
}
