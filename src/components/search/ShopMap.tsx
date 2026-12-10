"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";

export type MapShop = { id: string; name: string; lat: number; lng: number; href: string; googleHref: string };

/**
 * Map of the search results (OpenStreetMap tiles, no API key). The list below
 * the map holds the same shops, so the map is an extra, not the only way in.
 */
export default function ShopMap({
  origin,
  shops,
  label,
  originLabel,
  googleLabel,
  className = "h-72 sm:h-96",
}: {
  origin: { lat: number; lng: number };
  shops: MapShop[];
  label: string;
  originLabel: string;
  googleLabel: string;
  /** Height classes for the map box. */
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const key = JSON.stringify([origin, shops.map((s) => s.id)]);

  useEffect(() => {
    let map: import("leaflet").Map | null = null;
    let cancelled = false;
    import("leaflet").then((L) => {
      if (cancelled || !box.current) return;
      map = L.map(box.current, { scrollWheelZoom: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
      const points: [number, number][] = [[origin.lat, origin.lng]];
      L.circleMarker([origin.lat, origin.lng], { radius: 7, color: "#13294b", fillColor: "#13294b", fillOpacity: 0.9 })
        .bindTooltip(esc(originLabel))
        .addTo(map);
      for (const s of shops) {
        points.push([s.lat, s.lng]);
        L.circleMarker([s.lat, s.lng], { radius: 10, color: "#ffffff", weight: 2, fillColor: "#0f766e", fillOpacity: 1 })
          .bindPopup(
            `<strong><a href="${esc(s.href)}">${esc(s.name)}</a></strong><br>` +
              `<a href="${esc(s.googleHref)}" target="_blank" rel="noopener noreferrer">${esc(googleLabel)}</a>`,
          )
          .addTo(map);
      }
      if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [30, 30], maxZoom: 15 });
      else map.setView(points[0], 13);
    });
    return () => {
      cancelled = true;
      map?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return (
    <div
      ref={box}
      role="region"
      aria-label={label}
      className={`z-0 w-full overflow-hidden rounded-card border border-border ${className}`}
    />
  );
}
