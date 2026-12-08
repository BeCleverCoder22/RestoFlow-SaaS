import React, { useEffect, useState } from 'react';
import { KeyRound, Plus, Shield, UserCheck, UserX } from 'lucide-react';
import { api, ApiError } from '../api';
import type { Employee, Role } from '../types';
import { formatMoney, ROLE_BADGE_CLASSES, ROLE_LABELS } from '../utils/format';

interface EmployeesViewProps {
  currency: string;
  onRequireUpgrade: (msg: string) => void;
}

export const EmployeesView: React.FC<EmployeesViewProps> = ({ currency, onRequireUpgrade }) => {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [activeCount, setActiveCount] = useState(0);
  const [maxUsers, setMaxUsers] = useState(5);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('WAITER');
  const [pin, setPin] = useState('');
  const [phone, setPhone] = useState('');
  const [rate, setRate] = useState(14.5);

  // Modale réinitialisation PIN
  const [resetPinTarget, setResetPinTarget] = useState<Employee | null>(null);
  const [newPinValue, setNewPinValue] = useState('');

  const load = async () => {
    const res = await api<{ employees: Employee[]; activeCount: number; maxUsers: number }>('/employees');
    setEmployees(res.employees);
    setActiveCount(res.activeCount);
    setMaxUsers(res.maxUsers);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await api('/employees', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          role,
          pin_code: pin || undefined,
          phone,
          hourly_rate: rate,
        }),
      });
      setName('');
      setEmail('');
      setPhone('');
      setPin('');
      setShowForm(false);
      setMessage('Employé créé avec succès (PIN chiffré en base).');
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) {
        onRequireUpgrade(err.message);
      } else {
        setError((err as Error).message);
      }
    }
  };

  const toggleActive = async (emp: Employee) => {
    setError(null);
    try {
      await api(`/employees/${emp.id}`, {
        method: 'PUT',
        body: JSON.stringify({ active: emp.active === 0 }),
      });
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) {
        onRequireUpgrade(err.message);
      } else {
        setError((err as Error).message);
      }
    }
  };

  const changeRole = async (emp: Employee, nextRole: Role) => {
    setError(null);
    try {
      await api(`/employees/${emp.id}`, {
        method: 'PUT',
        body: JSON.stringify({ role: nextRole }),
      });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const submitPinReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPinTarget) return;
    setError(null);
    try {
      await api(`/employees/${resetPinTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify({ pin_code: newPinValue }),
      });
      setMessage(`Code PIN réinitialisé pour ${resetPinTarget.name}.`);
      setResetPinTarget(null);
      setNewPinValue('');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900">Équipe & Profils d’accès</h2>
          <p className="text-sm text-slate-500">
            Utilisateurs actifs :{' '}
            <strong className="text-slate-900">
              {activeCount} / {maxUsers >= 999 ? 'Illimité' : maxUsers}
            </strong>{' '}
            selon votre forfait mensuel
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-bold flex items-center gap-2 self-start"
        >
          <Plus className="w-4 h-4" /> Ajouter un employé
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-semibold">
          {error}
        </div>
      )}
      {message && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm font-semibold">
          {message}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="bg-white p-5 rounded-2xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Nom complet *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Julie Leroy"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Email *</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="julie@monresto.fr"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Profil / Rôle</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value="ADMIN">Administrateur</option>
              <option value="CASHIER">Caissier</option>
              <option value="WAITER">Serveur</option>
              <option value="KITCHEN">Responsable de cuisine</option>
              <option value="DELIVERY_DRIVER">Livreur</option>
              <option value="OWNER">Propriétaire</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Code PIN (4 chiffres)</label>
            <input
              type="password"
              maxLength={4}
              pattern="\d{4}"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="Aléatoire si vide"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Téléphone</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label className="block text-xs font-bold text-slate-600 mb-1">Taux horaire ({currency})</label>
              <input
                type="number"
                step="any"
                value={rate}
                onChange={(e) => setRate(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <button type="submit" className="py-2.5 px-5 rounded-xl bg-slate-900 text-white text-sm font-bold">
              Créer
            </button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="py-3 px-4">Employé</th>
                <th className="py-3 px-4">Rôle</th>
                <th className="py-3 px-4">Sécurité PIN</th>
                <th className="py-3 px-4 text-right">Taux horaire</th>
                <th className="py-3 px-4 text-center">Statut</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employees.map((e) => (
                <tr key={e.id} className={e.active ? '' : 'opacity-55 bg-slate-50'}>
                  <td className="py-3 px-4">
                    <div className="font-bold text-slate-900">{e.name}</div>
                    <div className="text-xs text-slate-500">
                      {e.email} {e.phone ? `• ${e.phone}` : ''}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={e.role}
                      onChange={(ev) => changeRole(e, ev.target.value as Role)}
                      className={`text-xs font-bold px-2.5 py-1 rounded-full border cursor-pointer ${
                        ROLE_BADGE_CLASSES[e.role]
                      }`}
                    >
                      {(['OWNER', 'ADMIN', 'CASHIER', 'WAITER', 'KITCHEN', 'DELIVERY_DRIVER'] as Role[]).map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => {
                        setResetPinTarget(e);
                        setNewPinValue('');
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-orange-50 text-slate-700 hover:text-orange-700"
                    >
                      <KeyRound className="w-3 h-3" /> Réinitialiser PIN
                    </button>
                  </td>
                  <td className="py-3 px-4 text-right font-semibold">{formatMoney(e.hourly_rate, currency)}/h</td>
                  <td className="py-3 px-4 text-center">
                    <span
                      className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                        e.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {e.active ? 'Actif' : 'Désactivé'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    {e.role !== 'OWNER' && (
                      <button
                        type="button"
                        onClick={() => toggleActive(e)}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1"
                      >
                        {e.active ? (
                          <>
                            <UserX className="w-3.5 h-3.5" /> Désactiver
                          </>
                        ) : (
                          <>
                            <UserCheck className="w-3.5 h-3.5" /> Réactiver
                          </>
                        )}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {resetPinTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={submitPinReset} className="bg-white rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-extrabold text-slate-900">Nouveau PIN pour {resetPinTarget.name}</h3>
            <input
              type="password"
              required
              maxLength={4}
              pattern="\d{4}"
              autoFocus
              value={newPinValue}
              onChange={(e) => setNewPinValue(e.target.value)}
              placeholder="4 chiffres"
              className="w-full text-center text-2xl tracking-[0.5em] font-mono py-3 rounded-xl border-2 border-slate-300"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setResetPinTarget(null)}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm"
              >
                Annuler
              </button>
              <button type="submit" className="flex-1 py-2.5 rounded-xl bg-orange-600 text-white font-bold text-sm">
                Enregistrer
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="bg-white p-5 rounded-2xl border border-slate-200">
        <h3 className="font-bold text-slate-900 text-sm mb-3 flex items-center gap-2">
          <Shield className="w-4 h-4 text-orange-600" /> Résumé des droits par profil (RBAC)
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-purple-50 border border-purple-100">
            <div className="font-bold text-purple-900">Propriétaire</div>
            <p className="text-purple-700 mt-1">Accès total, devise, audit, finances et abonnement SaaS.</p>
          </div>
          <div className="p-3 rounded-xl bg-blue-50 border border-blue-100">
            <div className="font-bold text-blue-900">Administrateur</div>
            <p className="text-blue-700 mt-1">Gestion opérationnelle complète, livraisons, stocks et stats.</p>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-100">
            <div className="font-bold text-emerald-900">Caissier</div>
            <p className="text-emerald-700 mt-1">POS, encaissements, remboursements, clôture Z et stats du jour.</p>
          </div>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-100">
            <div className="font-bold text-amber-900">Serveur</div>
            <p className="text-amber-700 mt-1">Plan de salle, réservations, prise de commande et suivi cuisine.</p>
          </div>
          <div className="p-3 rounded-xl bg-orange-50 border border-orange-100">
            <div className="font-bold text-orange-900">Resp. Cuisine</div>
            <p className="text-orange-700 mt-1">Écran cuisine (KDS), statuts plats, stocks et ruptures 86.</p>
          </div>
          <div className="p-3 rounded-xl bg-cyan-50 border border-cyan-100">
            <div className="font-bold text-cyan-900">Livreur</div>
            <p className="text-cyan-700 mt-1">Portail mobile missions, statut, GPS actif et incidents uniquement.</p>
          </div>
        </div>
      </div>
    </div>
  );
};
