import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Navigate } from 'react-router';
import { useAuth } from '../app/auth';
import { Avatar } from '../components/Avatar';
import { Field, inputClass } from '../components/Field';
import { PencilIcon, PlusIcon } from '../components/icons';
import { ConfirmModal, Modal } from '../components/Modal';
import { Badge, ErrorText, ghostButton, LoadingState, Page, PageHeader, panel, primaryButton, secondaryButton } from '../components/ui';
import { api } from '../lib/api';
import { ADMIN_URL } from '../lib/sso';

interface AdminUser {
  id: number;
  username: string;
  display_name: string;
  is_admin: boolean;
  avatar_url: string | null;
  disabled: boolean;
  created_at: number;
  last_activity: number | null;
}

type Patch = Partial<Pick<AdminUser, 'display_name' | 'disabled'>>;

export function AdminPage() {
  const { user: me, refresh } = useAuth();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [removing, setRemoving] = useState<AdminUser | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => api<AdminUser[]>('/admin/users').then(setUsers, (e: Error) => setError(e.message)), []);
  useEffect(() => void load(), [load]);

  if (!me?.is_admin) return <Navigate to="/" replace />;

  const act = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const patch = (u: AdminUser, body: Patch) => act(() => api(`/admin/users/${u.id}`, { method: 'PATCH', json: body }));

  return (
    <Page width="lg">
      <PageHeader
        title="Comptes"
        subtitle="Chaque compte a ses morceaux, que personne d’autre ne voit. Créer un compte, son mot de passe, ses droits d’admin : sur auth.estv.fr."
        actions={<a href={ADMIN_URL} className={primaryButton}><PlusIcon className="h-4 w-4" />Gérer les comptes estv</a>}
      />

      {!users ? <LoadingState /> : (
        <div className={`${panel} md:overflow-x-auto`}>
          {/* On a phone, one block per account instead of a row. */}
          <table className="block w-full text-sm md:table">
            <thead className="hidden md:table-header-group">
              <tr className="border-b border-neutral-100 bg-neutral-50/60 text-left text-neutral-500">
                <th className="px-4 py-2.5 font-medium">Compte</th>
                <th className="px-3 py-2.5 font-medium">Dernière activité</th>
                <th className="px-3 py-2.5 font-medium">État</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="block divide-y md:table-row-group divide-neutral-100">
              {users.map((u) => (
                <tr key={u.id} className={`flex flex-wrap items-center gap-x-3 gap-y-2 p-4 md:table-row ${u.disabled ? 'text-neutral-400' : ''}`}>
                  <td className="w-full md:w-auto md:px-4 md:py-3">
                    <div className="flex items-center gap-3">
                      <Avatar url={u.avatar_url} name={u.display_name} size="sm" />
                      <div>
                        <div className="flex items-center gap-2 font-medium text-neutral-900">
                          {u.display_name}{u.is_admin && <Badge>Admin</Badge>}
                        </div>
                        <div className="text-xs text-neutral-500">{u.username}</div>
                      </div>
                    </div>
                  </td>
                  <td className="text-neutral-500 md:px-3 md:py-3">{u.last_activity ? relativeDay(u.last_activity) : <span className="text-neutral-300">jamais</span>}</td>
                  <td className="md:px-3 md:py-3">{u.disabled ? <Badge>Désactivé</Badge> : <Badge tone="emerald">Actif</Badge>}</td>
                  <td className="w-full md:w-auto md:px-4 md:py-3">
                    <div className="-mx-3 flex flex-wrap gap-1 whitespace-nowrap md:mx-0 md:flex-nowrap md:justify-end">
                      <button type="button" onClick={() => setEditing(u)} className={ghostButton}>
                        <PencilIcon className="h-3.5 w-3.5" />Modifier
                      </button>
                      {u.id !== me.id && (
                        <>
                          <button type="button" onClick={() => void patch(u, { disabled: !u.disabled })} className={ghostButton}>
                            {u.disabled ? 'Réactiver' : 'Désactiver'}
                          </button>
                          <button type="button" onClick={() => setRemoving(u)} className={`${ghostButton} text-red-600 hover:text-red-700`}>Supprimer</button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-2"><ErrorText>{error}</ErrorText></div>

      {editing && (
        <EditUserModal
          user={editing}
          onClose={() => setEditing(null)}
          onSave={async (body) => {
            await api(`/admin/users/${editing.id}`, { method: 'PATCH', json: body });
            // Renaming oneself also changes the header.
            if (editing.id === me.id) await refresh();
            setEditing(null);
            await load();
          }}
        />
      )}
      {removing && (
        <ConfirmModal
          title={`Supprimer ${removing.display_name} ?`}
          message="Le compte, ses morceaux et sa pratique seront supprimés définitivement."
          confirmLabel="Supprimer"
          danger
          onConfirm={() => act(() => api(`/admin/users/${removing.id}`, { method: 'DELETE' }))}
          onClose={() => setRemoving(null)}
        />
      )}
    </Page>
  );
}

// Display name of any account, the admin's own included. The login name is
// the estv account's (auth.estv.fr).
function EditUserModal({ user, onClose, onSave }: { user: AdminUser; onClose: () => void; onSave: (body: Patch) => Promise<void> }) {
  const [displayName, setDisplayName] = useState(user.display_name);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await onSave({ display_name: displayName.trim() });
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <Modal title={`Modifier ${user.display_name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nom affiché" hint={`Affiché dans le menu. Identifiant estv : ${user.username}`}>
          <input value={displayName} maxLength={40} onChange={(e) => setDisplayName(e.target.value)} className={inputClass} autoFocus />
        </Field>
        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryButton}>Annuler</button>
          <button type="submit" disabled={saving || !displayName.trim()} className={primaryButton}>
            {saving ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function relativeDay(ms: number): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(new Date(ms))) / 86_400_000);
  if (diff <= 0) return 'aujourd’hui';
  if (diff === 1) return 'hier';
  if (diff < 7) return `il y a ${diff} jours`;
  return new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}
