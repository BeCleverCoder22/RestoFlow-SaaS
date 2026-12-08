import React, { useEffect, useState } from 'react';
import { CalendarClock, Check, Plus, Sparkles, Trash2, Users, Utensils } from 'lucide-react';
import { api, ApiError } from '../api';
import type { Reservation, TableItem } from '../types';
import { formatDateTime, formatMoney } from '../utils/format';

interface TablesReservationsViewProps {
  currency: string;
  canManageTables: boolean;
  canViewReservations: boolean;
  onOpenTableInPos: (tableId: string) => void;
  onRequireUpgrade: (message: string) => void;
}

export const TablesReservationsView: React.FC<TablesReservationsViewProps> = ({
  currency,
  canManageTables,
  canViewReservations,
  onOpenTableInPos,
  onRequireUpgrade,
}) => {
  const [subTab, setSubTab] = useState<'tables' | 'reservations'>('tables');
  const [tables, setTables] = useState<TableItem[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [zoneFilter, setZoneFilter] = useState<string>('all');
  const [error, setError] = useState<string | null>(null);
  const [upgradePrompt, setUpgradePrompt] = useState<string | null>(null);

  // Form nouvelle table
  const [showNewTable, setShowNewTable] = useState(false);
  const [newTableName, setNewTableName] = useState('');
  const [newTableZone, setNewTableZone] = useState('Salle principale');
  const [newTableCap, setNewTableCap] = useState(4);

  // Form nouvelle réservation
  const [showNewRes, setShowNewRes] = useState(false);
  const [resName, setResName] = useState('');
  const [resPhone, setResPhone] = useState('');
  const [resSize, setResSize] = useState(2);
  const [resTableId, setResTableId] = useState('');
  const [resDate, setResDate] = useState(() => {
    const d = new Date();
    d.setHours(20, 0, 0, 0);
    return d.toISOString().slice(0, 16);
  });
  const [resNotes, setResNotes] = useState('');

  const loadAll = async () => {
    setError(null);
    const tabRes = await api<{ tables: TableItem[] }>('/tables');
    setTables(tabRes.tables);

    if (canViewReservations) {
      try {
        const resData = await api<{ reservations: Reservation[] }>('/reservations');
        setReservations(resData.reservations);
        setUpgradePrompt(null);
      } catch (err) {
        if (err instanceof ApiError && err.status === 402) {
          setUpgradePrompt(err.message);
        }
      }
    }
  };

  useEffect(() => {
    loadAll().catch(() => {});
  }, [canViewReservations]);

  const zones = ['all', ...Array.from(new Set(tables.map((t) => t.zone)))];
  const visibleTables = zoneFilter === 'all' ? tables : tables.filter((t) => t.zone === zoneFilter);

  const handleCreateTable = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/tables', {
        method: 'POST',
        body: JSON.stringify({ name: newTableName, zone: newTableZone, capacity: newTableCap }),
      });
      setNewTableName('');
      setShowNewTable(false);
      await loadAll();
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) onRequireUpgrade(err.message);
      else setError((err as Error).message);
    }
  };

  const changeTableStatus = async (id: string, status: string) => {
    await api(`/tables/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
    await loadAll();
  };

  const deleteTable = async (id: string) => {
    await api(`/tables/${id}`, { method: 'DELETE' });
    await loadAll();
  };

  const handleCreateRes = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/reservations', {
        method: 'POST',
        body: JSON.stringify({
          table_id: resTableId || null,
          customer_name: resName,
          customer_phone: resPhone,
          party_size: resSize,
          reserved_at: resDate,
          notes: resNotes,
        }),
      });
      setResName('');
      setResPhone('');
      setResNotes('');
      setShowNewRes(false);
      await loadAll();
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) onRequireUpgrade(err.message);
      else setError((err as Error).message);
    }
  };

  const updateResStatus = async (id: string, status: string) => {
    await api(`/reservations/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
    await loadAll();
  };

  const statusMeta: Record<string, { label: string; card: string; badge: string }> = {
    free: {
      label: 'Libre',
      card: 'bg-white border-emerald-200 hover:border-emerald-400',
      badge: 'bg-emerald-100 text-emerald-800',
    },
    occupied: {
      label: 'Occupée',
      card: 'bg-orange-50/60 border-orange-300 hover:border-orange-500',
      badge: 'bg-orange-600 text-white',
    },
    reserved: {
      label: 'Réservée',
      card: 'bg-purple-50/50 border-purple-200 hover:border-purple-400',
      badge: 'bg-purple-100 text-purple-800',
    },
    cleaning: {
      label: 'À nettoyer',
      card: 'bg-amber-50/60 border-amber-300 hover:border-amber-500',
      badge: 'bg-amber-200 text-amber-900',
    },
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900">Plan de Salle & Réservations</h2>
          <p className="text-sm text-slate-500">Suivi des tables en temps réel et gestion des arrivées clients</p>
        </div>

        <div className="inline-flex bg-slate-200/80 p-1 rounded-xl self-start">
          <button
            type="button"
            onClick={() => setSubTab('tables')}
            className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${
              subTab === 'tables' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Utensils className="w-4 h-4" />
            Plan de salle ({tables.length})
          </button>
          {canViewReservations && (
            <button
              type="button"
              onClick={() => setSubTab('reservations')}
              className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${
                subTab === 'reservations' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <CalendarClock className="w-4 h-4" />
              Réservations ({reservations.filter((r) => r.status === 'confirmed').length})
            </button>
          )}
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>}

      {/* ONGLET PLAN DE SALLE */}
      {subTab === 'tables' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {zones.map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoneFilter(z)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                    zoneFilter === z
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {z === 'all' ? 'Toutes les zones' : z}
                </button>
              ))}
            </div>
            {canManageTables && (
              <button
                type="button"
                onClick={() => setShowNewTable((v) => !v)}
                className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-bold flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Ajouter une table
              </button>
            )}
          </div>

          {showNewTable && (
            <form
              onSubmit={handleCreateTable}
              className="bg-white p-4 rounded-2xl border border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
            >
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Nom / Numéro</label>
                <input
                  type="text"
                  required
                  value={newTableName}
                  onChange={(e) => setNewTableName(e.target.value)}
                  placeholder="Ex: Table 11"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Zone</label>
                <input
                  type="text"
                  value={newTableZone}
                  onChange={(e) => setNewTableZone(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Couverts</label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={newTableCap}
                  onChange={(e) => setNewTableCap(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <button
                type="submit"
                className="py-2.5 px-4 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800"
              >
                Enregistrer
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
            {visibleTables.map((t) => {
              const meta = statusMeta[t.status] || statusMeta.free;
              return (
                <div
                  key={t.id}
                  className={`p-4 rounded-2xl border-2 transition flex flex-col justify-between gap-3 ${meta.card}`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-bold uppercase text-slate-500">{t.zone}</span>
                        <h3 className="text-lg font-extrabold text-slate-900">{t.name}</h3>
                      </div>
                      <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${meta.badge}`}>
                        {meta.label}
                      </span>
                    </div>

                    <div className="mt-2 flex items-center gap-3 text-xs text-slate-600">
                      <span className="flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" /> {t.capacity} places
                      </span>
                      {t.order_number && (
                        <span className="font-bold text-orange-700">
                          {t.order_number} • {formatMoney(t.order_total || 0, currency)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-200/70">
                    <button
                      type="button"
                      onClick={() => onOpenTableInPos(t.id)}
                      className="flex-1 py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                    >
                      {t.status === 'occupied' ? '+ Ajouter / Voir' : 'Ouvrir commande'}
                    </button>
                    {t.status === 'cleaning' && (
                      <button
                        type="button"
                        onClick={() => changeTableStatus(t.id, 'free')}
                        className="py-2 px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1"
                        title="Marquer propre & libre"
                      >
                        <Sparkles className="w-3.5 h-3.5" /> Prête
                      </button>
                    )}
                    {t.status === 'free' && (
                      <button
                        type="button"
                        onClick={() => deleteTable(t.id)}
                        className="p-2 rounded-xl bg-white border border-slate-200 text-slate-400 hover:text-rose-600"
                        title="Supprimer la table"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ONGLET RÉSERVATIONS */}
      {subTab === 'reservations' && (
        <div className="space-y-4">
          {upgradePrompt ? (
            <div className="p-6 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row items-center justify-between gap-4">
              <p className="text-sm font-semibold text-amber-900">{upgradePrompt}</p>
              <button
                type="button"
                onClick={() => onRequireUpgrade(upgradePrompt)}
                className="px-4 py-2 rounded-xl bg-amber-600 text-white text-sm font-bold shrink-0"
              >
                Voir les forfaits
              </button>
            </div>
          ) : (
            <>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowNewRes((v) => !v)}
                  className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-bold flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  Nouvelle réservation
                </button>
              </div>

              {showNewRes && (
                <form
                  onSubmit={handleCreateRes}
                  className="bg-white p-5 rounded-2xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
                >
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Nom du client *</label>
                    <input
                      type="text"
                      required
                      value={resName}
                      onChange={(e) => setResName(e.target.value)}
                      placeholder="Ex: Famille Martin"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Téléphone</label>
                    <input
                      type="text"
                      value={resPhone}
                      onChange={(e) => setResPhone(e.target.value)}
                      placeholder="06 12 34 56 78"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Date & heure *</label>
                    <input
                      type="datetime-local"
                      required
                      value={resDate}
                      onChange={(e) => setResDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Couverts</label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={resSize}
                      onChange={(e) => setResSize(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Table attribuée</label>
                    <select
                      value={resTableId}
                      onChange={(e) => setResTableId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                    >
                      <option value="">À attribuer à l’arrivée</option>
                      {tables.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.capacity} pers. — {t.zone})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Notes</label>
                    <input
                      type="text"
                      value={resNotes}
                      onChange={(e) => setResNotes(e.target.value)}
                      placeholder="Allergies, terrasse, anniversaire..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3 flex justify-end">
                    <button
                      type="submit"
                      className="px-6 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800"
                    >
                      Confirmer la réservation
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="py-3 px-4">Date & Heure</th>
                        <th className="py-3 px-4">Client</th>
                        <th className="py-3 px-4">Couverts</th>
                        <th className="py-3 px-4">Table</th>
                        <th className="py-3 px-4">Statut</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reservations.map((r) => (
                        <tr key={r.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                            {formatDateTime(r.reserved_at)}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-bold text-slate-900">{r.customer_name}</div>
                            <div className="text-xs text-slate-500">
                              {r.customer_phone} {r.notes ? `• ${r.notes}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-semibold">{r.party_size} pers.</td>
                          <td className="py-3 px-4">{r.table_name || 'Non assignée'}</td>
                          <td className="py-3 px-4">
                            <span
                              className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                                r.status === 'confirmed'
                                  ? 'bg-blue-100 text-blue-800'
                                  : r.status === 'seated'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : r.status === 'cancelled'
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {r.status === 'confirmed'
                                ? 'Confirmée'
                                : r.status === 'seated'
                                ? 'Installée'
                                : r.status === 'cancelled'
                                ? 'Annulée'
                                : 'Terminée'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                            {r.status === 'confirmed' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => updateResStatus(r.id, 'seated')}
                                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1"
                                >
                                  <Check className="w-3.5 h-3.5" /> Installer
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateResStatus(r.id, 'cancelled')}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold hover:bg-rose-100"
                                >
                                  Annuler
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
