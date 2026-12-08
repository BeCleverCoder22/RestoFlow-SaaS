import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

export interface MapMarkerPoint {
  id: string;
  lat: number;
  lng: number;
  label: string;
  sublabel?: string;
  kind: 'restaurant' | 'driver' | 'customer';
}

interface LiveMapProps {
  center?: [number, number];
  zoom?: number;
  markers: MapMarkerPoint[];
  polyline?: Array<[number, number]>;
  heightClass?: string;
}

function makePinIcon(kind: MapMarkerPoint['kind']): L.DivIcon {
  const styles: Record<MapMarkerPoint['kind'], { bg: string; emoji: string; ring: string }> = {
    restaurant: { bg: '#0f172a', emoji: '🍽️', ring: 'rgba(15,23,42,0.25)' },
    driver: { bg: '#ea580c', emoji: '🛵', ring: 'rgba(234,88,12,0.35)' },
    customer: { bg: '#059669', emoji: '📍', ring: 'rgba(5,150,105,0.25)' },
  };
  const s = styles[kind];
  return L.divIcon({
    className: 'rf-map-pin',
    html: `<div style="width:36px;height:36px;border-radius:9999px;background:${s.bg};color:#fff;display:flex;align-items:center;justify-content:center;font-size:17px;border:3px solid #fff;box-shadow:0 4px 12px ${s.ring};">${s.emoji}</div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}

export const LiveMap: React.FC<LiveMapProps> = ({
  center = [48.8789, 2.3396],
  zoom = 14,
  markers,
  polyline,
  heightClass = 'h-72 sm:h-80',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center,
      zoom,
      zoomControl: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);
    const lg = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = lg;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const lg = layerGroupRef.current;
    if (!map || !lg) return;

    lg.clearLayers();
    const bounds: Array<[number, number]> = [];

    for (const m of markers) {
      if (typeof m.lat !== 'number' || typeof m.lng !== 'number' || Number.isNaN(m.lat) || Number.isNaN(m.lng)) {
        continue;
      }
      const marker = L.marker([m.lat, m.lng], { icon: makePinIcon(m.kind) });
      marker.bindPopup(
        `<div style="font-family:sans-serif;font-size:12px;"><strong>${m.label}</strong>${
          m.sublabel ? `<div style="color:#475569;margin-top:2px;">${m.sublabel}</div>` : ''
        }</div>`
      );
      marker.addTo(lg);
      bounds.push([m.lat, m.lng]);
    }

    if (polyline && polyline.length >= 2) {
      L.polyline(polyline, { color: '#ea580c', weight: 4, dashArray: '6 6' }).addTo(lg);
    }

    if (bounds.length >= 2) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], zoom);
    }
  }, [markers, polyline, zoom]);

  return (
    <div className={`w-full ${heightClass} rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 relative z-0`}>
      <div ref={containerRef} className="w-full h-full" />
    </div>
  );
};
