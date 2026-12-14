import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, MapPin, Package, RefreshCw, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type {
  CoffeeBatch,
  CoffeeType,
  Harvest,
  Lot,
  Payment,
  Worker,
} from '../types/database';
import { CoffeeBatchesSection } from './CoffeeBatchesSection';
import { LotsSection } from './LotsSection';
import { WorkersPaymentsSection } from './WorkersPaymentsSection';

type CoffeeSubTab = 'tandas' | 'recolectores' | 'lotes';

export function CoffeePanel() {
  const [subTab, setSubTab] = useState<CoffeeSubTab>('tandas');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [batches, setBatches] = useState<CoffeeBatch[]>([]);
  const [coffeeTypes, setCoffeeTypes] = useState<CoffeeType[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [unassignedHarvests, setUnassignedHarvests] = useState<Harvest[]>([]);
  const [unpaidHarvests, setUnpaidHarvests] = useState<Harvest[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);

  const fetchData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [
      batchesRes,
      typesRes,
      lotsRes,
      workersRes,
      unassignedRes,
      unpaidRes,
      paymentsRes,
    ] = await Promise.all([
      supabase
        .from('coffee_batches')
        .select(
          'id, code, coffee_type, source_batch_id, lot_id, process_date, input_kilos, initial_kilos, available_kilos, notes, created_at'
        )
        .order('process_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(200),
      supabase
        .from('coffee_types')
        .select('id, name, sort_order, active, created_at')
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true }),
      supabase
        .from('lots')
        .select('id, name, variety, area_ha, active, created_at')
        .order('name', { ascending: true }),
      supabase
        .from('workers')
        .select('id, name, phone, active, created_at')
        .order('name', { ascending: true }),
      supabase
        .from('harvests')
        .select(
          'id, date, worker_id, lot_id, batch_id, coffee_type, kilos, rate_per_kilo, total_to_pay, paid, payment_id, paid_at, notes, created_at, created_by'
        )
        .is('batch_id', null)
        .order('date', { ascending: false })
        .limit(200),
      supabase
        .from('harvests')
        .select(
          'id, date, worker_id, lot_id, batch_id, coffee_type, kilos, rate_per_kilo, total_to_pay, paid, payment_id, paid_at, notes, created_at, created_by'
        )
        .eq('paid', false)
        .order('date', { ascending: false })
        .limit(300),
      supabase
        .from('payments')
        .select('id, date, worker_id, amount, payment_method, notes, created_at')
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(100),
    ]);

    const firstError =
      batchesRes.error ??
      typesRes.error ??
      lotsRes.error ??
      workersRes.error ??
      unassignedRes.error ??
      unpaidRes.error ??
      paymentsRes.error;

    if (firstError) {
      setError(`Error cargando datos: ${firstError.message}`);
    }

    if (!batchesRes.error) {
      setBatches((batchesRes.data ?? []) as CoffeeBatch[]);
    }
    if (!typesRes.error) {
      setCoffeeTypes((typesRes.data ?? []) as CoffeeType[]);
    }
    if (!lotsRes.error) {
      setLots((lotsRes.data ?? []) as Lot[]);
    }
    if (!workersRes.error) {
      setWorkers((workersRes.data ?? []) as Worker[]);
    }
    if (!unassignedRes.error) {
      setUnassignedHarvests((unassignedRes.data ?? []) as Harvest[]);
    }
    if (!unpaidRes.error) {
      setUnpaidHarvests((unpaidRes.data ?? []) as Harvest[]);
    }
    if (!paymentsRes.error) {
      setPayments((paymentsRes.data ?? []) as Payment[]);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-stone-900">
            Control del Café y Equipo
          </h1>
          <p className="text-xs text-stone-600">
            Tandas, inventario general, recolectores y pagos.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchData()}
          disabled={loading}
          className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700 active:bg-stone-100"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {/* Sub-navegación móvil */}
      <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-stone-200/75 p-1">
        <button
          type="button"
          onClick={() => setSubTab('tandas')}
          className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-bold transition ${
            subTab === 'tandas'
              ? 'bg-white text-[#1b4332] shadow-xs'
              : 'text-stone-600'
          }`}
        >
          <Package className="h-3.5 w-3.5" />
          Tandas
        </button>

        <button
          type="button"
          onClick={() => setSubTab('recolectores')}
          className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-bold transition ${
            subTab === 'recolectores'
              ? 'bg-white text-[#1b4332] shadow-xs'
              : 'text-stone-600'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          Pagos
          {unpaidHarvests.length > 0 && (
            <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800">
              {unpaidHarvests.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSubTab('lotes')}
          className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-bold transition ${
            subTab === 'lotes'
              ? 'bg-white text-[#1b4332] shadow-xs'
              : 'text-stone-600'
          }`}
        >
          <MapPin className="h-3.5 w-3.5" />
          Lotes
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {subTab === 'tandas' && (
        <CoffeeBatchesSection
          batches={batches}
          coffeeTypes={coffeeTypes}
          lots={lots}
          workers={workers}
          unassignedHarvests={unassignedHarvests}
          loading={loading}
          onRefresh={fetchData}
        />
      )}

      {subTab === 'recolectores' && (
        <WorkersPaymentsSection
          workers={workers}
          unpaidHarvests={unpaidHarvests}
          payments={payments}
          loading={loading}
          onRefresh={fetchData}
        />
      )}

      {subTab === 'lotes' && <LotsSection lots={lots} onRefresh={fetchData} />}
    </div>
  );
}
