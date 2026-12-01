"use client";

import { useState } from "react";

type Row = { key: string; label: string };

/** Touch points for one day, a tap at a time, with the day picker and the outreach channels. */
export function TouchPoints({ day, values, onSet, onDay, outreach, funnel, onAddChannel, onRemoveChannel }: {
  /** yyyy-mm-dd being logged. */
  day: string;
  values: Record<string, number>;
  onSet: (key: string, value: number) => void;
  /** Move a day back or forward, or jump to today; null when there isn't one in this month. */
  onDay: { prev: (() => void) | null; next: (() => void) | null; today: (() => void) | null };
  outreach: Row[];
  funnel: Row[];
  onAddChannel: (name: string) => void;
  onRemoveChannel: (name: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [newChannel, setNewChannel] = useState("");
  const bump = (key: string, by: number) => {
    const next = Math.max(0, (values[key] ?? 0) + by);
    if (next !== (values[key] ?? 0)) onSet(key, next);
  };
  const dayLabel = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" });

  const counters = (rows: Row[], removable: boolean) => (
    <div className="tp-counters">
      {rows.map((r) => (
        <div key={r.key} className="tp-counter">
          <span>{r.label}</span>
          {editing && removable ? (
            <button type="button" className="trk-x" aria-label={`Remove ${r.label}`} onClick={() => confirm(`Remove ${r.label} as an outreach channel?`) && onRemoveChannel(r.label)}>×</button>
          ) : (
            <span className="tp-step">
              <button type="button" aria-label={`One less ${r.label}`} disabled={!values[r.key]} onClick={() => bump(r.key, -1)}>−</button>
              <b aria-live="polite">{values[r.key] ?? 0}</b>
              <button type="button" aria-label={`One more ${r.label}`} onClick={() => bump(r.key, 1)}>+</button>
            </span>
          )}
        </div>
      ))}
      {editing && removable && (
        <form className="tp-counter tp-add" action={() => { const v = newChannel.trim(); if (v) { onAddChannel(v); setNewChannel(""); } }}>
          <label className="sr-only" htmlFor="tp-new">New outreach channel</label>
          <input id="tp-new" className="input" value={newChannel} onChange={(e) => setNewChannel(e.target.value)} placeholder="LinkedIn" />
          <button className="btn sm">Add</button>
        </form>
      )}
    </div>
  );

  return (
    <section className="panel" aria-labelledby="h-touch">
      <div className="sec-head">
        <h2 id="h-touch">Touch points</h2>
        <span className="row" style={{ alignItems: "center" }}>
          <button type="button" className="btn sm line" disabled={!onDay.prev} onClick={() => onDay.prev?.()}>← Previous day</button>
          {onDay.today && <button type="button" className="btn sm line" onClick={() => onDay.today?.()}>Today</button>}
          <button type="button" className="btn sm line" disabled={!onDay.next} onClick={() => onDay.next?.()}>Next day →</button>
        </span>
      </div>
      <p className="tp-day">{dayLabel}</p>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
        <h3 className="tp-group">Outreach</h3>
        <button type="button" className="linkbtn note" onClick={() => setEditing(!editing)}>{editing ? "Done" : "Edit channels"}</button>
      </div>
      {counters(outreach, true)}
      <h3 className="tp-group">Sales calls</h3>
      {counters(funnel, false)}
    </section>
  );
}
