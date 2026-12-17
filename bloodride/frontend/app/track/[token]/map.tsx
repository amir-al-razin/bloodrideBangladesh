"use client";

import { useMemo } from "react";
import VectorMap from "@/components/vector-map";
import { useLang } from "@/lib/i18n";

// Family-facing live rider map on /track/[token].
// Strictly displays only the hospital pin, cloaked road route (600 m truncated), and rider puck.
// Donor home coordinates and phone numbers are never passed here.

export type TrackMapProps = {
  riderLat: number | null;
  riderLng: number | null;
  hospitalLat: number;
  hospitalLng: number;
  hospitalName?: string;
  bloodGroup?: string;
  routeMinutes?: number | null;
  label?: string;
  route: { coordinates: [number, number][] } | null;
};

export default function Map({
  riderLat,
  riderLng,
  hospitalLat,
  hospitalLng,
  hospitalName = "Hospital Blood Bank",
  bloodGroup,
  routeMinutes = null,
  label,
  route,
}: TrackMapProps) {
  const { tx } = useLang();
  // Backend GeoJSON returns [lng, lat]; VectorMap expects [lat, lng]
  const routeLatLng = useMemo<[number, number][] | null>(() => {
    if (!route?.coordinates || route.coordinates.length < 2) return null;
    return route.coordinates.map(([lng, lat]) => [lat, lng]);
  }, [route]);

  const hospital = useMemo(
    () => ({
      lat: hospitalLat,
      lng: hospitalLng,
      name: hospitalName === "Hospital Blood Bank" ? tx("Hospital Blood Bank", "হাসপাতাল ব্লাড ব্যাংক") : hospitalName,
      bloodGroup,
    }),
    [hospitalLat, hospitalLng, hospitalName, bloodGroup, tx],
  );

  const rider = useMemo(
    () => (riderLat != null && riderLng != null ? { lat: riderLat, lng: riderLng, label: label ?? tx("Your rider", "আপনার রাইডার") } : null),
    [riderLat, riderLng, label, tx],
  );

  const hudLeft = useMemo(
    () => ({
      badge: routeMinutes ? tx(`About ${routeMinutes} min`, `প্রায় ${routeMinutes} মিনিট`) : tx("Live", "লাইভ"),
      text: hospital.name,
    }),
    [routeMinutes, hospital.name, tx],
  );

  const hudRight = routeLatLng ? tx("Cloaked rider route", "সুরক্ষিত রাইডার রুট") : tx("Privacy zone active", "গোপনীয়তা অঞ্চল চালু");

  return (
    <VectorMap
      hospital={hospital}
      rider={rider}
      route={routeLatLng}
      hudLeft={hudLeft}
      hudRight={hudRight}
      height={320}
      ariaLabel={tx(`Live cloaked rider route to ${hospitalName}`, `${hospitalName} পর্যন্ত সুরক্ষিত রাইডার রুট`)}
    />
  );
}
