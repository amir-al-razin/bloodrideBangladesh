"use client";

import { useState } from "react";
import { COMPONENTS, GROUPS, post, when, type Me, type StockEntry } from "@/lib/api";
import { componentLabelLang, errorText, useLang } from "@/lib/i18n";

type Props = {
  me: Me;
  stock: StockEntry[];
  onReload: () => Promise<void>;
  onStatus: (message: string, error: string) => void;
};

export default function StockTab({ me, stock, onReload, onStatus }: Props) {
  const { lang, tx } = useLang();
  const cLabel = (value: string | null | undefined) => componentLabelLang(value, lang);

  const [stockComponent, setStockComponent] = useState<string>("whole_blood");
  const [stockGroup, setStockGroup] = useState<string>("O+");
  const [stockUnits, setStockUnits] = useState<string>("0");
  const [stockHospitalId, setStockHospitalId] = useState<string>("");
  const [stockFilter, setStockFilter] = useState<string>("all");
  const [savingStock, setSavingStock] = useState(false);

  async function saveStock(e: React.FormEvent) {
    e.preventDefault();
    setSavingStock(true);
    onStatus("", "");
    try {
      await post("/api/staff/stock", {
        component: stockComponent,
        blood_group: stockGroup,
        units_available: Number(stockUnits),
        ...(me.account_type === "admin" && stockHospitalId ? { hospital_id: Number(stockHospitalId) } : {}),
      });
      onStatus(
        tx(
          `Updated ${stockGroup} ${cLabel(stockComponent)} shelf stock to ${stockUnits} units.`,
          `${stockGroup} ${cLabel(stockComponent)} শেলফ স্টক ${stockUnits} ইউনিটে আপডেট হয়েছে।`,
        ),
        "",
      );
      await onReload();
    } catch (err) {
      onStatus("", errorText(err, lang));
    } finally {
      setSavingStock(false);
    }
  }

  async function adjustStock(entry: StockEntry, delta: number) {
    const nextUnits = Math.max(0, Math.min(500, (entry.units_available || 0) + delta));
    setSavingStock(true);
    onStatus("", "");
    try {
      await post("/api/staff/stock", {
        component: entry.component,
        blood_group: entry.blood_group,
        units_available: nextUnits,
        ...(entry.hospital_id ? { hospital_id: entry.hospital_id } : {}),
      });
      onStatus(
        tx(
          `Updated ${entry.blood_group} ${cLabel(entry.component)} shelf stock to ${nextUnits} units.`,
          `${entry.blood_group} ${cLabel(entry.component)} শেলফ স্টক ${nextUnits} ইউনিটে আপডেট হয়েছে।`,
        ),
        "",
      );
      await onReload();
    } catch (err) {
      onStatus("", errorText(err, lang));
    } finally {
      setSavingStock(false);
    }
  }

  const visibleStock = stock.filter((s) => stockFilter === "all" || s.component === stockFilter);

  return (
    <section className="stack">
      <div className="card">
        <h2>{tx("Update Shelf Stock", "ব্লাড ব্যাংক স্টক আপডেট")}</h2>
        <p className="small" style={{ marginTop: 4 }}>
          {tx(
            "Live units on the blood bank shelf. Requests with matching stock can be fulfilled immediately.",
            "ব্লাড ব্যাংকের শেলফে এখন যে ইউনিট আছে। মিলে গেলে আবেদন সঙ্গে সঙ্গেই পূরণ করা যায়।",
          )}
        </p>
        <form className="row" style={{ marginTop: 14, alignItems: "flex-end" }} onSubmit={saveStock}>
          <label className="field" style={{ marginTop: 0, flex: "1 1 160px" }}>
            <span>{tx("Component", "উপাদান")}</span>
            <select className="input" value={stockComponent} onChange={(e) => setStockComponent(e.target.value)}>
              {COMPONENTS.map((c) => <option key={c.value} value={c.value}>{cLabel(c.value)}</option>)}
            </select>
          </label>
          <label className="field" style={{ marginTop: 0, flex: "1 1 120px" }}>
            <span>{tx("Blood group", "রক্তের গ্রুপ")}</span>
            <select className="input" value={stockGroup} onChange={(e) => setStockGroup(e.target.value)}>
              {GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </label>
          <label className="field" style={{ marginTop: 0, flex: "1 1 110px" }}>
            <span>{tx("Units", "ইউনিট")}</span>
            <input
              className="input tabular"
              type="number"
              min={0}
              max={500}
              required
              value={stockUnits}
              onChange={(e) => setStockUnits(e.target.value)}
            />
          </label>
          {me.account_type === "admin" && (
            <label className="field" style={{ marginTop: 0, flex: "1 1 120px" }}>
              <span>{tx("Hospital ID", "হাসপাতাল আইডি")}</span>
              <input
                className="input tabular"
                type="number"
                placeholder={tx("Optional", "ঐচ্ছিক")}
                value={stockHospitalId}
                onChange={(e) => setStockHospitalId(e.target.value)}
              />
            </label>
          )}
          <button type="submit" className="btn" disabled={savingStock}>
            {savingStock ? tx("Saving...", "সংরক্ষণ হচ্ছে...") : tx("Update stock", "স্টক আপডেট করুন")}
          </button>
        </form>
      </div>

      <div className="card">
        <div className="spread">
          <h3>{tx("Current shelf inventory", "বর্তমান শেলফ ইনভেন্টরি")}</h3>
          <select
            className="input"
            aria-label={tx("Filter shelf inventory by component", "উপাদান অনুযায়ী স্টক ছাঁকুন")}
            style={{ width: "auto", minWidth: 180 }}
            value={stockFilter}
            onChange={(e) => setStockFilter(e.target.value)}
          >
            <option value="all">{tx("All components", "সব উপাদান")}</option>
            {COMPONENTS.map((c) => <option key={c.value} value={c.value}>{cLabel(c.value)}</option>)}
          </select>
        </div>
        {visibleStock.length === 0 ? (
          <p className="small" style={{ marginTop: 12 }}>
            {tx("No shelf stock recorded for this filter yet.", "এই ছাঁকনিতে এখনো কোনো স্টক নথিভুক্ত হয়নি।")}
          </p>
        ) : (
          <ul className="divider-list" style={{ marginTop: 14 }}>
            {visibleStock.map((s) => (
              <li key={`${s.hospital_id ?? 0}-${s.component}-${s.blood_group}`} className="spread">
                <span>
                  <b>{s.blood_group} - {cLabel(s.component)}</b>
                  <span className="small" style={{ display: "block" }}>
                    {s.hospital ? `${s.hospital} - ` : ""}{tx("Updated", "আপডেট")} {when(s.updated_at, lang)}
                  </span>
                </span>
                <div className="row" style={{ gap: 10 }}>
                  <span className={`stock-chip ${s.units_available > 2 ? "available" : s.units_available > 0 ? "low" : "empty"}`}>
                    {s.units_available} {tx(s.units_available === 1 ? "unit" : "units", "ইউনিট")}
                  </span>
                  <div className="stepper">
                    <button
                      type="button"
                      className="stepper-btn"
                      aria-label={tx(`Decrease ${s.blood_group} ${cLabel(s.component)} units`, `${s.blood_group} ${cLabel(s.component)} ইউনিট কমান`)}
                      disabled={savingStock || s.units_available <= 0}
                      onClick={() => adjustStock(s, -1)}
                    >
                      -
                    </button>
                    <span className="stepper-val">{s.units_available}</span>
                    <button
                      type="button"
                      className="stepper-btn"
                      aria-label={tx(`Increase ${s.blood_group} ${cLabel(s.component)} units`, `${s.blood_group} ${cLabel(s.component)} ইউনিট বাড়ান`)}
                      disabled={savingStock || s.units_available >= 500}
                      onClick={() => adjustStock(s, 1)}
                    >
                      +
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
