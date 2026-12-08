import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bike,
  CheckCircle2,
  ExternalLink,
  Lock,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Truck,
  UserPlus,
} from 'lucide-react';
import { api, ApiError } from '../api';
import { createRealtimeSocket } from '../realtimeClient';
import type { DeliveryDriver, DeliveryRecord, DeliveryZone, Tenant } from '../types';
import { DELIVERY_STATUS_META, formatDateTime, formatMoney } from '../utils/format';
import { LiveMap, type MapMarkerPoint } from './LiveMap';

interface DeliveriesResponse {
  deliveries: DeliveryRecord[];
  drivers: DeliveryDriver[];
  incidentReasons: string[];
  stats: {
    total: number;
    active: number;
    completed: number;
    failed: number;
    successRate: number;
    avgDurationMin: number | null;
    deliveryRevenue: number;
  };
}

interface DeliveriesDashboardViewProps {
  tenant: Tenant;
  onOpenTracking: (trackingToken: string) => void;
  onRequireUpgrade: (msg: string) => void;
}

export const DeliveriesDashboardView: React.FC<DeliveriesDashboardViewProps> = ({
  tenant,
  onOpenTracking,
  onRequireUpgrade,
}) => {
  const [subTab, setSubTab] = useState<'dispatch' | 'drivers' | 'zones'>('dispatch');
  const [data, setData] = useState<DeliveriesResponse | null>(null);
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [driverFilter, setDriverFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [lockedMsg, setLockedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Form nouveau livreur
  const [showDriverForm, setShowDriverForm] = useState(false);
  const [dName, setDName] = useState('');
  const [dPhone, setDPhone] = useState('');
  const [dEmail, setDEmail] = useState('');
  const [dVehicle, setDVehicle] = useState<'moto' | 'velo' | 'voiture' | 'scooter' | 'pied'>('moto');
  const [dPlate, setDPlate] = useState('');

  // Form nouvelle zone
  const [zName, setZName] = useState('');
  const [zBase, setZBase] = useState(2.5);
  const [zPerKm, setZPerKm] = useState(0.8);
  const [zMaxKm, setZMaxKm] = useState(10);

  const loadAll = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (driverFilter !== 'all') qs.set('driverId', driverFilter);
      if (search.trim()) qs.set('q', search.trim());

      const [res, zRes] = await Promise.all([
        api<DeliveriesResponse>(`/deliveries?${qs.toString()}`),
        api<{ zones: DeliveryZone[] }>('/deliveries/zones'),
      ]);
      setData(res);
      setZones(zRes.zones);
      setLockedMsg(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) {
        setLockedMsg(err.message);
      }
    }
  }, [statusFilter, driverFilter, search]);

  useEffect(() => {
    loadAll();
    const socket = createRealtimeSocket();
    socket.on('delivery:updated', loadAll);
    socket.on('delivery:location', loadAll);
    return () => {
      socket.disconnect();
    };
  }, [loadAll]);

  const assignDriver = async (deliveryId: string, driverId: string | null) => {
    setError(null);
    try {
      await api(`/deliveries/${deliveryId}/assign`, {
        method: 'POST',
        body: JSON.stringify({ driverId }),
      });
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const createDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api('/deliveries/drivers', {
        method: 'POST',
        body: JSON.stringify({
          name: dName,
          phone: dPhone,
          email: dEmail,
          vehicle_type: dVehicle,
          plate_number: dPlate,
        }),
      });
      setDName('');
      setDPhone('');
      setDEmail('');
      setDPlate('');
      setShowDriverForm(false);
      await loadAll();
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) onRequireUpgrade(err.message);
      else setError((err as Error).message);
    }
  };

  const toggleDriverActive = async (drv: DeliveryDriver) => {
    await api(`/deliveries/drivers/${drv.id}`, {
      method: 'PUT',
      body: JSON.stringify({ active: drv.active === 0 }),
    });
    await loadAll();
  };

  const createZone = async (e: React.FormEvent) => {
    e.preventDefault();
    await api('/deliveries/zones', {
      method: 'POST',
      body: JSON.stringify({ name: zName, base_fee: zBase, per_km_fee: zPerKm, max_distance_km: zMaxKm }),
    });
    setZName('');
    await loadAll();
  };

  const mapMarkers = useMemo<MapMarkerPoint[]>(() => {
    const pts: MapMarkerPoint[] = [];
    if (tenant.latitude != null && tenant.longitude != null) {
      pts.push({
        id: 'rest',
        lat: tenant.latitude,
        lng: tenant.longitude,
        label: tenant.name,
        sublabel: 'Point de retrait restaurant',
        kind: 'restaurant',
      });
    }
    for (const drv of data?.drivers ?? []) {
      if (drv.active && drv.current_lat != null && drv.current_lng != null) {
        pts.push({
          id: drv.id,
          lat: drv.current_lat,
          lng: drv.current_lng,
          label: drv.name,
          sublabel: `${drv.vehicle_type} • ${drv.available ? 'Disponible' : 'En mission'}`,
          kind: 'driver',
        });
      }
    }
    for (const del of data?.deliveries ?? []) {
      if (
        !['delivered', 'cancelled', 'failed'].includes(del.status) &&
        del.dropoff_lat != null &&
        del.dropoff_lng != null
      ) {
        pts.push({
          id: del.id,
          lat: del.dropoff_lat,
          lng: del.dropoff_lng,
          label: `${del.order_number} • ${del.customer_name || 'Client'}`,
          sublabel: del.dropoff_address,
          kind: 'customer',
        });
      }
    }
    return pts;
  }, [tenant, data]);

  if (lockedMsg) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-8 text-center max-w-xl mx-auto my-8 space-y-4">
        <Lock className="w-10 h-10 text-amber-600 mx-auto" />
        <h3 className="text-xl font-extrabold text-amber-950">Module Livraisons & GPS (Forfait Pro+)</h3>
        <p className="text-sm text-amber-800">{lockedMsg}</p>
        <button
          type="button"
          onClick={() => onRequireUpgrade(lockedMsg)}
          className="px-6 py-3 rounded-xl bg-amber-600 text-white font-bold text-sm"
        >
          Passer au forfait Pro
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900">Livraisons & Suivi GPS Temps Réel</h2>
          <p className="text-sm text-slate-500">
            Attribution des livreurs, carte interactive temps réel et liens de suivi client
          </p>
        </div>

        <div className="inline-flex bg-slate-200/80 p-1 rounded-xl self-start">
          {[
            { id: 'dispatch', label: 'Dispatch & Carte' },
            { id: 'drivers', label: `Livreurs (${data?.drivers.length ?? 0})` },
            { id: 'zones', label: `Zones & Tarifs (${zones.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as typeof subTab)}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold ${
                subTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-semibold">
          {error}
        </div>
      )}

      {/* KPIs Livraison */}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="bg-white p-4 rounded-2xl border border-slate-200">
            <div className="text-xs font-semibold text-slate-500">En cours / Attente</div>
            <div className="text-2xl font-extrabold text-orange-600 mt-1">{data.stats.active}</div>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200">
            <div className="text-xs font-semibold text-slate-500">Livreurs dispos</div>
            <div className="text-2xl font-extrabold text-emerald-700 mt-1">
              {data.drivers.filter((d) => d.active === 1 && d.available === 1).length}
            </div>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200">
            <div className="text-xs font-semibold text-slate-500">Taux de réussite</div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1">{data.stats.successRate}%</div>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200">
            <div className="text-xs font-semibold text-slate-500">Durée moyenne</div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1">
              {data.stats.avgDurationMin != null ? `${data.stats.avgDurationMin} min` : '—'}
            </div>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200 col-span-2 lg:col-span-1">
            <div className="text-xs font-semibold text-slate-500">Frais livraison générés</div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1">
              {formatMoney(data.stats.deliveryRevenue, tenant.currency)}
            </div>
          </div>
        </div>
      )}

      {subTab === 'dispatch' && data && (
        <div className="space-y-4">
          {/* Carte interactive Restaurant + Livreurs + Clients */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-slate-600">
              <span className="flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-orange-600" />
                Carte en direct (🍽️ Restaurant • 🛵 Livreurs actifs • 📍 Destinations)
              </span>
            </div>
            <LiveMap
              center={
                tenant.latitude != null && tenant.longitude != null
                  ? [tenant.latitude, tenant.longitude]
                  : [48.8789, 2.3396]
              }
              markers={mapMarkers}
              heightClass="h-64 sm:h-80"
            />
          </div>

          {/* Filtres */}
          <div className="flex flex-wrap gap-2 items-center bg-white p-3 rounded-2xl border border-slate-200">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher n° commande, client, adresse..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-100 text-xs outline-none"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
            >
              <option value="all">Tous statuts</option>
              <option value="pending">À attribuer</option>
              <option value="assigned">Attribuées</option>
              <option value="accepted">Acceptées</option>
              <option value="in_transit">En route</option>
              <option value="delivered">Livrées</option>
              <option value="failed">Incidents</option>
            </select>
            <select
              value={driverFilter}
              onChange={(e) => setDriverFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
            >
              <option value="all">Tous livreurs</option>
              {data.drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          {/* Liste des livraisons */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {data.deliveries.length === 0 ? (
              <div className="lg:col-span-2 bg-white p-10 rounded-2xl border border-slate-200 text-center text-sm text-slate-500">
                Aucune livraison pour ces critères. Créez une commande « Livraison » depuis le POS.
              </div>
            ) : (
              data.deliveries.map((del) => {
                const meta = DELIVERY_STATUS_META[del.status] || DELIVERY_STATUS_META.pending;
                return (
                  <div
                    key={del.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-slate-900">{del.order_number}</span>
                          <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${meta.cls}`}>
                            {meta.label}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {del.customer_name || 'Client'} {del.customer_phone ? `• ${del.customer_phone}` : ''} •{' '}
                          {formatDateTime(del.created_at)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-extrabold text-slate-900">
                          {formatMoney(del.total_amount || 0, del.currency)}
                        </div>
                        {del.estimated_minutes != null && (
                          <div className="text-[11px] font-bold text-orange-600">ETA ~{del.estimated_minutes} min</div>
                        )}
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-50 text-xs text-slate-700 flex items-start gap-2">
                      <MapPin className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold">{del.dropoff_address}</div>
                        {del.distance_km != null && (
                          <div className="text-slate-500">Distance estimée : {del.distance_km} km</div>
                        )}
                      </div>
                    </div>

                    {del.incident_reason && (
                      <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>
                          <strong>Incident :</strong> {del.incident_reason}
                          {del.incident_notes ? ` — ${del.incident_notes}` : ''}
                        </span>
                      </div>
                    )}

                    {/* Attribution livreur */}
                    {!['delivered', 'cancelled'].includes(del.status) && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                        <select
                          value={del.driver_id || ''}
                          onChange={(e) => e.target.value && assignDriver(del.id, e.target.value)}
                          className="flex-1 min-w-[160px] px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                        >
                          <option value="">-- Attribuer un livreur --</option>
                          {data.drivers
                            .filter((d) => d.active === 1)
                            .map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name} ({d.vehicle_type}) {d.available ? '✓ Dispo' : '• Occupé'}
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => assignDriver(del.id, null)}
                          className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1"
                          title="Attribution automatique au livreur disponible le plus proche"
                        >
                          <Sparkles className="w-3.5 h-3.5" /> Auto
                        </button>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                      <span className="text-slate-500">
                        Livreur : <strong className="text-slate-800">{del.driver_name || 'Non attribué'}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenTracking(del.tracking_token)}
                        className="px-3 py-1.5 rounded-lg bg-orange-50 hover:bg-orange-100 text-orange-700 font-bold inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> Suivi client (type Gozem)
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {subTab === 'drivers' && data && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowDriverForm((v) => !v)}
              className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-bold flex items-center gap-2"
            >
              <UserPlus className="w-4 h-4" /> Ajouter un livreur
            </button>
          </div>

          {showDriverForm && (
            <form
              onSubmit={createDriver}
              className="bg-white p-5 rounded-2xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
            >
              <input
                type="text"
                required
                value={dName}
                onChange={(e) => setDName(e.target.value)}
                placeholder="Nom & Prénom *"
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <input
                type="text"
                required
                value={dPhone}
                onChange={(e) => setDPhone(e.target.value)}
                placeholder="Téléphone *"
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <input
                type="email"
                required
                value={dEmail}
                onChange={(e) => setDEmail(e.target.value)}
                placeholder="Email *"
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <select
                value={dVehicle}
                onChange={(e) => setDVehicle(e.target.value as typeof dVehicle)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="moto">Moto</option>
                <option value="scooter">Scooter</option>
                <option value="velo">Vélo</option>
                <option value="voiture">Voiture</option>
                <option value="pied">À pied</option>
              </select>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={dPlate}
                  onChange={(e) => setDPlate(e.target.value)}
                  placeholder="Immat."
                  className="w-24 px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
                <button type="submit" className="flex-1 py-2 px-4 rounded-xl bg-slate-900 text-white text-sm font-bold">
                  Créer
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {data.drivers.map((drv) => (
              <div key={drv.id} className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-orange-100 text-orange-700 flex items-center justify-center font-bold">
                      <Bike className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-extrabold text-slate-900">{drv.name}</div>
                      <div className="text-xs text-slate-500">
                        {drv.vehicle_type} {drv.plate_number ? `• ${drv.plate_number}` : ''}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                      !drv.active
                        ? 'bg-slate-200 text-slate-600'
                        : drv.available
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {!drv.active ? 'Désactivé' : drv.available ? 'Disponible' : 'Indisponible'}
                  </span>
                </div>
                <div className="text-xs text-slate-600 space-y-1">
                  <div>Tél : {drv.phone}</div>
                  <div>Email : {drv.email}</div>
                  {drv.last_location_at && (
                    <div className="text-emerald-700 font-semibold">
                      Dernier GPS : {formatDateTime(drv.last_location_at)}
                    </div>
                  )}
                </div>
                <div className="pt-2 border-t border-slate-100 flex justify-end">
                  <button
                    type="button"
                    onClick={() => toggleDriverActive(drv)}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700"
                  >
                    {drv.active ? 'Désactiver' : 'Réactiver'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'zones' && (
        <div className="space-y-4">
          <form
            onSubmit={createZone}
            className="bg-white p-4 rounded-2xl border border-slate-200 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
          >
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-600 mb-1">Nom de la zone *</label>
              <input
                type="text"
                required
                value={zName}
                onChange={(e) => setZName(e.target.value)}
                placeholder="Ex: Zone Nord (0-5 km)"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Base ({tenant.currency})</label>
              <input
                type="number"
                step="any"
                value={zBase}
                onChange={(e) => setZBase(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Par km ({tenant.currency})</label>
              <input
                type="number"
                step="any"
                value={zPerKm}
                onChange={(e) => setZPerKm(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <button type="submit" className="py-2.5 px-4 rounded-xl bg-slate-900 text-white text-sm font-bold flex items-center justify-center gap-1">
              <Plus className="w-4 h-4" /> Ajouter zone
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {zones.map((z) => (
              <div key={z.id} className="bg-white p-4 rounded-2xl border border-slate-200 space-y-1">
                <div className="font-extrabold text-slate-900 flex items-center gap-2">
                  <Truck className="w-4 h-4 text-orange-600" /> {z.name}
                </div>
                <div className="text-xs text-slate-600">
                  Tarif de base : <strong>{formatMoney(z.base_fee, tenant.currency)}</strong> +{' '}
                  <strong>{formatMoney(z.per_km_fee, tenant.currency)}</strong>/km
                </div>
                <div className="text-xs text-slate-500">Rayon max : {z.max_distance_km} km</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
