"use client";

import { useLang } from "@/lib/i18n";

type Tag = "h1" | "h2" | "p" | "span";

/**
 * One line of page-level copy in both languages. Server pages keep their metadata export and
 * drop this in where the heading or lead paragraph used to be static English.
 */
export default function Bilingual({
  en,
  bn,
  as = "span",
  className,
}: {
  en: string;
  bn: string;
  as?: Tag;
  className?: string;
}) {
  const { tx } = useLang();
  const Tag = as;
  return <Tag className={className}>{tx(en, bn)}</Tag>;
}
