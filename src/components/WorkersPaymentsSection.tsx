import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Edit3,
  Phone,
  RotateCcw,
  UserPlus,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  formatCOP,
  formatDateShort,
  formatKilos,
  getBogotaToday,
  parsePositiveNumber,
} from '../lib/format';
import {
  PAYMENT_METHOD_LABELS,
  type Harvest,
  type Payment,
  type PaymentMethod,
  type Worker,
} from '../types/database';
import { ConfirmDialog } from './ConfirmDialog';

interface WorkersPaymentsSectionProps {
  workers: Worker[];
  unpaidHarvests: Harvest[];
  payments: Payment[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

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

export function WorkersPaymentsSection({
  workers,
  unpaidHarvests,
  payments,
  loading,
  onRefresh,
}: WorkersPaymentsSectionProps) {
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Nuevo recolector
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');

  // Editar recolector
  const [editingWorkerId, setEditingWorkerId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editActive, setEditActive] = useState(true);

  // Pago a recolector
  const [payingWorkerId, setPayingWorkerId] = useState<string | null>(null);
  const [selectedHarvestIds, setSelectedHarvestIds] = useState<string[]>([]);
  const [payDate, setPayDate] = useState(getBogotaToday());
  const [payMethod, setPayMethod] = useState<PaymentMethod>('efectivo');
  const [payNotes, setPayNotes] = useState('');

  // Asignación rápida de tarifa para entregas de operativo ($0)
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});

  const [pendingConfirm, setPendingConfirm] = useState<ConfirmAction | null>(
    null
  );

  const workersMap = useMemo(
    () => new Map(workers.map((w) => [w.id, w])),
    [workers]
  );

  const unpaidByWorker = useMemo(() => {
    const map = new Map<string, Harvest[]>();
    for (const h of unpaidHarvests) {
      const list = map.get(h.worker_id) ?? [];
      list.push(h);
      map.set(h.worker_id, list);
    }
    return map;
  }, [unpaidHarvests]);

  const paidTotalByWorker = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of payments) {
      map.set(p.worker_id, (map.get(p.worker_id) ?? 0) + Number(p.amount || 0));
    }
    return map;
  }, [payments]);

  const totalPendingAll = useMemo(
    () =>
      unpaidHarvests.reduce((acc, h) => acc + Number(h.total_to_pay || 0), 0),
    [unpaidHarvests]
  );

  const handleAddWorker = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setError(null);
    setFeedback(null);

    const cleanName = newName.trim();
    if (!cleanName) {
      setError('Escribe el nombre del recolector.');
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
      setError(`No se pudo crear el recolector: ${insertErr.message}`);
      return;
    }

    setNewName('');
    setNewPhone('');
    setFeedback(`Recolector "${cleanName}" agregado.`);
    await onRefresh();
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
    const pending = unpaidByWorker.get(worker.id) ?? [];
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
    await onRefresh();
  };

  const payingWorkerPending = useMemo(() => {
    if (!payingWorkerId) return [];
    return unpaidByWorker.get(payingWorkerId) ?? [];
  }, [payingWorkerId, unpaidByWorker]);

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
        setFeedback(`Recolector "${pendingConfirm.name}" actualizado.`);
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
    await onRefresh();
  };

  const confirmCopy = (() => {
    if (!pendingConfirm) return { title: '', message: '', danger: false };
    if (pendingConfirm.kind === 'update_worker') {
      return {
        title: 'Guardar recolector',
        message: `¿Confirmas guardar cambios para ${pendingConfirm.name} (${pendingConfirm.active ? 'Activo' : 'Inactivo'})?`,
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

  return (
    <div className="space-y-4">
      {/* Resumen nómina pendiente */}
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
        <p className="text-xs font-medium text-stone-500">
          Total pendiente por pagar a recolectores
        </p>
        <p className="mt-1 text-2xl font-extrabold text-amber-700">
          {formatCOP(totalPendingAll)}
        </p>
        <p className="mt-0.5 text-xs text-stone-500">
          {unpaidHarvests.length}{' '}
          {unpaidHarvests.length === 1
            ? 'entrega pendiente'
            : 'entregas pendientes'}{' '}
          · Sin adelantos (pago final)
        </p>
      </section>

      {/* Agregar recolector */}
      <form
        onSubmit={handleAddWorker}
        className="space-y-2.5 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
      >
        <p className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
          <UserPlus className="h-4 w-4 text-[#1b4332]" />
          Nuevo recolector
        </p>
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
          className="min-h-[46px] w-full rounded-xl bg-[#1b4332] px-4 py-2 text-sm font-bold text-white active:bg-[#143326] disabled:opacity-50"
        >
          Agregar recolector
        </button>
      </form>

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

      {/* Lista de recolectores */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-stone-900">
          Recolectores ({workers.length})
        </h3>

        {loading ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
            Cargando recolectores...
          </div>
        ) : workers.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-500">
            Aún no hay recolectores registrados.
          </div>
        ) : (
          workers.map((worker) => {
            const pending = unpaidByWorker.get(worker.id) ?? [];
            const pendingKilos = pending.reduce(
              (acc, h) => acc + Number(h.kilos || 0),
              0
            );
            const pendingAmount = pending.reduce(
              (acc, h) => acc + Number(h.total_to_pay || 0),
              0
            );
            const paidTotal = paidTotalByWorker.get(worker.id) ?? 0;
            const isEditing = editingWorkerId === worker.id;
            const isPaying = payingWorkerId === worker.id;

            return (
              <article
                key={worker.id}
                className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-base font-bold text-stone-900">
                        {worker.name}
                      </p>
                      {!worker.active && (
                        <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[11px] font-semibold text-stone-600">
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
                        pendingAmount > 0 ? 'text-amber-700' : 'text-stone-400'
                      }`}
                    >
                      {formatCOP(pendingAmount)}
                    </p>
                    <p className="text-[11px] text-stone-500">
                      {pending.length > 0
                        ? `${formatKilos(pendingKilos)} pendientes`
                        : `Pagado: ${formatCOP(paidTotal)}`}
                    </p>
                  </div>
                </div>

                {/* Botones de acción */}
                {!isEditing && !isPaying && (
                  <div className="mt-3 flex gap-2">
                    {pending.length > 0 && (
                      <button
                        type="button"
                        onClick={() => openPayWorker(worker)}
                        className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#1b4332] px-3 py-2 text-xs font-bold text-white active:bg-[#143326]"
                      >
                        <Banknote className="h-4 w-4" />
                        Pagar ({pending.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => startEditWorker(worker)}
                      className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-semibold text-stone-800 active:bg-stone-100"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Editar
                    </button>
                  </div>
                )}

                {/* Panel de edición del recolector */}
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
                        Recolector activo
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

                {/* Panel de pago final al recolector */}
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
                                  step="50"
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
                        Hay {selectedZeroRateCount} entrega(s) con tarifa $0
                        (registrada por operativo). Fija su tarifa antes de
                        pagar si corresponde.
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
              </article>
            );
          })
        )}
      </div>

      {/* Historial de pagos */}
      <div className="space-y-2.5 pt-2">
        <h3 className="text-sm font-bold text-stone-900">
          Historial de pagos ({payments.length})
        </h3>

        {payments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-5 text-center text-xs text-stone-500">
            Aún no se han registrado pagos finales.
          </div>
        ) : (
          payments.map((p) => {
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
      </div>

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
