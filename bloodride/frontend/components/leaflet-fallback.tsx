import {
  buildHospitalElement,
  buildPickupElement,
  buildRiderElement,
  computeBearing,
  prefersReducedMotion,
  type VectorMapHospital,
  type VectorMapPoint,
} from "./vector-map";

const ESRI_LIGHT_GRAY_URL =
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}";

type LeafletLayer = {
  addTo: (m: LeafletMap) => LeafletLayer;
  remove?: () => void;
};

type LeafletMarker = {
  addTo: (m: LeafletMap) => LeafletMarker;
  setLatLng: (at: [number, number]) => LeafletMarker;
  setIcon: (icon: object) => LeafletMarker;
  getElement: () => HTMLElement | null;
  remove: () => void;
};

type LeafletMap = {
  setView: (at: [number, number], z?: number) => LeafletMap;
  fitBounds: (bounds: object, opts?: object) => LeafletMap;
  remove: () => void;
};

type LeafletGlobal = {
  map: (el: HTMLElement, opts: object) => LeafletMap;
  tileLayer: (url: string, opts: object) => LeafletLayer;
  polyline: (points: [number, number][], opts: object) => LeafletLayer;
  marker: (at: [number, number], opts: object) => LeafletMarker;
  divIcon: (opts: object) => object;
  latLngBounds: (points: [number, number][]) => object;
};

export type LeafletSyncInput = {
  hospital: VectorMapHospital;
  rider?: VectorMapPoint | null;
  pickup?: VectorMapPoint | null;
  route?: [number, number][] | null;
  labels: { hospital: string; pickup: string };
};

export type LeafletController = {
  update: (next: LeafletSyncInput) => void;
  destroy: () => void;
};

function getWindowLeaflet(): LeafletGlobal | undefined {
  return (window as unknown as { L?: LeafletGlobal }).L;
}

function loadLeaflet(): Promise<LeafletGlobal> {
  const existingL = getWindowLeaflet();
  if (existingL) return Promise.resolve(existingL);
  return new Promise((resolve, reject) => {
    if (!document.getElementById("leaflet-css")) {
      const css = document.createElement("link");
      css.id = "leaflet-css";
      css.rel = "stylesheet";
      css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
      document.head.appendChild(css);
    }
    const existing = document.getElementById("leaflet-js") as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", () => {
        const l = getWindowLeaflet();
        if (l) resolve(l);
        else reject(new Error("Leaflet unavailable"));
      });
      existing.addEventListener("error", () => reject(new Error("Leaflet failed to load")));
      return;
    }
    const script = document.createElement("script");
    script.id = "leaflet-js";
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.async = true;
    script.onload = () => {
      const l = getWindowLeaflet();
      if (l) resolve(l);
      else reject(new Error("Leaflet unavailable"));
    };
    script.onerror = () => reject(new Error("Leaflet failed to load"));
    document.head.appendChild(script);
    setTimeout(() => {
      const l = getWindowLeaflet();
      if (l) resolve(l);
      else reject(new Error("Leaflet timed out"));
    }, 8000);
  });
}

export async function mountLeafletFallback(
  container: HTMLElement,
  initial: LeafletSyncInput,
): Promise<LeafletController> {
  const L = await loadLeaflet();
  const map = L.map(container, {
    zoomControl: true,
    attributionControl: true,
    zoomSnap: 0.5,
  });
  L.tileLayer(ESRI_LIGHT_GRAY_URL, {
    maxZoom: 19,
    attribution: "&copy; Esri",
  }).addTo(map);

  let routeLayers: LeafletLayer[] = [];
  let hospitalMarker: LeafletMarker | null = null;
  let pickupMarker: LeafletMarker | null = null;
  let riderMarker: LeafletMarker | null = null;
  let riderPos: { lat: number; lng: number } | null = null;
  let rafId: number | null = null;
  let fitDone = false;

  if (initial.route && initial.route.length >= 2) {
    const halo = L.polyline(initial.route, { color: "#ffffff", weight: 10, opacity: 1, lineCap: "round" }).addTo(map);
    const main = L.polyline(initial.route, { color: "#0a0d12", weight: 5.5, opacity: 1, lineCap: "round" }).addTo(map);
    routeLayers = [halo, main];
  }

  const hospHtml = buildHospitalElement(initial.hospital.name, initial.hospital.bloodGroup, initial.labels.hospital).outerHTML;
  hospitalMarker = L.marker([initial.hospital.lat, initial.hospital.lng], {
    icon: L.divIcon({ className: "", html: hospHtml, iconSize: [180, 56], iconAnchor: [90, 56] }),
    keyboard: false,
  }).addTo(map);

  if (initial.pickup) {
    const pickupHtml = buildPickupElement(initial.pickup.label, initial.labels.pickup).outerHTML;
    pickupMarker = L.marker([initial.pickup.lat, initial.pickup.lng], {
      icon: L.divIcon({ className: "", html: pickupHtml, iconSize: [150, 52], iconAnchor: [75, 52] }),
      keyboard: false,
    }).addTo(map);
  }

  if (initial.rider) {
    const riderHtml = buildRiderElement(initial.rider.label).wrap.outerHTML;
    riderMarker = L.marker([initial.rider.lat, initial.rider.lng], {
      icon: L.divIcon({
        className: "",
        html: riderHtml,
        iconSize: [160, initial.rider.label ? 64 : 36],
        iconAnchor: [80, initial.rider.label ? 64 : 18],
      }),
      keyboard: false,
    }).addTo(map);
    riderPos = { lat: initial.rider.lat, lng: initial.rider.lng };
  }

  const initPts: [number, number][] = [[initial.hospital.lat, initial.hospital.lng]];
  if (initial.pickup) initPts.push([initial.pickup.lat, initial.pickup.lng]);
  if (initial.rider) initPts.push([initial.rider.lat, initial.rider.lng]);
  if (initial.route && initial.route.length >= 2) initPts.push(...initial.route);
  if (initPts.length > 1) {
    map.fitBounds(L.latLngBounds(initPts), { padding: [48, 48], maxZoom: 15.5 });
    fitDone = true;
  } else {
    map.setView([initial.hospital.lat, initial.hospital.lng], 14.5);
  }

  function update(next: LeafletSyncInput) {
    for (const layer of routeLayers) {
      layer.remove?.();
    }
    routeLayers = [];
    if (next.route && next.route.length >= 2) {
      const halo = L.polyline(next.route, { color: "#ffffff", weight: 10, opacity: 1, lineCap: "round" }).addTo(map);
      const main = L.polyline(next.route, { color: "#0a0d12", weight: 5.5, opacity: 1, lineCap: "round" }).addTo(map);
      routeLayers = [halo, main];
    }

    if (hospitalMarker) {
      hospitalMarker.setLatLng([next.hospital.lat, next.hospital.lng]);
    }

    if (next.pickup) {
      const pickupHtml = buildPickupElement(next.pickup.label, next.labels.pickup).outerHTML;
      if (pickupMarker) {
        pickupMarker.setLatLng([next.pickup.lat, next.pickup.lng]);
      } else {
        pickupMarker = L.marker([next.pickup.lat, next.pickup.lng], {
          icon: L.divIcon({ className: "", html: pickupHtml, iconSize: [150, 52], iconAnchor: [75, 52] }),
          keyboard: false,
        }).addTo(map);
      }
    } else if (pickupMarker) {
      pickupMarker.remove();
      pickupMarker = null;
    }

    if (!next.rider) {
      if (rafId != null) cancelAnimationFrame(rafId);
      riderMarker?.remove();
      riderMarker = null;
      riderPos = null;
    } else if (!riderMarker) {
      const riderHtml = buildRiderElement(next.rider.label).wrap.outerHTML;
      riderMarker = L.marker([next.rider.lat, next.rider.lng], {
        icon: L.divIcon({
          className: "",
          html: riderHtml,
          iconSize: [160, next.rider.label ? 64 : 36],
          iconAnchor: [80, next.rider.label ? 64 : 18],
        }),
        keyboard: false,
      }).addTo(map);
      riderPos = { lat: next.rider.lat, lng: next.rider.lng };
    } else {
      const prev = riderPos ?? { lat: next.rider.lat, lng: next.rider.lng };
      const target = { lat: next.rider.lat, lng: next.rider.lng };
      const bearing = computeBearing(prev.lat, prev.lng, target.lat, target.lng);
      const marker = riderMarker;
      const arrow = marker.getElement()?.querySelector(".vm-pin-arrow") as HTMLElement | null;
      if (arrow && bearing != null) {
        arrow.style.transform = `rotate(${bearing}deg)`;
      }

      if (rafId != null) cancelAnimationFrame(rafId);
      if (prefersReducedMotion() || (prev.lat === target.lat && prev.lng === target.lng)) {
        marker.setLatLng([target.lat, target.lng]);
        riderPos = target;
      } else {
        const started = performance.now();
        const duration = 900;
        const step = (now: number) => {
          const t = Math.min(1, (now - started) / duration);
          const ease = 1 - Math.pow(1 - t, 3);
          const lat = prev.lat + (target.lat - prev.lat) * ease;
          const lng = prev.lng + (target.lng - prev.lng) * ease;
          marker.setLatLng([lat, lng]);
          riderPos = { lat, lng };
          if (t < 1) rafId = requestAnimationFrame(step);
          else rafId = null;
        };
        rafId = requestAnimationFrame(step);
      }
    }

    if (!fitDone) {
      const pts: [number, number][] = [[next.hospital.lat, next.hospital.lng]];
      if (next.pickup) pts.push([next.pickup.lat, next.pickup.lng]);
      if (next.rider) pts.push([next.rider.lat, next.rider.lng]);
      if (next.route && next.route.length >= 2) pts.push(...next.route);
      if (pts.length > 1) {
        map.fitBounds(L.latLngBounds(pts), { padding: [48, 48], maxZoom: 15.5 });
        fitDone = true;
      }
    }
  }

  function destroy() {
    if (rafId != null) cancelAnimationFrame(rafId);
    rafId = null;
    routeLayers = [];
    hospitalMarker = null;
    pickupMarker = null;
    riderMarker = null;
    riderPos = null;
    map.remove();
  }

  return { update, destroy };
}
