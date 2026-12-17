"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import SignIn from "@/components/sign-in";
import { del, get, getMe, post, when, type LeaderInviteResponse, type Me } from "@/lib/api";
import { enumLabel, useLang, errorText } from "@/lib/i18n";

// The circle leader's console.
// The view this reads has no join to health_verdict, so there is nothing here to leak.

type Counts = { members: number; available: number; not_donors: number };
type Member = { user_id: number; name: string; is_available: boolean | null; invites_joined: number };
type Invite = { code: string; kind: string; uses_left: number | null; expires_at: string | null };
type Circle = {
  circle: { community_id: number; name: string; kind: string; join_policy: string; email_domain: string | null };
  counts: Counts;
  members: Member[];
  invites: Invite[];
};

export default function LeaderView() {
  const { lang, tx } = useLang();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [data, setData] = useState<Circle | null>(null);
  const [circles, setCircles] = useState<{ community_id: number; name: string; kind: string }[]>([]);
  const [picked, setPicked] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [genBusy, setGenBusy] = useState<"member" | "family" | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  // 502 members used to render as 502 cards: a 38,650px wall with no way to find one person
  // (audit 10C P1-5). Search first, then 50 at a time.
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(50);
  const [revoking, setRevoking] = useState<string | null>(null);

  const loadMe = useCallback(() => { getMe().then(setMe).catch(() => setMe(null)); }, []);
  const load = useCallback(() => {
    get<Circle>(`/api/leader/circle${picked ? `?community_id=${picked}` : ""}`)
      .then((d) => { setData(d); setError(""); })
      .catch((e) => setError(errorText(e, lang)));
  }, [picked, lang]);

  useEffect(loadMe, [loadMe]);
  useEffect(() => {
    if (me && (me.account_type === "leader" || me.account_type === "admin")) load();
    if (me?.account_type === "admin") {
      get<{ community_id: number; name: string; kind: string }[]>("/api/leader/circles")
        .then((cs) => { setCircles(cs); setPicked((p) => p ?? cs[0]?.community_id ?? null); })
        .catch(() => {});
    }
  }, [me, load]);

  async function generateInvite(kind: "member" | "family") {
    if (!data) return;
    setGenBusy(kind);
    setError("");
    setNote("");
    try {
      const res = await post<LeaderInviteResponse>("/api/leader/invites", {
        kind,
        uses: kind === "family" ? 3 : 10,
        days: 30,
        ...(me?.account_type === "admin" ? { community_id: data.circle.community_id } : {}),
      });
      setNote(
        tx(
          `Created ${kind} code ${res.code} (${res.uses} uses, valid ${res.days} days).`,
          `${kind === "family" ? "পারিবারিক" : "সদস্য"} কোড ${res.code} তৈরি হয়েছে (${res.uses} বার ব্যবহার, ${res.days} দিন বৈধ)।`,
        ),
      );
      load();
    } catch (e) {
      setError(errorText(e, lang));
    } finally {
      setGenBusy(null);
    }
  }

  /**
   * Copy a code, and say so. `navigator.clipboard` only exists on a secure origin, so a demo on a
   * plain-HTTP LAN address silently did nothing (audit 10B P3-13). The old `execCommand` path still
   * works there, and the button itself carries the feedback.
   */
  async function copyCode(code: string) {
    let ok = false;
    try {
      await navigator.clipboard.writeText(code);
      ok = true;
    } catch {
      ok = legacyCopy(code);
    }
    setCopiedCode(ok ? code : null);
    if (ok) {
      setNote(tx(`Copied ${code}. Paste it where you need it.`, `${code} কপি হয়েছে। যেখানে দরকার সেখানে পেস্ট করুন।`));
    } else {
      setError(tx("Could not copy. Select the code and copy it by hand.", "কপি করা গেল না। কোডটি বেছে নিয়ে হাতে কপি করুন।"));
    }
    setTimeout(() => setCopiedCode((c) => (c === code ? null : c)), 2000);
  }

  function legacyCopy(text: string): boolean {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }

  async function revoke(code: string) {
    if (
      !confirm(
        tx(
          `Revoke invite ${code}? Anyone holding it can no longer join with it.`,
          `ইনভাইট ${code} বাতিল করবেন? এই কোড নিয়ে আর কেউ যোগ দিতে পারবেন না।`,
        ),
      )
    ) {
      return;
    }
    setRevoking(code);
    setError("");
    setNote("");
    try {
      await del(`/api/leader/invites/${code}`);
      setNote(tx(`Invite ${code} revoked.`, `ইনভাইট ${code} বাতিল হয়েছে।`));
      load();
    } catch (e) {
      setError(errorText(e, lang));
    } finally {
      setRevoking(null);
    }
  }

  const filteredMembers = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = data?.members ?? [];
    return q ? rows.filter((m) => m.name.toLowerCase().includes(q)) : rows;
  }, [data, query]);

  async function remove(name: string, userId: number) {
    if (
      !confirm(
        tx(
          `Remove ${name} from your circle? They keep their account, they just stop being part of this circle.`,
          `${name}-কে আপনার সার্কেল থেকে সরাবেন? তাঁর অ্যাকাউন্ট থাকবে, শুধু আর এই সার্কেলের অংশ থাকবেন না।`,
        ),
      )
    ) {
      return;
    }
    try {
      await del(`/api/leader/members/${userId}`);
      load();
    } catch (e) {
      setError(errorText(e, lang));
    }
  }

  if (me === undefined) {
    return (
      <div className="stack" role="status" aria-live="polite" style={{ marginTop: 24, minHeight: "56vh" }}>
        <span className="sr-only">{tx("Loading your circle", "আপনার সার্কেল লোড হচ্ছে")}</span>
        <div className="skeleton" style={{ height: 168 }} aria-hidden="true" />
        <div className="skeleton" style={{ height: 96 }} aria-hidden="true" />
        <div className="skeleton" style={{ height: 220 }} aria-hidden="true" />
      </div>
    );
  }
  if (!me || (me.account_type !== "leader" && me.account_type !== "admin")) {
    return (
      <div className="card" style={{ maxWidth: 440, marginTop: 28 }}>
        <h2>{tx("Leader sign in", "লিডার সাইন ইন")}</h2>
        <p className="small">
          {tx("Circle leaders vouch for members and remove them. If you are a donor, your page is ", "সার্কেল লিডাররা সদস্যদের জামিন হন ও সরাতে পারেন। আপনি ডোনার হলে আপনার পেজ ")}
          <Link href="/donor">{tx("here", "এখানে")}</Link>.
        </p>
        <SignIn
          onDone={loadMe}
          hint={tx("Demo: 01750000001 (IUT circle) - password bloodride123", "ডেমো: 01750000001 (IUT সার্কেল) - পাসওয়ার্ড bloodride123")}
        />
      </div>
    );
  }
  if (error && !data) {
    return (
      <div className="card">
        <p className="error">{error}</p>
        {me.account_type === "admin" && (
          <p className="small">
            {tx(
              "You are an admin. Pick a circle below, or sign out and sign in as a leader: 01750000001.",
              "আপনি অ্যাডমিন। নিচে একটি সার্কেল বেছে নিন, অথবা সাইন আউট করে লিডার হিসাবে সাইন ইন করুন: 01750000001।",
            )}
          </p>
        )}
      </div>
    );
  }
  if (!data) {
    return (
      <div className="stack" role="status" aria-live="polite" style={{ marginTop: 24, minHeight: "56vh" }}>
        <span className="sr-only">{tx("Loading your circle", "আপনার সার্কেল লোড হচ্ছে")}</span>
        <div className="skeleton" style={{ height: 168 }} aria-hidden="true" />
        <div className="skeleton" style={{ height: 96 }} aria-hidden="true" />
        <div className="skeleton" style={{ height: 220 }} aria-hidden="true" />
      </div>
    );
  }

  return (
    <>
      {me.account_type === "admin" && circles.length > 0 && (
        <label className="field" style={{ marginTop: 16 }}>
          <span>{tx("Circle (team view)", "সার্কেল (টিম ভিউ)")}</span>
          <select className="input" value={picked ?? ""} onChange={(e) => setPicked(Number(e.target.value))}>
            {circles.map((c) => (
              <option key={c.community_id} value={c.community_id}>
                {c.name} ({enumLabel("community_kind", c.kind, lang)})
              </option>
            ))}
          </select>
        </label>
      )}

      <section className="dark-card stack" style={{ marginTop: 20 }}>
        <div className="spread" style={{ alignItems: "flex-start" }}>
          <div>
            <h2>{data.circle.name}</h2>
            <span className="small" style={{ display: "block", marginTop: 4 }}>
              {enumLabel("community_kind", data.circle.kind, lang)} - {tx("joining by", "যোগ দেওয়ার ধরন")}{" "}
              {enumLabel("join_policy", data.circle.join_policy, lang)}
              {data.circle.email_domain ? ` (${data.circle.email_domain})` : ""}
            </span>
            <span className="small" style={{ display: "block" }}>
              {tx(`Signed in as ${me.full_name}`, `সাইন ইন: ${me.full_name}`)}
            </span>
          </div>
          <button type="button" className="btn ghost sm" onClick={async () => { await post("/api/auth/logout"); setMe(null); }}>
            {tx("Sign out", "সাইন আউট")}
          </button>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
            gap: 16,
            paddingTop: 16,
            borderTop: "1px solid rgba(255, 255, 255, 0.14)",
          }}
        >
          <div>
            <span className="small" style={{ display: "block" }}>{tx("Members", "সদস্য")}</span>
            <span className="kpi-value" style={{ color: "#ffffff" }}>{data.counts.members}</span>
          </div>
          <div>
            <span className="small" style={{ display: "block" }}>{tx("Available today", "আজ প্রস্তুত")}</span>
            <span className="kpi-value" style={{ color: "#6ee7b7" }}>{data.counts.available}</span>
          </div>
          <div>
            <span className="small" style={{ display: "block" }}>{tx("Leaders & helpers", "লিডার ও সহায়ক")}</span>
            <span className="kpi-value" style={{ color: "#ffffff" }}>{data.counts.not_donors}</span>
          </div>
        </div>
      </section>

      {note && <p className="notice ok" style={{ marginTop: 16 }} role="status">{note}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      <div className="spread" style={{ marginTop: 30 }}>
        <div>
          <h2>{tx("Invite codes", "ইনভাইট কোড")}</h2>
          <p className="small">
            {tx(
              "Give a member code to someone you vouch for. Give a family code for Round-0 circle priority.",
              "যাকে জামিন দেবেন তাঁকে সদস্য কোড দিন। রাউন্ড ০ সার্কেল অগ্রাধিকারের জন্য পারিবারিক কোড দিন।",
            )}
          </p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button
            type="button"
            className="btn sm"
            disabled={genBusy !== null}
            onClick={() => generateInvite("member")}
          >
            {genBusy === "member" ? tx("Creating...", "তৈরি হচ্ছে...") : tx("+ Member code", "+ সদস্য কোড")}
          </button>
          <button
            type="button"
            className="btn red sm"
            disabled={genBusy !== null}
            onClick={() => generateInvite("family")}
          >
            {genBusy === "family" ? tx("Creating...", "তৈরি হচ্ছে...") : tx("+ Family code", "+ পারিবারিক কোড")}
          </button>
        </div>
      </div>

      <ul className="list card" style={{ marginTop: 12 }}>
        {data.invites.length === 0 && (
          <li className="small">{tx("No active invite codes yet. Generate one above.", "এখনো কোনো সক্রিয় ইনভাইট কোড নেই। উপরে একটি তৈরি করুন।")}</li>
        )}
        {data.invites.map((i) => (
          <li key={i.code}>
            <span>
              <b className="tabular" style={{ fontSize: "1.05rem", letterSpacing: "0.04em" }}>{i.code}</b>
              <span className="small" style={{ display: "block" }}>
                {i.kind === "family"
                  ? tx("Family Round-0 request code", "পারিবারিক রাউন্ড ০ আবেদন কোড")
                  : tx("Member join code", "সদস্য যোগ দেওয়ার কোড")}
                {i.expires_at ? ` - ${tx("expires", "মেয়াদ শেষ")} ${when(i.expires_at, lang, { withYear: true })}` : ""}
              </span>
            </span>
            <span className="row" style={{ gap: 8 }}>
              <span className="pill-badge tabular">
                {i.uses_left === null
                  ? tx("unlimited", "সীমাহীন")
                  : tx(`${i.uses_left} uses left`, `${i.uses_left} বার ব্যবহার বাকি`)}
              </span>
              <button
                type="button"
                className="btn ghost sm"
                disabled={revoking === i.code}
                onClick={() => revoke(i.code)}
              >
                {revoking === i.code ? tx("Revoking...", "বাতিল হচ্ছে...") : tx("Revoke", "বাতিল করুন")}
              </button>
              <button type="button" className="btn ghost sm" onClick={() => copyCode(i.code)}>
                {copiedCode === i.code ? tx("Copied", "কপি হয়েছে") : tx("Copy", "কপি")}
              </button>
            </span>
          </li>
        ))}
      </ul>

      <h2 style={{ marginTop: 30 }}>{tx("Members", "সদস্য")}</h2>
      <p className="small">
        {tx("Availability only. There is deliberately no health information on this page.", "শুধু প্রস্তুতির তথ্য। এই পেজে ইচ্ছাকৃতভাবেই কোনো স্বাস্থ্য তথ্য নেই।")}
      </p>
      <label className="field" style={{ marginTop: 12 }}>
        <span className="sr-only">{tx("Search members", "সদস্য খুঁজুন")}</span>
        <input
          className="input"
          type="search"
          value={query}
          placeholder={tx("Search members by name", "নাম দিয়ে সদস্য খুঁজুন")}
          aria-describedby="leader-member-count"
          onChange={(e) => {
            setQuery(e.target.value);
            setShown(50);
          }}
        />
      </label>
      <p className="small" id="leader-member-count" aria-live="polite">
        {query
          ? tx(
              `${filteredMembers.length} of ${data.members.length} members match "${query}".`,
              `${data.members.length} জনের মধ্যে ${filteredMembers.length} জন "${query}" নামে মিলেছেন।`,
            )
          : tx(
              `Showing ${Math.min(shown, filteredMembers.length)} of ${filteredMembers.length} members.`,
              `${filteredMembers.length} জনের মধ্যে ${Math.min(shown, filteredMembers.length)} জন দেখানো হচ্ছে।`,
            )}
      </p>
      {filteredMembers.length === 0 && (
        <p className="card soft small">{tx("No member matches that name.", "এই নামে কোনো সদস্য নেই।")}</p>
      )}
      <ul className="list card" style={{ marginTop: 12 }}>
        {filteredMembers.slice(0, shown).map((m) => (
          <li key={m.user_id}>
            <span>
              <b>{m.name}</b>
              <span className="small tabular" style={{ display: "block" }}>
                {tx(`${m.invites_joined} invited`, `${m.invites_joined} জনকে আমন্ত্রণ`)}
              </span>
            </span>
            <span className="row">
              {m.is_available === null
                ? <span className="pill-badge">{tx("helper", "সহায়ক")}</span>
                : m.is_available
                  ? <span className="pill-badge emerald">{tx("available", "প্রস্তুত")}</span>
                  : <span className="pill-badge">{tx("paused", "বিরতিতে")}</span>}
              <button type="button" className="btn ghost sm" onClick={() => remove(m.name, m.user_id)}>
                {tx("Remove", "সরান")}
              </button>
            </span>
          </li>
        ))}
      </ul>
      {filteredMembers.length > shown && (
        <div className="row" style={{ marginTop: 12 }}>
          <button type="button" className="btn ghost sm" onClick={() => setShown((n) => n + 50)}>
            {tx(`Load more (${filteredMembers.length - shown} left)`, `আরও দেখুন (${filteredMembers.length - shown} জন বাকি)`)}
          </button>
        </div>
      )}
    </>
  );
}
