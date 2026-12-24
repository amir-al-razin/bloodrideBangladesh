export type RoleId = "family" | "donor" | "rider" | "staff" | "ops" | "leader";

export type BilingualText = {
  en: string;
  bn: string;
};

export type RoleMeta = {
  id: RoleId;
  label: BilingualText;
  shortLabel: BilingualText;
  href: string;
  tagline: BilingualText;
};

export type JourneyStep = {
  index: number;
  id: string;
  label: BilingualText;
  title: BilingualText;
  summary: BilingualText;
  actors: RoleId[];
  radiusKm?: number;
  codeLabel?: BilingualText;
  durationHint?: BilingualText;
};

export type HeroStat = {
  value: string;
  label: BilingualText;
  tone: "crimson" | "ink" | "emerald" | "cobalt";
};
