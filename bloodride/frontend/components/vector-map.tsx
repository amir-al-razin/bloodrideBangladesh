"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "@/lib/i18n";
import type { LeafletController } from "./leaflet-fallback";
import {
  AttributionControl,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  setWorkerUrl,
  type GeoJSONSource,
  type LngLatLike,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

export type VectorMapHospital = {
  lat: number;
  lng: number;
  name: string;
  bloodGroup?: string;
};

export type VectorMapPoint = {
  lat: number;
  lng: number;
  label?: string;
};

export type VectorMapProps = {
  hospital: VectorMapHospital;
  rider?: VectorMapPoint | null;
  pickup?: VectorMapPoint | null;
  /** Road polyline coordinates in [lat, lng] order. */
  route?: [number, number][] | null;
  hudLeft?: { badge?: string; text: string } | null;
  hudRight?: string | null;
  height?: number;
  ariaLabel?: string;
};

const OPENFREEMAP_STYLE = "https://tiles.openfreemap.org/styles/positron";

function hasWebGLSupport(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2") ||
      canvas.getContext("webgl") ||
      canvas.getContext("experimental-webgl");
    return Boolean(gl);
  } catch {
    return false;
  }
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function computeBearing(fromLat: number, fromLng: number, toLat: number, toLng: number): number | null {
  if (Math.abs(fromLat - toLat) < 1e-6 && Math.abs(fromLng - toLng) < 1e-6) return null;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const lat1 = toRad(fromLat);
  const lat2 = toRad(toLat);
  const dLng = toRad(toLng - fromLng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function routeToGeoJSON(route: [number, number][] | null | undefined): GeoJSON.FeatureCollection | GeoJSON.Feature {
  if (!route || route.length < 2) {
    return { type: "FeatureCollection", features: [] };
  }
  return {
    type: "Feature",
    properties: {},
    geometry: {
      type: "LineString",
      // Convert [lat, lng] prop coordinates to GeoJSON [lng, lat]
      coordinates: route.map(([lat, lng]) => [lng, lat]),
    },
  };
}

function createCrossSvg(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "13");
  svg.setAttribute("height", "13");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M8 2.5v11M2.5 8h11");
  path.setAttribute("stroke", "#ffffff");
  path.setAttribute("stroke-width", "2.6");
  path.setAttribute("stroke-linecap", "round");
  svg.appendChild(path);
  return svg;
}

function createPickupDotSvg(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "11");
  svg.setAttribute("height", "11");
  svg.setAttribute("viewBox", "0 0 12 12");
  svg.setAttribute("aria-hidden", "true");
  const circle = document.createElementNS(ns, "circle");
  circle.setAttribute("cx", "6");
  circle.setAttribute("cy", "6");
  circle.setAttribute("r", "4");
  circle.setAttribute("fill", "#ffffff");
  svg.appendChild(circle);
  return svg;
}

function createNavArrowSvg(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "17");
  svg.setAttribute("height", "17");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "#ffffff");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M12 3L19 20l-7-3.5L5 20 12 3z");
  svg.appendChild(path);
  return svg;
}

function getFitBoundsPadding(width: number) {
  return width < 560
    ? { top: 86, bottom: 52, left: 76, right: 76 }
    : { top: 88, bottom: 52, left: 104, right: 104 };
}

export function buildHospitalElement(name: string, bloodGroup?: string, hospitalWord = "Hospital"): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "vm-pin-wrap";
  wrap.title = name;
  wrap.setAttribute("aria-label", name);

  const label = document.createElement("div");
  label.className = "vm-pin-label";
  if (bloodGroup) {
    const groupSpan = document.createElement("span");
    groupSpan.className = "vm-pin-blood";
    groupSpan.textContent = bloodGroup;
    label.appendChild(groupSpan);
  }
  const nameSpan = document.createElement("span");
  nameSpan.textContent = bloodGroup ? `· ${hospitalWord}` : hospitalWord;
  label.appendChild(nameSpan);

  const dot = document.createElement("div");
  dot.className = "vm-pin-hosp";
  dot.appendChild(createCrossSvg());

  wrap.appendChild(label);
  wrap.appendChild(dot);
  return wrap;
}

export function buildPickupElement(labelText?: string, fallback = "Donor pickup"): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "vm-pin-wrap";

  const label = document.createElement("div");
  label.className = "vm-pin-label light";
  label.textContent = labelText || fallback;

  const dot = document.createElement("div");
  dot.className = "vm-pin-pickup";
  dot.appendChild(createPickupDotSvg());

  wrap.appendChild(label);
  wrap.appendChild(dot);
  return wrap;
}

export function buildRiderElement(labelText?: string): {
  wrap: HTMLElement;
  arrow: HTMLElement;
  labelEl: HTMLElement | null;
} {
  const wrap = document.createElement("div");
  wrap.className = "vm-pin-wrap";

  let labelEl: HTMLElement | null = null;
  if (labelText) {
    labelEl = document.createElement("div");
    labelEl.className = "vm-pin-label light";
    labelEl.textContent = labelText;
    wrap.appendChild(labelEl);
  }

  const puck = document.createElement("div");
  puck.className = "vm-pin-puck";
  const arrow = document.createElement("div");
  arrow.className = "vm-pin-arrow";
  arrow.appendChild(createNavArrowSvg());
  puck.appendChild(arrow);
  wrap.appendChild(puck);

  return { wrap, arrow, labelEl };
}

function applyPureTonalSoraStyle(map: MapLibreMap): void {
  const layers = map.getStyle()?.layers ?? [];
  for (const layer of layers) {
    try {
      if (layer.id.includes("poi")) {
        map.setLayoutProperty(layer.id, "visibility", "none");
      }
      if (layer.type === "symbol" && "layout" in layer && layer.layout && "text-field" in layer.layout) {
        map.setLayoutProperty(layer.id, "text-field", [
          "coalesce",
          ["get", "name:en"],
          ["get", "name:latin"],
          ["get", "name"],
        ]);
      }
      if (layer.type === "background") {
        map.setPaintProperty(layer.id, "background-color", "#f2f4f7");
      }
      if (layer.id.includes("water") && layer.type === "fill") {
        map.setPaintProperty(layer.id, "fill-color", "#d6e2f0");
      }
      if (
        (layer.id.includes("park") || layer.id.includes("landcover") || layer.id.includes("grass")) &&
        layer.type === "fill"
      ) {
        map.setPaintProperty(layer.id, "fill-color", "#e7efe9");
      }
      if (layer.id.includes("building") && layer.type === "fill") {
        map.setPaintProperty(layer.id, "fill-color", "#e5e9f0");
        map.setPaintProperty(layer.id, "fill-opacity", 0.85);
      }
    } catch {
      // Skip non-applicable style properties cleanly
    }
  }
}

function collectBoundsPoints(
  hospital: VectorMapHospital,
  rider?: VectorMapPoint | null,
  pickup?: VectorMapPoint | null,
  route?: [number, number][] | null,
): [number, number][] {
  const pts: [number, number][] = [[hospital.lng, hospital.lat]];
  if (pickup) pts.push([pickup.lng, pickup.lat]);
  if (rider) pts.push([rider.lng, rider.lat]);
  if (route && route.length >= 2) {
    for (const [lat, lng] of route) {
      pts.push([lng, lat]);
    }
  }
  return pts;
}

/** Shared Uber-style MapLibre + OpenFreeMap vector map with graceful Esri Leaflet fallback. */
export default function VectorMap({
  hospital,
  rider = null,
  pickup = null,
  route = null,
  hudLeft = null,
  hudRight = null,
  height = 320,
  ariaLabel,
}: VectorMapProps) {
  // The map canvas is WebGL SDF text: street names stay Latin, but the pins we draw in DOM speak
  // the visitor's language, so "Hospital" and "Donor pickup" are never stranded in English.
  const { lang } = useLang();
  const labels = useMemo(
    () => ({
      hospital: lang === "bn" ? "হাসপাতাল" : "Hospital",
      pickup: lang === "bn" ? "পিকআপ" : "Donor pickup",
      aria: ariaLabel ?? (lang === "bn" ? "রুট ম্যাপ" : "Route map"),
    }),
    [lang, ariaLabel],
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const styleReadyRef = useRef(false);

  const hospitalMarkerRef = useRef<Marker | null>(null);
  const hospitalSigRef = useRef("");
  const pickupMarkerRef = useRef<Marker | null>(null);
  const pickupSigRef = useRef("");
  const riderMarkerRef = useRef<{
    marker: Marker;
    arrow: HTMLElement;
    labelEl: HTMLElement | null;
    labelText?: string;
  } | null>(null);
  const riderPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const riderRafRef = useRef<number | null>(null);
  const boundsFittedMultiRef = useRef(false);

  const leafletControllerRef = useRef<LeafletController | null>(null);

  const [useFallback, setUseFallback] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);

  const latestRef = useRef({ hospital, rider, pickup, route, labels });
  useEffect(() => {
    latestRef.current = { hospital, rider, pickup, route, labels };
  }, [hospital, rider, pickup, route, labels]);

  const routeKey = useMemo(
    () => (route && route.length >= 2 ? route.map(([a, b]) => `${a.toFixed(5)},${b.toFixed(5)}`).join(";") : ""),
    [route],
  );

  // Initialize MapLibre GL once unless WebGL is unavailable or style init fails
  useEffect(() => {
    if (useFallback) return;
    let cancelled = false;
    const initTimer = window.setTimeout(() => {
      if (cancelled || !containerRef.current) return;
      if (!hasWebGLSupport()) {
        setUseFallback(true);
        return;
      }

      const initial = latestRef.current;
      let map: MapLibreMap;
      try {
        setWorkerUrl(`${window.location.origin}/maplibre-worker.mjs`);
        map = new MapLibreMap({
          container: containerRef.current,
          style: OPENFREEMAP_STYLE,
          center: [initial.hospital.lng, initial.hospital.lat],
          zoom: 14.3,
          attributionControl: false,
        });
        map.addControl(new AttributionControl({ compact: true }), "bottom-right");
        const attribEl = containerRef.current.querySelector(".maplibregl-ctrl-attrib");
        if (attribEl) {
          attribEl.classList.remove("maplibregl-compact-show");
          attribEl.removeAttribute("open");
        }
      } catch {
        setUseFallback(true);
        return;
      }

      mapRef.current = map;
      styleReadyRef.current = false;
      boundsFittedMultiRef.current = false;

      map.on("error", () => {
        if (!styleReadyRef.current && !cancelled) {
          setUseFallback(true);
        }
      });

      map.on("style.load", () => {
        if (cancelled) return;
        const cur = latestRef.current;
        applyPureTonalSoraStyle(map);

        map.addSource("route", {
          type: "geojson",
          data: routeToGeoJSON(cur.route),
        });
        map.addLayer({
          id: "route-halo",
          type: "line",
          source: "route",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "#ffffff", "line-width": 10 },
        });
        map.addLayer({
          id: "route-main",
          type: "line",
          source: "route",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "#0a0d12", "line-width": 5.5 },
        });

        // Hospital marker
        const hospEl = buildHospitalElement(cur.hospital.name, cur.hospital.bloodGroup, cur.labels.hospital);
        hospitalSigRef.current = `${cur.hospital.name}|${cur.hospital.bloodGroup ?? ""}|${cur.labels.hospital}`;
        hospitalMarkerRef.current = new Marker({ element: hospEl, anchor: "bottom" })
          .setLngLat([cur.hospital.lng, cur.hospital.lat])
          .addTo(map);

        // Optional pickup marker
        if (cur.pickup) {
          const pEl = buildPickupElement(cur.pickup.label, cur.labels.pickup);
          pickupSigRef.current = cur.pickup.label ?? cur.labels.pickup;
          pickupMarkerRef.current = new Marker({ element: pEl, anchor: "bottom" })
            .setLngLat([cur.pickup.lng, cur.pickup.lat])
            .addTo(map);
        }

        // Optional rider puck
        if (cur.rider) {
          const rBuilt = buildRiderElement(cur.rider.label);
          const marker = new Marker({
            element: rBuilt.wrap,
            anchor: cur.rider.label ? "bottom" : "center",
          })
            .setLngLat([cur.rider.lng, cur.rider.lat])
            .addTo(map);
          riderMarkerRef.current = {
            marker,
            arrow: rBuilt.arrow,
            labelEl: rBuilt.labelEl,
            labelText: cur.rider.label,
          };
          riderPosRef.current = { lat: cur.rider.lat, lng: cur.rider.lng };
        }

        const pts = collectBoundsPoints(cur.hospital, cur.rider, cur.pickup, cur.route);
        if (pts.length > 1) {
          const bounds = new LngLatBounds(pts[0], pts[0]);
          for (const p of pts) bounds.extend(p as LngLatLike);
          const width = containerRef.current?.clientWidth ?? 600;
          map.fitBounds(bounds, {
            padding: getFitBoundsPadding(width),
            maxZoom: 15,
            duration: 0,
          });
          boundsFittedMultiRef.current = true;
        } else {
          map.jumpTo({ center: [cur.hospital.lng, cur.hospital.lat], zoom: 14.5 });
        }

        const collapseAttrib = () => {
          const attribEl = containerRef.current?.querySelector(".maplibregl-ctrl-attrib");
          if (attribEl) {
            attribEl.classList.remove("maplibregl-compact-show");
            attribEl.removeAttribute("open");
          }
        };
        collapseAttrib();
        map.once("idle", collapseAttrib);
        styleReadyRef.current = true;
      });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(initTimer);
      if (riderRafRef.current != null) cancelAnimationFrame(riderRafRef.current);
      riderRafRef.current = null;
      hospitalMarkerRef.current?.remove();
      hospitalMarkerRef.current = null;
      pickupMarkerRef.current?.remove();
      pickupMarkerRef.current = null;
      riderMarkerRef.current?.marker.remove();
      riderMarkerRef.current = null;
      riderPosRef.current = null;
      styleReadyRef.current = false;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [useFallback]);

  // Reactively sync route, markers, and smooth rider animation in MapLibre
  useEffect(() => {
    if (useFallback) return;
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;

    const routeSource = map.getSource("route") as GeoJSONSource | undefined;
    if (routeSource) {
      routeSource.setData(routeToGeoJSON(route));
    }

    // Update hospital marker
    const nextHospSig = `${hospital.name}|${hospital.bloodGroup ?? ""}|${labels.hospital}`;
    if (hospitalMarkerRef.current && hospitalSigRef.current === nextHospSig) {
      hospitalMarkerRef.current.setLngLat([hospital.lng, hospital.lat]);
    } else {
      hospitalMarkerRef.current?.remove();
      hospitalSigRef.current = nextHospSig;
      hospitalMarkerRef.current = new Marker({
        element: buildHospitalElement(hospital.name, hospital.bloodGroup, labels.hospital),
        anchor: "bottom",
      })
        .setLngLat([hospital.lng, hospital.lat])
        .addTo(map);
    }

    // Update pickup marker
    if (pickup) {
      const nextPickupSig = pickup.label ?? labels.pickup;
      if (pickupMarkerRef.current && pickupSigRef.current === nextPickupSig) {
        pickupMarkerRef.current.setLngLat([pickup.lng, pickup.lat]);
      } else {
        pickupMarkerRef.current?.remove();
        pickupSigRef.current = nextPickupSig;
        pickupMarkerRef.current = new Marker({
          element: buildPickupElement(pickup.label, labels.pickup),
          anchor: "bottom",
        })
          .setLngLat([pickup.lng, pickup.lat])
          .addTo(map);
      }
    } else if (pickupMarkerRef.current) {
      pickupMarkerRef.current.remove();
      pickupMarkerRef.current = null;
      pickupSigRef.current = "";
    }

    // Update or smoothly glide rider puck
    if (!rider) {
      if (riderRafRef.current != null) cancelAnimationFrame(riderRafRef.current);
      riderMarkerRef.current?.marker.remove();
      riderMarkerRef.current = null;
      riderPosRef.current = null;
    } else if (!riderMarkerRef.current || riderMarkerRef.current.labelText !== rider.label) {
      if (riderRafRef.current != null) cancelAnimationFrame(riderRafRef.current);
      riderMarkerRef.current?.marker.remove();
      const rBuilt = buildRiderElement(rider.label);
      const marker = new Marker({
        element: rBuilt.wrap,
        anchor: rider.label ? "bottom" : "center",
      })
        .setLngLat([rider.lng, rider.lat])
        .addTo(map);
      riderMarkerRef.current = {
        marker,
        arrow: rBuilt.arrow,
        labelEl: rBuilt.labelEl,
        labelText: rider.label,
      };
      riderPosRef.current = { lat: rider.lat, lng: rider.lng };
    } else {
      const prev = riderPosRef.current ?? { lat: rider.lat, lng: rider.lng };
      const target = { lat: rider.lat, lng: rider.lng };
      const bearing = computeBearing(prev.lat, prev.lng, target.lat, target.lng);
      const holder = riderMarkerRef.current;

      if (bearing != null) {
        holder.arrow.style.transform = `rotate(${bearing}deg)`;
      }

      if (riderRafRef.current != null) cancelAnimationFrame(riderRafRef.current);
      if (prefersReducedMotion() || (prev.lat === target.lat && prev.lng === target.lng)) {
        holder.marker.setLngLat([target.lng, target.lat]);
        riderPosRef.current = target;
      } else {
        const started = performance.now();
        const duration = 900;
        const step = (now: number) => {
          const t = Math.min(1, (now - started) / duration);
          const ease = 1 - Math.pow(1 - t, 3);
          const lat = prev.lat + (target.lat - prev.lat) * ease;
          const lng = prev.lng + (target.lng - prev.lng) * ease;
          holder.marker.setLngLat([lng, lat]);
          riderPosRef.current = { lat, lng };
          if (t < 1) {
            riderRafRef.current = requestAnimationFrame(step);
          } else {
            riderRafRef.current = null;
          }
        };
        riderRafRef.current = requestAnimationFrame(step);
      }
    }

    if (!boundsFittedMultiRef.current) {
      const pts = collectBoundsPoints(hospital, rider, pickup, route);
      if (pts.length > 1) {
        const bounds = new LngLatBounds(pts[0], pts[0]);
        for (const p of pts) bounds.extend(p as LngLatLike);
        const width = containerRef.current?.clientWidth ?? 600;
        map.fitBounds(bounds, {
          padding: getFitBoundsPadding(width),
          maxZoom: 15,
          duration: 500,
        });
        boundsFittedMultiRef.current = true;
      }
    }
  }, [
    useFallback,
    hospital,
    rider,
    pickup,
    route,
    routeKey,
    labels,
  ]);

  // Lazy-loaded non-WebGL Esri Leaflet fallback
  useEffect(() => {
    if (!useFallback) return;
    let cancelled = false;
    import("./leaflet-fallback")
      .then(({ mountLeafletFallback }) => {
        if (cancelled || !containerRef.current) return;
        return mountLeafletFallback(containerRef.current, latestRef.current).then((ctrl) => {
          if (cancelled) {
            ctrl.destroy();
            return;
          }
          leafletControllerRef.current = ctrl;
        });
      })
      .catch(() => {
        if (!cancelled) setFallbackFailed(true);
      });

    return () => {
      cancelled = true;
      leafletControllerRef.current?.destroy();
      leafletControllerRef.current = null;
    };
  }, [useFallback]);

  // Sync updates into Leaflet fallback
  useEffect(() => {
    if (!useFallback) return;
    leafletControllerRef.current?.update({ hospital, rider, pickup, route, labels });
  }, [useFallback, hospital, rider, pickup, route, routeKey, labels]);

  if (fallbackFailed) {
    return (
      <div className="vector-map-wrap" style={{ padding: 18 }}>
        <p className="small" role="status">
          {lang === "bn"
            ? "ম্যাপটি এখন লোড করা যাচ্ছে না। এই পর্দার হাসপাতালের নাম ও রাইডারের তথ্য ব্যবহার করুন।"
            : "The map could not load right now. Use the hospital name and rider details on this screen."}
        </p>
      </div>
    );
  }

  return (
    <div
      className="vector-map-wrap vm-root"
      style={{ height }}
      role="region"
      aria-label={labels.aria || `Map showing ${hospital.name}`}
    >
      <div ref={containerRef} className="vector-map-canvas" />
      {(hudLeft || hudRight) && (
        <div className="vm-hud-top">
          {hudLeft ? (
            <div className="vm-hud-pill">
              {hudLeft.badge ? <span className="vm-hud-eta">{hudLeft.badge}</span> : null}
              <span>{hudLeft.text}</span>
            </div>
          ) : (
            <span />
          )}
          {hudRight ? <div className="vm-hud-white">{hudRight}</div> : null}
        </div>
      )}
    </div>
  );
}
