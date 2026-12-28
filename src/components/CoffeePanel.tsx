import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type {
  CoffeeBatch,
  CoffeeType,
  Harvest,
  Lot,
  Worker,
} from '../types/database';
import { CoffeeBatchesSection } from './CoffeeBatchesSection';
import { LotsSection } from './LotsSection';
import { SegmentedControl } from './ui/SegmentedControl';

type CoffeeSubTab = 'tandas' | 'lotes';

export function CoffeePanel() {
  const [subTab, setSubTab] = useState<CoffeeSubTab>('tandas');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [batches, setBatches] = useState<CoffeeBatch[]>([]);
  const [coffeeTypes, setCoffeeTypes] = useState<CoffeeType[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [unassignedHarvests, setUnassignedHarvests] = useState<Harvest[]>([]);

  const fetchData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [batchesRes, typesRes, lotsRes, workersRes, unassignedRes] =
      await Promise.all([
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
      ]);

    const firstError =
      batchesRes.error ??
      typesRes.error ??
      lotsRes.error ??
      workersRes.error ??
      unassignedRes.error;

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

    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <div className="flex-1">
          <SegmentedControl
            options={[
              { value: 'tandas', label: 'Tandas e inventario' },
              { value: 'lotes', label: 'Lotes' },
            ]}
            value={subTab}
            onChange={setSubTab}
          />
        </div>
        <button
          type="button"
          onClick={() => void fetchData()}
          disabled={loading}
          aria-label="Actualizar"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-[#4f5a53] ring-1 ring-[#e2e5e0] transition active:scale-95 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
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

      {subTab === 'lotes' && <LotsSection lots={lots} onRefresh={fetchData} />}
    </div>
  );
}
