"use client";

import { useState } from "react";
import { setDaily } from "./tracker/actions";
import { SaveNote, type SaveState } from "./tracker/TrackerBits";

type Row = { key: string; label: string };

/** Today's lead generation, one tap at a time. Same numbers as the daily grid in the CEO tracker. */
export function TouchPoints({ day, outreach, funnel, initial, goal = 15, onChange }: {
  day: string;
  /** Tells the page a count changed, so the daily grid below shows it too. */
  onChange?: (key: string, value: number) => void;
  outreach: Row[];
  funnel: Row[];
  initial: Record<string, number>;
  goal?: number;
}) {
  const [values, setValues] = useState(initial);
  const [state, setState] = useState<SaveState>("idle");
  const bump = async (key: string, by: number) => {
    const next = Math.max(0, (values[key] ?? 0) + by);
    if (next === (values[key] ?? 0)) return;
    setValues((v) => ({ ...v, [key]: next }));
    onChange?.(key, next);
    setState("saving");
    const r = await setDaily(day, key, next).catch(() => ({ error: "x" }));
    if (r.error) {
      setValues((v) => ({ ...v, [key]: (v[key] ?? 0) - by }));
      onChange?.(key, next - by);
    }
    setState(r.error ? "error" : "saved");
  };
  const touches = outreach.reduce((n, r) => n + (values[r.key] ?? 0), 0);
  const dayLabel = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" });

  const counters = (rows: Row[]) => (
    <div className="tp-counters">
      {rows.map((r) => (
        <div key={r.key} className="tp-counter">
          <span>{r.label}</span>
          <span className="tp-step">
            <button type="button" aria-label={`One less ${r.label}`} disabled={!values[r.key]} onClick={() => bump(r.key, -1)}>−</button>
            <b aria-live="polite">{values[r.key] ?? 0}</b>
            <button type="button" aria-label={`One more ${r.label}`} onClick={() => bump(r.key, 1)}>+</button>
          </span>
        </div>
      ))}
    </div>
  );

  return (
    <section className="panel" aria-labelledby="h-touch">
      <div className="sec-head">
        <h2 id="h-touch">Today&apos;s touch points</h2>
        <span className="row" style={{ alignItems: "center" }}><SaveNote state={state} /><span className="tp-total"><b>{touches}</b> of {goal}</span></span>
      </div>
      <div className="progress" aria-hidden="true"><i style={{ width: `${Math.min(100, (touches / goal) * 100)}%` }} /></div>
      <p className="note" style={{ margin: "8px 0 14px" }}>{dayLabel}. Tap + as you reach out. It adds to today in the daily grid below.</p>
      <h3 className="tp-group">Outreach</h3>
      {counters(outreach)}
      <h3 className="tp-group">Sales calls</h3>
      {counters(funnel)}
    </section>
  );
}
