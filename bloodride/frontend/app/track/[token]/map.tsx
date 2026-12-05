"use client";

import { useEffect, useRef, useState } from "react";

// The rider's dot on a real map (phase 1, slice 4).
// Leaflet is loaded from a CDN with a plain <script> tag, not bundled: no map dependency in
// package.json, and if the CDN cannot be reached the block simply does not appear, while the text
// above it still says where the rider was seen.

type Leaflet = {
  map: (el: HTMLElement, opts: object) => Map;
  tileLayer: (url: string, opts: object) => { addTo: (m: Map) => void };
  circleMarker: (at: [number, number], opts: object) => Marker;
};
type Map = { setView: (at: [number, number], z?: number) => Map; remove: () => void };
type Marker = { addTo: (m: Map) => Marker; bindTooltip: (t: string) => Marker; setLatLng: (at: [number, number]) => void };

declare global {
  interface Window { L?: Leaflet }
}

function loadLeaflet(): Promise<Leaflet> {
  if (window.L) return Promise.resolve(window.L);
  return new Promise((resolve, reject) => {
    if (!document.getElementById("leaflet-css")) {
      const css = document.createElement("link");
      css.id = "leaflet-css";
      css.rel = "stylesheet";
      css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
      document.head.appendChild(css);
    }
    const script = document.createElement("script");
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.async = true;
    script.onload = () => (window.L ? resolve(window.L) : reject(new Error("no Leaflet")));
    script.onerror = () => reject(new Error("leaflet did not load"));
    document.head.appendChild(script);
    setTimeout(() => (window.L ? resolve(window.L) : reject(new Error("leaflet timed out"))), 8000);
  });
}

export default function Map({ riderLat, riderLng, hospitalLat, hospitalLng, label }: {
  riderLat: number | null; riderLng: number | null;
  hospitalLat: number; hospitalLng: number; label: string;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<Map | null>(null);
  const riderRef = useRef<Marker | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let gone = false;
    loadLeaflet()
      .then((L) => {
        if (gone || !box.current) return;
        const at: [number, number] = [
          riderLat != null && riderLng != null ? riderLat : hospitalLat,
          riderLat != null && riderLng != null ? riderLng : hospitalLng,
        ];
        const map = L.map(box.current, { zoomControl: true, attributionControl: true }).setView(at, 14);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 18,
          attribution: "&copy; OpenStreetMap",
        }).addTo(map);
        L.circleMarker([hospitalLat, hospitalLng], { radius: 8, color: "#09090B", fillOpacity: 1 })
          .addTo(map)
          .bindTooltip("The blood bank");
        if (riderLat != null && riderLng != null) {
          riderRef.current = L.circleMarker([riderLat, riderLng], {
            radius: 9, color: "#E11D48", fillColor: "#E11D48", fillOpacity: 1,
          }).addTo(map).bindTooltip(label);
        }
        mapRef.current = map;
      })
      .catch(() => setFailed(true));
    return () => {
      gone = true;
      mapRef.current?.remove();
      mapRef.current = null;
      riderRef.current = null;
    };
    // the map is built once; position updates are handled below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hospitalLat, hospitalLng]);

  useEffect(() => {
    if (riderLat == null || riderLng == null) return;
    riderRef.current?.setLatLng([riderLat, riderLng]);
    mapRef.current?.setView([riderLat, riderLng]);
  }, [riderLat, riderLng]);

  if (failed) return <p className="small">The map could not load. The rider&rsquo;s name and plate above are the record.</p>;
  return <div ref={box} style={{ height: 220, borderRadius: 16, overflow: "hidden", marginTop: 12, background: "var(--gray, #f4f4f5)" }} />;
}
