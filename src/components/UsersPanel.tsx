import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  MailPlus,
  RefreshCw,
  Shield,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import {
  ROLE_LABELS,
  type AllowedEmail,
  type Profile,
  type UserRole,
} from '../types/database';
import { ConfirmDialog } from './ConfirmDialog';

type ConfirmAction =
  | { kind: 'add'; email: string; fullName: string; role: UserRole }
  | {
      kind: 'update_whitelist';
      item: AllowedEmail;
      fullName: string;
      role: UserRole;
      active: boolean;
    }
  | { kind: 'delete_whitelist'; item: AllowedEmail }
  | { kind: 'reset_operational_data'; clearWorkersAndLots: boolean };

export function UsersPanel() {
  const { user: currentUser, refreshProfile } = useAuth();
  const [whitelist, setWhitelist] = useState<AllowedEmail[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('encargado');

  const [editingEmail, setEditingEmail] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('operativo');
  const [editActive, setEditActive] = useState(true);

  const [pendingConfirm, setPendingConfirm] = useState<ConfirmAction | null>(
    null
  );
  const [saving, setSaving] = useState(false);
  const [clearWorkersAndLots, setClearWorkersAndLots] = useState(true);
  const [resetConfirmWord, setResetConfirmWord] = useState('');

  const currentUserEmail = currentUser?.email?.toLowerCase().trim() ?? '';

  const fetchData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [whitelistRes, profilesRes] = await Promise.all([
      supabase
        .from('allowed_emails')
        .select('email, full_name, role, active, created_at')
        .order('created_at', { ascending: true }),
      supabase
        .from('profiles')
        .select('id, email, full_name, role, active, created_at')
        .order('created_at', { ascending: true }),
    ]);

    if (whitelistRes.error) {
      setError(`Error al cargar lista blanca: ${whitelistRes.error.message}`);
    } else {
      setWhitelist((whitelistRes.data ?? []) as AllowedEmail[]);
    }

    if (!profilesRes.error) {
      setProfiles((profilesRes.data ?? []) as Profile[]);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    const normalized = newEmail.trim().toLowerCase();
    if (!normalized || !normalized.includes('@')) {
      setError('Ingresa un correo electrónico válido.');
      return;
    }

    setPendingConfirm({
      kind: 'add',
      email: normalized,
      fullName: newName.trim(),
      role: newRole,
    });
  };

  const startEdit = (item: AllowedEmail) => {
    setEditingEmail(item.email);
    setEditName(item.full_name);
    setEditRole(item.role);
    setEditActive(item.active);
    setError(null);
    setFeedback(null);
  };

  const executeConfirm = async () => {
    if (!supabase || !pendingConfirm) return;
    setSaving(true);
    setError(null);
    setFeedback(null);

    if (pendingConfirm.kind === 'add') {
      const { error: insertErr } = await supabase
        .from('allowed_emails')
        .insert({
          email: pendingConfirm.email,
          full_name: pendingConfirm.fullName,
          role: pendingConfirm.role,
          active: true,
        });

      if (insertErr) {
        setError(
          insertErr.message.includes('duplicate')
            ? 'Ese correo ya está en la lista blanca.'
            : `No se pudo agregar: ${insertErr.message}`
        );
      } else {
        setNewEmail('');
        setNewName('');
        setNewRole('encargado');
        setFeedback(`Correo ${pendingConfirm.email} autorizado.`);
      }
    } else if (pendingConfirm.kind === 'update_whitelist') {
      const { error: updateErr } = await supabase
        .from('allowed_emails')
        .update({
          full_name: pendingConfirm.fullName,
          role: pendingConfirm.role,
          active: pendingConfirm.active,
        })
        .eq('email', pendingConfirm.item.email);

      if (updateErr) {
        setError(`No se pudo actualizar: ${updateErr.message}`);
      } else {
        setEditingEmail(null);
        setFeedback('Permisos actualizados correctamente.');
        if (pendingConfirm.item.email === currentUserEmail) {
          await refreshProfile();
        }
      }
    } else if (pendingConfirm.kind === 'delete_whitelist') {
      const { error: deleteErr } = await supabase
        .from('allowed_emails')
        .delete()
        .eq('email', pendingConfirm.item.email);

      if (deleteErr) {
        setError(`No se pudo quitar de la lista: ${deleteErr.message}`);
      } else {
        setEditingEmail(null);
        setFeedback(`Se revocó el acceso a ${pendingConfirm.item.email}.`);
      }
    } else if (pendingConfirm.kind === 'reset_operational_data') {
      const { data: resetData, error: rpcErr } = await supabase.rpc(
        'admin_reset_operational_data',
        { p_clear_workers_and_lots: pendingConfirm.clearWorkersAndLots }
      );

      if (rpcErr) {
        setError(`No se pudieron borrar los datos: ${rpcErr.message}`);
      } else {
        const counts = (resetData ?? {}) as Record<string, number>;
        setResetConfirmWord('');
        setFeedback(
          `Datos eliminados: ${counts.harvests ?? 0} recolecciones, ${counts.batches ?? 0} tandas, ${counts.payments ?? 0} pagos, ${counts.expenses ?? 0} gastos, ${counts.sales ?? 0} ventas${
            pendingConfirm.clearWorkersAndLots
              ? `, ${counts.workers ?? 0} recolectores y ${counts.lots ?? 0} lotes`
              : ''
          }. Usuarios, roles y lista blanca intactos.`
        );
      }
    }

    setSaving(false);
    setPendingConfirm(null);
    await fetchData();
  };

  const connectedEmails = new Set(
    profiles.map((p) => p.email?.toLowerCase().trim()).filter(Boolean)
  );

  const confirmCopy = (() => {
    if (!pendingConfirm) return { title: '', message: '', danger: false };
    if (pendingConfirm.kind === 'add') {
      return {
        title: 'Autorizar correo',
        message: `¿Autorizar a ${pendingConfirm.email} con rol ${ROLE_LABELS[pendingConfirm.role]}?`,
        danger: false,
      };
    }
    if (pendingConfirm.kind === 'update_whitelist') {
      return {
        title: 'Confirmar cambios',
        message: `¿Guardar cambios para ${pendingConfirm.item.email} (${ROLE_LABELS[pendingConfirm.role]}, ${pendingConfirm.active ? 'Activo' : 'Inactivo'})?`,
        danger: !pendingConfirm.active,
      };
    }
    if (pendingConfirm.kind === 'reset_operational_data') {
      return {
        title: 'Borrar datos operativos',
        message: pendingConfirm.clearWorkersAndLots
          ? 'Se borrarán PERMANENTEMENTE recolecciones, tandas, pagos, gastos, ventas, recolectores y lotes. Se conservarán usuarios, roles, lista blanca, tipos de café y categorías.'
          : 'Se borrarán PERMANENTEMENTE recolecciones, tandas, pagos, gastos y ventas. Se conservarán recolectores, lotes, usuarios, roles y lista blanca.',
        danger: true,
      };
    }
    return {
      title: 'Quitar de la lista blanca',
      message: `¿Revocar el acceso de ${pendingConfirm.item.email}? No podrá volver a entrar ni consultar datos.`,
      danger: true,
    };
  })();

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-stone-900">
            Lista Blanca y Equipo
          </h2>
          <p className="text-xs text-stone-600">
            Solo los correos aquí autorizados pueden entrar con Google.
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

      <form
        onSubmit={handleAddSubmit}
        className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
      >
        <p className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
          <MailPlus className="h-4 w-4 text-[#1b4332]" />
          Autorizar nuevo correo
        </p>

        <input
          type="email"
          inputMode="email"
          value={newEmail}
          onChange={(e) => setNewEmail(e.target.value)}
          placeholder="correo.persona@gmail.com"
          className="min-h-[46px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm outline-none focus:border-[#1b4332] focus:bg-white"
          required
        />

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nombre (ej. Carlos Mayordomo)"
            className="min-h-[46px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm outline-none focus:border-[#1b4332] focus:bg-white"
          />

          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as UserRole)}
            className="min-h-[46px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
          >
            <option value="encargado">Encargado (Mayordomo)</option>
            <option value="operativo">Operativo (Auxiliar)</option>
            <option value="admin">Dueño (Admin)</option>
          </select>
        </div>

        <button
          type="submit"
          className="min-h-[48px] w-full rounded-xl bg-[#1b4332] px-4 py-2.5 text-sm font-semibold text-white active:bg-[#143326]"
        >
          Agregar a lista blanca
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

      {loading ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Cargando lista blanca...
        </div>
      ) : (
        <div className="space-y-3">
          {whitelist.map((item) => {
            const isSelf = item.email === currentUserEmail;
            const isEditingThis = editingEmail === item.email;
            const hasSignedIn = connectedEmails.has(item.email);

            return (
              <div
                key={item.email}
                className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-stone-900">
                      {item.full_name || item.email}
                      {isSelf && (
                        <span className="ml-1.5 rounded-md bg-stone-100 px-1.5 py-0.5 text-[11px] font-medium text-stone-600">
                          Tú
                        </span>
                      )}
                    </p>
                    <p className="truncate text-xs text-stone-500">
                      {item.email}
                    </p>
                    <p className="mt-1 text-[11px] text-stone-400">
                      {hasSignedIn
                        ? 'Ya ingresó a la app'
                        : 'Pendiente por primer ingreso'}
                    </p>
                  </div>

                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
                      item.active
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-stone-200 text-stone-600'
                    }`}
                  >
                    {item.active ? (
                      <UserCheck className="h-3.5 w-3.5" />
                    ) : (
                      <UserX className="h-3.5 w-3.5" />
                    )}
                    {item.active ? ROLE_LABELS[item.role] : 'Inactivo'}
                  </span>
                </div>

                {!isEditingThis ? (
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => startEdit(item)}
                      className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm font-semibold text-stone-800 active:bg-stone-100"
                    >
                      <Shield className="h-4 w-4" />
                      Editar
                    </button>
                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() =>
                          setPendingConfirm({
                            kind: 'delete_whitelist',
                            item,
                          })
                        }
                        aria-label={`Quitar ${item.email}`}
                        className="flex min-h-[44px] items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 active:bg-rose-100"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="mt-3 space-y-3 border-t border-stone-100 pt-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-stone-700">
                        Nombre
                      </label>
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-stone-700">
                        Rol
                      </label>
                      <select
                        value={editRole}
                        onChange={(e) =>
                          setEditRole(e.target.value as UserRole)
                        }
                        disabled={isSelf}
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm disabled:bg-stone-100"
                      >
                        <option value="admin">Dueño (Admin)</option>
                        <option value="encargado">Encargado (Mayordomo)</option>
                        <option value="operativo">Operativo (Auxiliar)</option>
                      </select>
                    </div>

                    <label className="flex min-h-[44px] items-center justify-between rounded-xl border border-stone-200 px-3 py-2 text-sm">
                      <span className="font-medium text-stone-800">
                        Acceso activo
                      </span>
                      <input
                        type="checkbox"
                        checked={editActive}
                        disabled={isSelf}
                        onChange={(e) => setEditActive(e.target.checked)}
                        className="h-5 w-5 accent-[#1b4332]"
                      />
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingEmail(null)}
                        className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold text-stone-700"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingConfirm({
                            kind: 'update_whitelist',
                            item,
                            fullName: editName.trim(),
                            role: editRole,
                            active: editActive,
                          })
                        }
                        className="min-h-[44px] rounded-xl bg-[#1b4332] px-3 py-2 text-sm font-semibold text-white"
                      >
                        Guardar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Zona de administración: Limpieza de datos de prueba */}
      <section className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50/50 p-4 shadow-xs">
        <div className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" />
          <div>
            <h3 className="text-sm font-bold text-rose-950">
              Reiniciar datos de la finca (Solo Dueño)
            </h3>
            <p className="mt-0.5 text-xs text-rose-900">
              Borra toda la información operativa de prueba (recolecciones,
              tandas, pagos, gastos y ventas).{' '}
              <strong>
                Conserva intactos usuarios, roles, lista blanca, tipos de café y
                categorías de gastos.
              </strong>
            </p>
          </div>
        </div>

        <label className="flex min-h-[42px] cursor-pointer items-center justify-between gap-2 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs">
          <span className="font-medium text-stone-800">
            Borrar también recolectores y lotes
          </span>
          <input
            type="checkbox"
            checked={clearWorkersAndLots}
            onChange={(e) => setClearWorkersAndLots(e.target.checked)}
            className="h-4 w-4 accent-rose-600"
          />
        </label>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-rose-900">
            Para habilitar el botón escribe <code>BORRAR</code>:
          </label>
          <input
            type="text"
            value={resetConfirmWord}
            onChange={(e) => setResetConfirmWord(e.target.value)}
            placeholder="Escribe BORRAR"
            className="min-h-[42px] w-full rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-sm uppercase"
          />
        </div>

        <button
          type="button"
          disabled={resetConfirmWord.trim().toUpperCase() !== 'BORRAR' || saving}
          onClick={() =>
            setPendingConfirm({
              kind: 'reset_operational_data',
              clearWorkersAndLots,
            })
          }
          className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white active:bg-rose-700 disabled:opacity-40"
        >
          <Trash2 className="h-4 w-4" />
          Borrar todos los datos operativos
        </button>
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
