"use client";

import { useEffect, useMemo, useState } from "react";
import VectorMap from "@/components/vector-map";
import { useLang } from "@/lib/i18n";

// Uber/Pathao-style vector map for the active rider trip cockpit.
// Shows hospital pin, rider puck, and (strictly while en_route before pickup) donor pickup pin.

export type RiderMapProps = {
  hospitalLat: number;
  hospitalLng: number;
  hospitalName: string;
  bloodGroup?: string;
  riderLat: number | null;
  riderLng: number | null;
  donorLat: number | null;
  donorLng: number | null;
  status?: string;
  pickupAt?: string | null;
  pickupLabel?: string;
  fareBdt?: number | null;
  estKm?: string | null;
  estMin?: number | null;
};

function toCoord(v: number | string | null | undefined): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

export default function RiderMap({
  hospitalLat,
  hospitalLng,
  hospitalName,
  bloodGroup,
  riderLat,
  riderLng,
  donorLat,
  donorLng,
  status = "en_route",
  pickupAt = null,
  pickupLabel,
  fareBdt = null,
  estKm = null,
  estMin = null,
}: RiderMapProps) {
  const { tx } = useLang();
  const hLat = toCoord(hospitalLat) ?? 0;
  const hLng = toCoord(hospitalLng) ?? 0;
  const rLat = toCoord(riderLat);
  const rLng = toCoord(riderLng);
  const dLat = toCoord(donorLat);
  const dLng = toCoord(donorLng);
  const showPickup = status === "en_route" && !pickupAt && dLat != null && dLng != null;

  const legEndpoints = useMemo<{ from: [number, number]; to: [number, number] } | null>(() => {
    if (showPickup && dLat != null && dLng != null) {
      if (rLat != null && rLng != null) {
        return { from: [rLat, rLng], to: [dLat, dLng] };
      }
      return { from: [dLat, dLng], to: [hLat, hLng] };
    }
    if (rLat != null && rLng != null) {
      return { from: [rLat, rLng], to: [hLat, hLng] };
    }
    return null;
  }, [showPickup, dLat, dLng, rLat, rLng, hLat, hLng]);

  const legKey = legEndpoints
    ? `${legEndpoints.from[0].toFixed(4)},${legEndpoints.from[1].toFixed(4)}->${legEndpoints.to[0].toFixed(4)},${legEndpoints.to[1].toFixed(4)}`
    : "";

  const [osrmState, setOsrmState] = useState<{ key: string; coords: [number, number][] } | null>(null);

  useEffect(() => {
    if (!legEndpoints || !legKey) return;
    const controller = new AbortController();
    const [fromLat, fromLng] = legEndpoints.from;
    const [toLat, toLng] = legEndpoints.to;
    const url = `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`;

    fetch(url, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { routes?: { geometry?: { coordinates?: [number, number][] } }[] } | null) => {
        const coords = data?.routes?.[0]?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length >= 2) {
          setOsrmState({
            key: legKey,
            coords: coords.map(([lng, lat]) => [lat, lng]),
          });
        }
      })
      .catch(() => {
        // Direct polyline fallback stays active when OSRM is unreachable
      });

    return () => controller.abort();
  }, [legKey, legEndpoints]);

  const route = useMemo<[number, number][] | null>(() => {
    if (!legEndpoints) return null;
    if (osrmState && osrmState.key === legKey) return osrmState.coords;
    return [legEndpoints.from, legEndpoints.to];
  }, [legEndpoints, osrmState, legKey]);

  const hospital = useMemo(
    () => ({
      lat: hLat,
      lng: hLng,
      name: hospitalName,
      bloodGroup,
    }),
    [hLat, hLng, hospitalName, bloodGroup],
  );

  const pickup = useMemo(
    () =>
      showPickup && dLat != null && dLng != null
        ? {
            lat: dLat,
            lng: dLng,
            label: pickupLabel ? tx(`Pickup: ${pickupLabel}`, `পিকআপ: ${pickupLabel}`) : tx("Donor pickup", "ডোনার পিকআপ"),
          }
        : null,
    [showPickup, dLat, dLng, pickupLabel, tx],
  );

  const rider = useMemo(
    () => (rLat != null && rLng != null ? { lat: rLat, lng: rLng, label: tx("You", "আপনি") } : null),
    [rLat, rLng, tx],
  );

  const hudLeft = useMemo(() => {
    if (showPickup) {
      return {
        badge: estMin ? tx(`${estMin} min`, `${estMin} মিনিট`) : tx("Pickup", "পিকআপ"),
        text: pickupLabel ? tx(`Pickup: ${pickupLabel}`, `পিকআপ: ${pickupLabel}`) : tx("Donor pickup", "ডোনার পিকআপ"),
      };
    }
    if (status === "en_route" && pickupAt) {
      return {
        badge: estMin ? tx(`${estMin} min`, `${estMin} মিনিট`) : tx("To hospital", "হাসপাতালে"),
        text: hospitalName,
      };
    }
    if (status === "at_hospital") {
      return { badge: tx("Counter", "কাউন্টার"), text: hospitalName };
    }
    if (status === "resting") {
      return { badge: tx("Resting", "বিশ্রাম"), text: hospitalName };
    }
    if (status === "returning") {
      return { badge: tx("Return", "ফেরা"), text: tx("Taking donor home", "ডোনারকে বাসায় পৌঁছে দিচ্ছেন") };
    }
    return { badge: tx("Active", "সক্রিয়"), text: hospitalName };
  }, [showPickup, status, pickupAt, estMin, pickupLabel, hospitalName, tx]);

  const hudRight = useMemo(() => {
    if (fareBdt != null) return `Tk ${fareBdt} + Tk ${fareBdt}`;
    if (estKm) return `${estKm} km`;
    return null;
  }, [fareBdt, estKm]);

  return (
    <VectorMap
      hospital={hospital}
      rider={rider}
      pickup={pickup}
      route={route}
      hudLeft={hudLeft}
      hudRight={hudRight}
      // 240, not 280: on a 390x960 phone the cockpit has to show the map, the three ride
      // actions and the dark pickup PinPad on one screen. At 280 the PinPad fell below the
      // fold, and the half that showed was under the sticky header.
      height={240}
      ariaLabel={tx(`Live trip map for ${hospitalName}`, `${hospitalName}-এর লাইভ ট্রিপ ম্যাপ`)}
    />
  );
}
