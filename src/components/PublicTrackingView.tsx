import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Bike, CheckCircle2, Clock, MapPin, Phone, Store } from 'lucide-react';
import { api } from '../api';
import { createRealtimeSocket } from '../realtimeClient';
import { formatDateTime } from '../utils/format';
import { LiveMap, type MapMarkerPoint } from './LiveMap';

interface PublicTrackingData {
  trackingToken: string;
  orderNumber: string;
  orderStatus: string;
  deliveryStatus: string;
  restaurant: {
    name: string;
    address: string;
    phone: string;
    lat: number | null;
    lng: number | null;
  };
  destination: {
    address: string;
    lat: number | null;
    lng: number | null;
  };
  driver: {
    firstName: string;
    fullName: string;
    photoUrl: string;
    vehicleType: string;
    contactMasked: string;
    lat: number | null;
    lng: number | null;
    lastLocationAt: string | null;
  } | null;
  distanceKm: number | null;
  estimatedMinutes: number | null;
  updatedAt: string;
  events: Array<{ status: string; note: string; created_at: string }>;
}

const TIMELINE_STEPS = [
  { key: 'confirmed', label: 'Commande confirmée', match: ['pending', 'assigned', 'accepted', 'preparing', 'ready_for_pickup', 'picked_up', 'in_transit', 'arrived', 'delivered'] },
  { key: 'preparing', label: 'En préparation', match: ['preparing', 'ready_for_pickup', 'picked_up', 'in_transit', 'arrived', 'delivered'] },
  { key: 'ready', label: 'Commande prête', match: ['ready_for_pickup', 'picked_up', 'in_transit', 'arrived', 'delivered'] },
  { key: 'assigned', label: 'Livreur attribué', match: ['assigned', 'accepted', 'picked_up', 'in_transit', 'arrived', 'delivered'] },
  { key: 'picked_up', label: 'Commande récupérée', match: ['picked_up', 'in_transit', 'arrived', 'delivered'] },
  { key: 'in_transit', label: 'Livreur en route', match: ['in_transit', 'arrived', 'delivered'] },
  { key: 'arrived', label: 'Livreur arrivé', match: ['arrived', 'delivered'] },
  { key: 'delivered', label: 'Livraison terminée', match: ['delivered'] },
];

interface PublicTrackingViewProps {
  trackingToken: string;
  onBack?: () => void;
}

export const PublicTrackingView: React.FC<PublicTrackingViewProps> = ({ trackingToken, onBack }) => {
  const [data, setData] = useState<PublicTrackingData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTracking = useCallback(async () => {
    try {
      const res = await api<PublicTrackingData>(`/track/${trackingToken}`);
      setData(res);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [trackingToken]);

  useEffect(() => {
    loadTracking();
    const socket = createRealtimeSocket(trackingToken);
    socket.on('delivery:updated', () => loadTracking());
    socket.on('delivery:location', (loc: { lat: number; lng: number; estimatedMinutes: number | null; recordedAt: string }) => {
      setData((prev) =>
        prev && prev.driver
          ? {
              ...prev,
              estimatedMinutes: loc.estimatedMinutes ?? prev.estimatedMinutes,
              driver: { ...prev.driver, lat: loc.lat, lng: loc.lng, lastLocationAt: loc.recordedAt },
            }
          : prev
      );
    });
    return () => {
      socket.disconnect();
    };
  }, [trackingToken, loadTracking]);

  const mapMarkers = useMemo<MapMarkerPoint[]>(() => {
    if (!data) return [];
    const pts: MapMarkerPoint[] = [];
    if (data.restaurant.lat != null && data.restaurant.lng != null) {
      pts.push({
        id: 'rest',
        lat: data.restaurant.lat,
        lng: data.restaurant.lng,
        label: data.restaurant.name,
        sublabel: data.restaurant.address,
        kind: 'restaurant',
      });
    }
    if (data.driver?.lat != null && data.driver?.lng != null) {
      pts.push({
        id: 'driver',
        lat: data.driver.lat,
        lng: data.driver.lng,
        label: `Livreur : ${data.driver.firstName}`,
        sublabel: data.driver.vehicleType,
        kind: 'driver',
      });
    }
    if (data.destination.lat != null && data.destination.lng != null) {
      pts.push({
        id: 'dest',
        lat: data.destination.lat,
        lng: data.destination.lng,
        label: 'Votre adresse',
        sublabel: data.destination.address,
        kind: 'customer',
      });
    }
    return pts;
  }, [data]);

  const polyline = useMemo<Array<[number, number]>>(() => {
    if (!data) return [];
    const pts: Array<[number, number]> = [];
    if (data.restaurant.lat != null && data.restaurant.lng != null) pts.push([data.restaurant.lat, data.restaurant.lng]);
    if (data.driver?.lat != null && data.driver?.lng != null) pts.push([data.driver.lat, data.driver.lng]);
    if (data.destination.lat != null && data.destination.lng != null) pts.push([data.destination.lat, data.destination.lng]);
    return pts;
  }, [data]);

  if (error) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl p-8 max-w-md w-full text-center space-y-4 shadow-lg">
          <h2 className="text-xl font-extrabold text-slate-900">Suivi introuvable</h2>
          <p className="text-sm text-slate-500">{error}</p>
          {onBack && (
            <button type="button" onClick={onBack} className="px-5 py-2.5 rounded-xl bg-slate-900 text-white font-bold text-sm">
              Retour
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!data) {
    return <div className="min-h-screen flex items-center justify-center text-slate-500">Chargement du suivi...</div>;
  }

  const activeStatus = data.deliveryStatus;

  return (
    <div className="min-h-screen bg-slate-100 py-6 px-4">
      <div className="max-w-2xl mx-auto space-y-4">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-700 hover:text-orange-600"
          >
            <ArrowLeft className="w-4 h-4" /> Retour au tableau de bord
          </button>
        )}

        {/* Carte En-tête type Gozem */}
        <div className="bg-slate-900 text-white rounded-3xl p-5 shadow-xl space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs font-bold uppercase text-orange-400">{data.restaurant.name}</span>
              <h1 className="text-2xl font-extrabold">Commande {data.orderNumber}</h1>
            </div>
            <div className="text-right">
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-orange-600 font-extrabold text-sm">
                <Clock className="w-4 h-4" />
                {data.estimatedMinutes != null ? `~${data.estimatedMinutes} min` : 'En cours'}
              </div>
              {data.distanceKm != null && (
                <div className="text-[11px] text-slate-400 mt-1">{data.distanceKm} km</div>
              )}
            </div>
          </div>

          <div className="text-xs text-slate-300 flex items-center gap-2">
            <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Destination : {data.destination.address}</span>
          </div>
        </div>

        {/* Carte Interactive Temps Réel */}
        <div className="bg-white p-3 rounded-3xl border border-slate-200 shadow-sm">
          {mapMarkers.length > 0 ? (
            <LiveMap markers={mapMarkers} polyline={polyline} heightClass="h-72 sm:h-80" />
          ) : (
            <div className="h-48 rounded-2xl bg-slate-100 flex items-center justify-center text-xs text-slate-500">
              Coordonnées GPS non disponibles pour cette adresse (suivi par étapes actif ci-dessous).
            </div>
          )}
        </div>

        {/* Fiche Livreur */}
        {data.driver && (
          <div className="bg-white rounded-3xl border border-slate-200 p-4 flex items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-orange-100 text-orange-700 flex items-center justify-center">
                <Bike className="w-6 h-6" />
              </div>
              <div>
                <div className="font-extrabold text-slate-900">{data.driver.firstName}</div>
                <div className="text-xs text-slate-500 capitalize">
                  Livreur • {data.driver.vehicleType}
                  {data.driver.lastLocationAt ? ` • GPS ${formatDateTime(data.driver.lastLocationAt)}` : ''}
                </div>
              </div>
            </div>
            {data.restaurant.phone && (
              <a
                href={`tel:${data.restaurant.phone}`}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Phone className="w-3.5 h-3.5" /> Contacter ({data.driver.contactMasked || 'Support'})
              </a>
            )}
          </div>
        )}

        {/* Progression visuelle 8 étapes */}
        <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4 shadow-xs">
          <h2 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
            <Store className="w-4 h-4 text-orange-600" /> Avancement de votre livraison
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {TIMELINE_STEPS.map((st, idx) => {
              const reached =
                st.match.includes(activeStatus) ||
                (st.key === 'preparing' && ['preparing', 'ready'].includes(data.orderStatus)) ||
                (st.key === 'ready' && data.orderStatus === 'ready');
              return (
                <div
                  key={st.key}
                  className={`p-3 rounded-2xl border flex items-center gap-2.5 text-xs font-bold ${
                    reached
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-slate-50 border-slate-200 text-slate-400'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                      reached ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-500'
                    }`}
                  >
                    {reached ? <CheckCircle2 className="w-3.5 h-3.5" /> : idx + 1}
                  </span>
                  <span>{st.label}</span>
                </div>
              );
            })}
          </div>

          {/* Journal chronologique */}
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="text-xs font-bold text-slate-500 uppercase">Historique des événements</div>
            {data.events.map((ev, i) => (
              <div key={i} className="flex items-center justify-between text-xs">
                <span className="text-slate-800 font-medium">{ev.note}</span>
                <span className="text-slate-400">{formatDateTime(ev.created_at)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
