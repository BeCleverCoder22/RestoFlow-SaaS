import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bike,
  Check,
  CheckCircle2,
  MapPin,
  Navigation,
  Phone,
  Power,
  Radio,
  Store,
  X,
} from 'lucide-react';
import { api } from '../api';
import { createRealtimeSocket } from '../realtimeClient';
import type { DeliveryDriver, DeliveryRecord } from '../types';
import { DELIVERY_STATUS_META, formatDateTime, formatMoney } from '../utils/format';

interface DriverMeResponse {
  driver: DeliveryDriver;
  restaurant: {
    name: string;
    address: string;
    phone: string;
    lat: number | null;
    lng: number | null;
  };
  missions: DeliveryRecord[];
  history: DeliveryRecord[];
  incidentReasons: string[];
}

export const DriverView: React.FC = () => {
  const [data, setData] = useState<DriverMeResponse | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'watching' | 'error'>('idle');
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [lastGpsAt, setLastGpsAt] = useState<string | null>(null);
  const [incidentModalDel, setIncidentModalDel] = useState<DeliveryRecord | null>(null);
  const [incidentReason, setIncidentReason] = useState('Client injoignable');
  const [incidentNotes, setIncidentNotes] = useState('');
  const [tab, setTab] = useState<'missions' | 'history'>('missions');

  const watchIdRef = useRef<number | null>(null);

  const loadDriver = useCallback(async () => {
    const res = await api<DriverMeResponse>('/driver/me');
    setData(res);
  }, []);

  useEffect(() => {
    loadDriver().catch(() => {});
    const socket = createRealtimeSocket();
    socket.on('delivery:updated', () => loadDriver().catch(() => {}));
    socket.on('notification:new', () => loadDriver().catch(() => {}));
    return () => {
      socket.disconnect();
    };
  }, [loadDriver]);

  const activeMission = data?.missions.find((m) =>
    ['accepted', 'preparing', 'ready_for_pickup', 'picked_up', 'in_transit', 'arrived'].includes(m.status)
  );

  // Suivi GPS actif UNIQUEMENT lorsqu'une mission est active (consentement & confidentialité)
  useEffect(() => {
    if (!activeMission) {
      if (watchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setGpsStatus('idle');
      return;
    }

    if (!('geolocation' in navigator)) {
      setGpsStatus('error');
      setGpsError('Géolocalisation non supportée sur ce navigateur.');
      return;
    }

    setGpsStatus('watching');
    setGpsError(null);
    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        try {
          await api('/driver/gps', {
            method: 'POST',
            body: JSON.stringify({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracy: pos.coords.accuracy,
              deliveryId: activeMission.id,
            }),
          });
          setLastGpsAt(new Date().toISOString());
          setGpsStatus('watching');
          setGpsError(null);
        } catch {
          // ignore transient network failure
        }
      },
      (err) => {
        setGpsStatus('error');
        setGpsError(err.message || 'Signal GPS indisponible');
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
    );

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [activeMission?.id]);

  const toggleAvailability = async () => {
    if (!data) return;
    await api('/driver/availability', {
      method: 'PATCH',
      body: JSON.stringify({ available: data.driver.available === 0 }),
    });
    await loadDriver();
  };

  const acceptMission = async (id: string) => {
    await api(`/driver/deliveries/${id}/accept`, { method: 'POST', body: '{}' });
    await loadDriver();
  };

  const refuseMission = async (id: string) => {
    await api(`/driver/deliveries/${id}/refuse`, {
      method: 'POST',
      body: JSON.stringify({ reason: 'Indisponible pour cette course' }),
    });
    await loadDriver();
  };

  const advanceStatus = async (id: string, status: string) => {
    await api(`/driver/deliveries/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadDriver();
  };

  const submitIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!incidentModalDel) return;
    await api(`/driver/deliveries/${incidentModalDel.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'failed',
        incidentReason,
        incidentNotes,
      }),
    });
    setIncidentModalDel(null);
    setIncidentNotes('');
    await loadDriver();
  };

  const openDirections = (lat: number | null | undefined, lng: number | null | undefined, address: string) => {
    const dest = lat != null && lng != null ? `${lat},${lng}` : encodeURIComponent(address);
    window.open(`https://www.google.com/maps/dir/?api=1&destination=${dest}`, '_blank', 'noopener,noreferrer');
  };

  if (!data) {
    return <div className="p-8 text-center text-slate-500">Chargement de l’espace livreur...</div>;
  }

  return (
    <div className="max-w-lg mx-auto space-y-4">
      {/* Carte statut livreur */}
      <div className="bg-slate-900 text-white p-5 rounded-3xl shadow-lg space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-orange-600 flex items-center justify-center">
              <Bike className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="font-extrabold text-lg">{data.driver.name}</div>
              <div className="text-xs text-slate-300">
                {data.driver.vehicle_type} {data.driver.plate_number ? `• ${data.driver.plate_number}` : ''}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleAvailability}
            className={`px-4 py-2.5 rounded-2xl font-extrabold text-xs flex items-center gap-1.5 transition ${
              data.driver.available ? 'bg-emerald-500 text-white' : 'bg-slate-700 text-slate-300'
            }`}
          >
            <Power className="w-4 h-4" />
            {data.driver.available ? 'Disponible' : 'Hors service'}
          </button>
        </div>

        {/* Statut GPS */}
        <div className="px-3.5 py-2.5 rounded-2xl bg-slate-800/80 text-xs flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Radio
              className={`w-4 h-4 ${
                gpsStatus === 'watching'
                  ? 'text-emerald-400 animate-pulse'
                  : gpsStatus === 'error'
                  ? 'text-rose-400'
                  : 'text-slate-400'
              }`}
            />
            {gpsStatus === 'watching'
              ? 'GPS actif (mission en cours)'
              : gpsStatus === 'error'
              ? gpsError || 'Erreur GPS'
              : 'GPS en veille (aucune mission active)'}
          </span>
          {lastGpsAt && <span className="text-slate-400">{formatDateTime(lastGpsAt)}</span>}
        </div>
      </div>

      {/* Onglets */}
      <div className="grid grid-cols-2 gap-2 bg-slate-200/80 p-1 rounded-2xl">
        <button
          type="button"
          onClick={() => setTab('missions')}
          className={`py-2.5 rounded-xl text-sm font-bold ${
            tab === 'missions' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          Missions ({data.missions.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('history')}
          className={`py-2.5 rounded-xl text-sm font-bold ${
            tab === 'history' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          Historique ({data.history.length})
        </button>
      </div>

      {tab === 'missions' && (
        <div className="space-y-4">
          {data.missions.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
              <div className="font-bold text-slate-900">Aucune mission en attente</div>
              <p className="text-xs text-slate-500">
                Restez « Disponible » pour recevoir instantanément les prochaines livraisons.
              </p>
            </div>
          ) : (
            data.missions.map((m) => {
              const meta = DELIVERY_STATUS_META[m.status] || DELIVERY_STATUS_META.assigned;
              return (
                <div key={m.id} className="bg-white rounded-3xl border-2 border-orange-200 p-5 space-y-4 shadow-sm">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-lg text-slate-900">{m.order_number}</span>
                        <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${meta.cls}`}>
                          {meta.label}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Total commande : <strong>{formatMoney(m.total_amount || 0, m.currency)}</strong>
                      </div>
                    </div>
                    {m.distance_km != null && (
                      <span className="text-xs font-bold px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700">
                        {m.distance_km} km
                      </span>
                    )}
                  </div>

                  {/* Restaurant & Client */}
                  <div className="space-y-2.5 text-xs">
                    <div className="p-3 rounded-2xl bg-slate-50 flex items-center justify-between gap-2">
                      <div className="flex items-start gap-2.5">
                        <Store className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-bold text-slate-900">Retrait : {data.restaurant.name}</div>
                          <div className="text-slate-500">{m.pickup_address || data.restaurant.address}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openDirections(m.pickup_lat, m.pickup_lng, m.pickup_address || data.restaurant.address)}
                        className="px-3 py-2 rounded-xl bg-slate-900 text-white font-bold flex items-center gap-1 shrink-0"
                      >
                        <Navigation className="w-3.5 h-3.5" /> GPS
                      </button>
                    </div>

                    <div className="p-3 rounded-2xl bg-orange-50 flex items-center justify-between gap-2">
                      <div className="flex items-start gap-2.5">
                        <MapPin className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-bold text-slate-900">Client : {m.customer_name || 'Client'}</div>
                          <div className="text-slate-700">{m.dropoff_address}</div>
                          {m.customer_phone && (
                            <a
                              href={`tel:${m.customer_phone}`}
                              className="inline-flex items-center gap-1 text-orange-700 font-bold mt-1"
                            >
                              <Phone className="w-3 h-3" /> {m.customer_phone}
                            </a>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openDirections(m.dropoff_lat, m.dropoff_lng, m.dropoff_address)}
                        className="px-3 py-2 rounded-xl bg-orange-600 text-white font-bold flex items-center gap-1 shrink-0"
                      >
                        <Navigation className="w-3.5 h-3.5" /> GPS
                      </button>
                    </div>
                  </div>

                  {/* Boutons de progression tactiles */}
                  <div className="space-y-2 pt-2">
                    {m.status === 'assigned' && (
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => refuseMission(m.id)}
                          className="py-3.5 rounded-2xl bg-slate-100 text-slate-700 font-bold text-sm"
                        >
                          Refuser
                        </button>
                        <button
                          type="button"
                          onClick={() => acceptMission(m.id)}
                          className="py-3.5 rounded-2xl bg-emerald-600 text-white font-extrabold text-sm flex items-center justify-center gap-1.5"
                        >
                          <Check className="w-4 h-4" /> Accepter
                        </button>
                      </div>
                    )}

                    {['accepted', 'preparing', 'ready_for_pickup'].includes(m.status) && (
                      <button
                        type="button"
                        onClick={() => advanceStatus(m.id, 'picked_up')}
                        className="w-full py-4 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm"
                      >
                        Confirmer récupération commande
                      </button>
                    )}

                    {m.status === 'picked_up' && (
                      <button
                        type="button"
                        onClick={() => advanceStatus(m.id, 'in_transit')}
                        className="w-full py-4 rounded-2xl bg-orange-600 hover:bg-orange-700 text-white font-extrabold text-sm"
                      >
                        Signaler départ vers le client
                      </button>
                    )}

                    {m.status === 'in_transit' && (
                      <button
                        type="button"
                        onClick={() => advanceStatus(m.id, 'arrived')}
                        className="w-full py-4 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white font-extrabold text-sm"
                      >
                        Signaler arrivée sur place
                      </button>
                    )}

                    {['in_transit', 'arrived', 'picked_up'].includes(m.status) && (
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => setIncidentModalDel(m)}
                          className="col-span-1 py-3.5 rounded-2xl bg-rose-50 text-rose-700 font-bold text-xs flex items-center justify-center gap-1"
                        >
                          <AlertTriangle className="w-4 h-4" /> Incident
                        </button>
                        <button
                          type="button"
                          onClick={() => advanceStatus(m.id, 'delivered')}
                          className="col-span-2 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm flex items-center justify-center gap-1.5"
                        >
                          <CheckCircle2 className="w-4 h-4" /> Confirmer livraison
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'history' && (
        <div className="bg-white rounded-3xl border border-slate-200 divide-y divide-slate-100">
          {data.history.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Aucune course terminée.</div>
          ) : (
            data.history.map((h) => {
              const meta = DELIVERY_STATUS_META[h.status] || DELIVERY_STATUS_META.delivered;
              return (
                <div key={h.id} className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-slate-900 text-sm">
                      {h.order_number} • {h.customer_name || 'Client'}
                    </div>
                    <div className="text-xs text-slate-500">{h.dropoff_address}</div>
                  </div>
                  <div className="text-right">
                    <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${meta.cls}`}>
                      {meta.label}
                    </span>
                    <div className="text-[11px] text-slate-400 mt-1">{formatDateTime(h.updated_at)}</div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Modal Incident */}
      {incidentModalDel && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={submitIncident} className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900">Signaler un incident</h3>
              <button
                type="button"
                onClick={() => setIncidentModalDel(null)}
                className="p-2 rounded-xl bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <select
              value={incidentReason}
              onChange={(e) => setIncidentReason(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white font-semibold"
            >
              {data.incidentReasons.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <textarea
              rows={3}
              value={incidentNotes}
              onChange={(e) => setIncidentNotes(e.target.value)}
              placeholder="Précisions pour le restaurant..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <button type="submit" className="w-full py-3 rounded-xl bg-rose-600 text-white font-bold text-sm">
              Enregistrer l’incident
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
