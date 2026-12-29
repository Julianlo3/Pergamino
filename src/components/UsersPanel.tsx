import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ChevronRight,
  RefreshCw,
  Trash2,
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
import { AvatarInitials } from './ui/AvatarInitials';
import { BottomSheet } from './ui/BottomSheet';
import { Fab } from './ui/Fab';
import { ListSkeleton } from './ui/ListStates';
import { Toast } from './ui/Toast';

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
  | {
      kind: 'reset_operational_data';
      clearWorkersAndLots: boolean;
      clearInvestments: boolean;
    };

export function UsersPanel() {
  const { user: currentUser, refreshProfile } = useAuth();
  const [whitelist, setWhitelist] = useState<AllowedEmail[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('encargado');

  const [editingItem, setEditingItem] = useState<AllowedEmail | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('operativo');
  const [editActive, setEditActive] = useState(true);

  const [resetSheetOpen, setResetSheetOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<ConfirmAction | null>(
    null
  );
  const [saving, setSaving] = useState(false);
  const [clearWorkersAndLots, setClearWorkersAndLots] = useState(true);
  const [clearInvestments, setClearInvestments] = useState(false);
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
      setError(`Error cargando equipo: ${whitelistRes.error.message}`);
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
    setEditingItem(item);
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
            ? 'Ese correo ya está autorizado.'
            : `No se pudo agregar: ${insertErr.message}`
        );
      } else {
        setNewEmail('');
        setNewName('');
        setNewRole('encargado');
        setAddOpen(false);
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
        setEditingItem(null);
        setFeedback('Permisos actualizados.');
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
        setError(`No se pudo quitar: ${deleteErr.message}`);
      } else {
        setEditingItem(null);
        setFeedback(`Acceso revocado para ${pendingConfirm.item.email}.`);
      }
    } else if (pendingConfirm.kind === 'reset_operational_data') {
      const { data: resetData, error: rpcErr } = await supabase.rpc(
        'admin_reset_operational_data',
        {
          p_clear_workers_and_lots: pendingConfirm.clearWorkersAndLots,
          p_clear_investments: pendingConfirm.clearInvestments,
        }
      );

      if (rpcErr) {
        setError(`No se pudieron borrar los datos: ${rpcErr.message}`);
      } else {
        const counts = (resetData ?? {}) as Record<string, number>;
        setResetConfirmWord('');
        setClearInvestments(false);
        setResetSheetOpen(false);
        const invSuffix = pendingConfirm.clearInvestments
          ? ` y ${counts.investments ?? 0} inversiones`
          : '';
        setFeedback(
          `Listo: ${counts.harvests ?? 0} entregas, ${counts.batches ?? 0} tandas, ${counts.payments ?? 0} pagos, ${counts.expenses ?? 0} gastos, ${counts.sales ?? 0} ventas${invSuffix} eliminadas.`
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
        title: 'Autorizar cuenta',
        message: `¿Permitir el acceso a ${pendingConfirm.email} como ${ROLE_LABELS[pendingConfirm.role]}?`,
        danger: false,
      };
    }
    if (pendingConfirm.kind === 'update_whitelist') {
      return {
        title: 'Guardar cambios',
        message: `¿Confirmar cambios para ${pendingConfirm.item.email} (${ROLE_LABELS[pendingConfirm.role]}, ${pendingConfirm.active ? 'Activo' : 'Inactivo'})?`,
        danger: !pendingConfirm.active,
      };
    }
    if (pendingConfirm.kind === 'reset_operational_data') {
      const extras: string[] = [];
      if (pendingConfirm.clearWorkersAndLots) extras.push('ayudantes y lotes');
      if (pendingConfirm.clearInvestments) extras.push('inversiones');
      const kept = pendingConfirm.clearInvestments
        ? 'Se conservan las cuentas y configuraciones.'
        : 'Se conservan las inversiones, cuentas y configuraciones.';
      return {
        title: 'Borrar datos de prueba',
        message: `Se borrarán permanentemente entregas, tandas, pagos, gastos, ventas${extras.length > 0 ? `, ${extras.join(' e ')}` : ''}. ${kept}`,
        danger: true,
      };
    }
    return {
      title: 'Quitar acceso',
      message: `¿Revocar el acceso a ${pendingConfirm.item.email}? No podrá volver a entrar.`,
      danger: true,
    };
  })();

  const isEditingSelf = editingItem?.email === currentUserEmail;
  const anySheetOpen = addOpen || editingItem !== null || resetSheetOpen;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-[#5a655e]">
          Solo estas cuentas de Google pueden entrar a la app.
        </p>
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

      {loading ? (
        <ListSkeleton rows={3} />
      ) : (
        <div className="overflow-hidden rounded-[20px] bg-white shadow-[0_1px_3px_rgba(17,24,20,0.04)] divide-y divide-[#f0f2ef]">
          {whitelist.map((item) => {
            const isSelf = item.email === currentUserEmail;
            const hasSignedIn = connectedEmails.has(item.email);
            const displayName = item.full_name || item.email;

            return (
              <button
                key={item.email}
                type="button"
                onClick={() => startEdit(item)}
                className="flex min-h-[72px] w-full items-center gap-3 px-4 py-3 text-left transition active:bg-[#f6f7f5]"
              >
                <AvatarInitials
                  name={displayName}
                  size="md"
                  muted={!item.active}
                />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-[15px] font-semibold text-[#111814]">
                      {displayName}
                    </p>
                    {isSelf && (
                      <span className="shrink-0 rounded-full bg-[#eceee9] px-1.5 py-0.5 text-[10px] font-semibold text-[#5a655e]">
                        Tú
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs text-[#69746d]">
                    {item.email}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#9aa39d]">
                    {hasSignedIn ? 'Ya ingresó' : 'Aún sin primer ingreso'}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <span
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                      item.active
                        ? 'bg-[#e6efe9] text-[#173c2d]'
                        : 'bg-[#eceee9] text-[#69746d]'
                    }`}
                  >
                    {item.active ? ROLE_LABELS[item.role] : 'Inactivo'}
                  </span>
                  <ChevronRight className="h-4 w-4 text-[#b5bdb7]" />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Subtle tucked-away danger card */}
      <section className="pt-4">
        <p className="mb-2 px-1 text-xs font-semibold tracking-wide text-[#7c8780] uppercase">
          Mantenimiento
        </p>
        <button
          type="button"
          onClick={() => {
            setResetConfirmWord('');
            setClearInvestments(false);
            setError(null);
            setResetSheetOpen(true);
          }}
          className="flex min-h-[62px] w-full items-center gap-3 rounded-[20px] bg-white px-4 py-3 text-left shadow-[0_1px_3px_rgba(17,24,20,0.04)] transition active:bg-rose-50/60"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-50 text-[#be123c]">
            <Trash2 className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-[#be123c]">
              Limpiar datos de prueba
            </p>
            <p className="truncate text-xs text-[#69746d]">
              Borra entregas, tandas, pagos, gastos y ventas
            </p>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-[#b5bdb7]" />
        </button>
      </section>

      <Fab
        label="Autorizar"
        onClick={() => {
          setError(null);
          setAddOpen(true);
        }}
      />

      {/* Add User Bottom Sheet */}
      <BottomSheet
        open={addOpen}
        onClose={() => {
          setAddOpen(false);
          setError(null);
        }}
        title="Autorizar correo"
        subtitle="La persona podrá entrar usando su cuenta de Google"
        footer={
          <button
            type="submit"
            form="add-user-form"
            className="flex min-h-[52px] w-full items-center justify-center rounded-[16px] bg-[#173c2d] px-4 text-[15px] font-semibold text-white active:bg-[#102c21]"
          >
            Autorizar persona
          </button>
        }
      >
        <form id="add-user-form" onSubmit={handleAddSubmit} className="space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="field-label">Correo de Google</label>
            <input
              type="email"
              inputMode="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="persona@gmail.com"
              className="field-base text-sm"
              required
            />
          </div>

          <div>
            <label className="field-label">Nombre</label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Ej. Carlos Mayordomo"
              className="field-base text-sm"
            />
          </div>

          <div>
            <label className="field-label">Rol</label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="field-base text-sm"
            >
              <option value="encargado">Encargado (Mayordomo)</option>
              <option value="operativo">Operativo (Auxiliar)</option>
              <option value="admin">Dueño (Admin)</option>
            </select>
          </div>
        </form>
      </BottomSheet>

      {/* Edit User Bottom Sheet */}
      <BottomSheet
        open={editingItem !== null}
        onClose={() => {
          setEditingItem(null);
          setError(null);
        }}
        title={editingItem?.full_name || editingItem?.email || 'Editar acceso'}
        subtitle={editingItem?.email}
        footer={
          editingItem && (
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() =>
                  setPendingConfirm({
                    kind: 'update_whitelist',
                    item: editingItem,
                    fullName: editName.trim(),
                    role: editRole,
                    active: editActive,
                  })
                }
                className="flex min-h-[50px] flex-1 items-center justify-center rounded-[14px] bg-[#173c2d] px-4 text-sm font-semibold text-white active:bg-[#102c21]"
              >
                Guardar
              </button>
              {!isEditingSelf && (
                <button
                  type="button"
                  onClick={() =>
                    setPendingConfirm({
                      kind: 'delete_whitelist',
                      item: editingItem,
                    })
                  }
                  aria-label="Quitar acceso"
                  className="flex min-h-[50px] w-[54px] items-center justify-center rounded-[14px] bg-rose-50 text-[#be123c] active:bg-rose-100"
                >
                  <Trash2 className="h-4.5 w-4.5" />
                </button>
              )}
            </div>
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

          <div>
            <label className="field-label">Nombre</label>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="field-base text-sm"
            />
          </div>

          <div>
            <label className="field-label">Rol</label>
            <select
              value={editRole}
              onChange={(e) => setEditRole(e.target.value as UserRole)}
              disabled={isEditingSelf}
              className="field-base text-sm"
            >
              <option value="admin">Dueño (Admin)</option>
              <option value="encargado">Encargado (Mayordomo)</option>
              <option value="operativo">Operativo (Auxiliar)</option>
            </select>
          </div>

          <label className="flex min-h-[50px] cursor-pointer items-center justify-between rounded-2xl bg-[#f4f5f3] px-4 text-sm">
            <span className="font-medium text-[#111814]">Acceso activo</span>
            <input
              type="checkbox"
              checked={editActive}
              disabled={isEditingSelf}
              onChange={(e) => setEditActive(e.target.checked)}
              className="h-5 w-5 accent-[#173c2d]"
            />
          </label>
        </div>
      </BottomSheet>

      {/* Reset Operational Data Bottom Sheet */}
      <BottomSheet
        open={resetSheetOpen}
        onClose={() => setResetSheetOpen(false)}
        title="Limpiar datos de prueba"
        footer={
          <button
            type="button"
            disabled={
              resetConfirmWord.trim().toUpperCase() !== 'BORRAR' || saving
            }
            onClick={() =>
              setPendingConfirm({
                kind: 'reset_operational_data',
                clearWorkersAndLots,
                clearInvestments,
              })
            }
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[16px] bg-[#be123c] px-4 text-[15px] font-semibold text-white active:bg-[#9f1239] disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" />
            Borrar datos operativos
          </button>
        }
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-2xl bg-rose-50 p-3.5 text-xs leading-relaxed text-rose-900">
            <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[#be123c]" />
            <p>
              Esta acción borra permanentemente recolecciones, tandas, pagos,
              gastos y ventas.{' '}
              <strong>
                Conserva tus inversiones (salvo que marques la opción),
                usuarios, roles, tipos de café y categorías.
              </strong>
            </p>
          </div>

          <label className="flex min-h-[50px] cursor-pointer items-center justify-between gap-2 rounded-2xl bg-[#f4f5f3] px-4 text-sm">
            <span className="font-medium text-[#111814]">
              Borrar también ayudantes y lotes
            </span>
            <input
              type="checkbox"
              checked={clearWorkersAndLots}
              onChange={(e) => setClearWorkersAndLots(e.target.checked)}
              className="h-5 w-5 accent-[#be123c]"
            />
          </label>

          <label className="flex min-h-[50px] cursor-pointer items-center justify-between gap-2 rounded-2xl bg-[#f4f5f3] px-4 text-sm">
            <span className="font-medium text-[#111814]">
              Borrar también inversiones
            </span>
            <input
              type="checkbox"
              checked={clearInvestments}
              onChange={(e) => setClearInvestments(e.target.checked)}
              className="h-5 w-5 accent-[#be123c]"
            />
          </label>

          <div>
            <label className="field-label">
              Escribe <strong>BORRAR</strong> para continuar
            </label>
            <input
              type="text"
              value={resetConfirmWord}
              onChange={(e) => setResetConfirmWord(e.target.value)}
              placeholder="BORRAR"
              className="field-base text-sm uppercase"
            />
          </div>
        </div>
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
