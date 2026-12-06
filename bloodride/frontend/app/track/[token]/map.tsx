"use client";

import { useEffect, useRef, useState } from "react";

// The rider's dot, on a deliberately quiet map (phase 1, slice 4).
//
// Tiles: CARTO Positron. Near-white, sparse labels, no coloured roads, which is the whole difference
// between "a random map" and something that looks made. No key, no bill, attribution kept.
//
// The marker is a bike arrow rotated to the direction of travel, and it glides between positions
// instead of jumping. Both are cheap, and they are what make the thing feel alive.

type Leaflet = {
  map: (el: HTMLElement, opts: object) => LMap;
  polyline: (points: [number, number][], opts: object) => { addTo: (m: LMap) => void };
  tileLayer: (url: string, opts: object) => { addTo: (m: LMap) => void };
  marker: (at: [number, number], opts: object) => LMarker;
  divIcon: (opts: object) => object;
  latLngBounds: (points: [number, number][]) => object;
};
type LMap = {
  setView: (at: [number, number], z?: number) => LMap;
  fitBounds: (bounds: object, opts?: object) => LMap;
  panTo: (at: [number, number], opts?: object) => LMap;
  getZoom: () => number;
  remove: () => void;
};
type LMarker = { addTo: (m: LMap) => LMarker; setLatLng: (at: [number, number]) => LMarker; getElement: () => HTMLElement | null };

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

const BIKE = `
<svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
  <circle cx="20" cy="20" r="16" fill="#E11D48" fill-opacity=".12"/>
  <circle cx="20" cy="20" r="11" fill="#E11D48" stroke="#fff" stroke-width="3"/>
  <path d="M20 12 L25 20 L20 18.5 L15 20 Z" fill="#fff"/>
</svg>`;

const PIN = `
<svg viewBox="0 0 32 40" width="30" height="38" aria-hidden="true">
  <path d="M16 39C16 39 30 23.2 30 15A14 14 0 1 0 2 15C2 23.2 16 39 16 39Z"
        fill="#09090B" stroke="#fff" stroke-width="2"/>
  <path d="M16 8v14M9 15h14" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/>
</svg>`;

const DEG = (a: [number, number], b: [number, number]) => {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(b[1] - a[1])) * Math.cos(toRad(b[0]));
  const x =
    Math.cos(toRad(a[0])) * Math.sin(toRad(b[0])) -
    Math.sin(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.cos(toRad(b[1] - a[1]));
  return (Math.atan2(y, x) * 180) / Math.PI;   // 0 = north, clockwise
};

export default function Map({ riderLat, riderLng, hospitalLat, hospitalLng, label, route }: {
  riderLat: number | null; riderLng: number | null;
  hospitalLat: number; hospitalLng: number; label: string;
  route: { coordinates: [number, number][] } | null;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LMap | null>(null);
  const riderRef = useRef<LMarker | null>(null);
  const arrowRef = useRef<HTMLElement | null>(null);
  const seenRef = useRef<[number, number] | null>(null);
  const rafRef = useRef<number | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let gone = false;
    loadLeaflet()
      .then((L) => {
        if (gone || !box.current) return;
        const map = L.map(box.current, { zoomControl: true, attributionControl: true, zoomSnap: 0.5 });

        L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
          subdomains: "abcd",
          maxZoom: 20,
          detectRetina: true,
          attribution: '&copy; OpenStreetMap &copy; CARTO',
        }).addTo(map);

        // the road, drawn under everything: a white casing and a red line, so it survives a light basemap
        if (route?.coordinates?.length) {
          const line = route.coordinates.map(([lng, lat]) => [lat, lng] as [number, number]);
          L.polyline(line, { color: "#ffffff", weight: 9, opacity: 0.9, lineCap: "round" }).addTo(map);
          L.polyline(line, { color: "#E11D48", weight: 5, opacity: 0.95, lineCap: "round" }).addTo(map);
        }

        L.marker([hospitalLat, hospitalLng], {
          icon: L.divIcon({ className: "", html: PIN, iconSize: [30, 38], iconAnchor: [15, 38] }),
          keyboard: false,
        }).addTo(map);

        const start: [number, number] = [
          riderLat ?? hospitalLat,
          riderLng ?? hospitalLng,
        ];
        if (riderLat != null && riderLng != null) {
          const rider = L.marker(start, {
            icon: L.divIcon({ className: "", html: `<div style="transform-origin:50% 50%">${BIKE}</div>`, iconSize: [40, 40], iconAnchor: [20, 20] }),
            keyboard: false,
          }).addTo(map);
          riderRef.current = rider;
          arrowRef.current = rider.getElement()?.firstElementChild as HTMLElement | null;
          seenRef.current = start;
          map.fitBounds(L.latLngBounds([start, [hospitalLat, hospitalLng]]), { padding: [40, 40], maxZoom: 16 });
        } else {
          map.setView([hospitalLat, hospitalLng], 15);
        }

        mapRef.current = map;
      })
      .catch(() => setFailed(true));
    return () => {
      gone = true;
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      mapRef.current?.remove();
      mapRef.current = null;
      riderRef.current = null;
      arrowRef.current = null;
    };
    // built once; movement is handled below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hospitalLat, hospitalLng]);

  useEffect(() => {
    if (riderLat == null || riderLng == null) return;
    const map = mapRef.current;
    const rider = riderRef.current;
    if (!map || !rider) return;

    const from = seenRef.current ?? [riderLat, riderLng];
    const to: [number, number] = [riderLat, riderLng];
    const bearing = from[0] === to[0] && from[1] === to[1] ? null : DEG(from, to);
    const arrow = (rider.getElement()?.firstElementChild as HTMLElement | null) ?? arrowRef.current;
    if (arrow && bearing != null) {
      arrowRef.current = arrow;
      arrow.style.transition = "transform .4s ease";
      arrow.style.transform = `rotate(${bearing}deg)`;
    }

    // glide there over 1.2 s: a dot that jumps reads as a bug, a dot that moves reads as alive
    const started = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - started) / 1200);
      const ease = 1 - Math.pow(1 - t, 3);
      const at: [number, number] = [from[0] + (to[0] - from[0]) * ease, from[1] + (to[1] - from[1]) * ease];
      rider.setLatLng(at);
      if (t < 1) rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);

    // follow the rider smoothly, without re-fitting the map on every update
    map.panTo(to, { animate: true, duration: 1 });
    seenRef.current = to;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [riderLat, riderLng]);

  if (failed) {
    return <p className="small">The map could not load. The rider&rsquo;s name and plate above are the record.</p>;
  }
  return <div ref={box} style={{ height: 260, borderRadius: 18, overflow: "hidden", marginTop: 12, background: "#f4f4f5" }} />;
}
