"use client";

import { useEffect, useState, useTransition } from "react";
import { addPickToQuote } from "./actions";

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const n = (v: string) => { const x = Number(v.replace(/[^0-9.]/g, "")); return Number.isFinite(x) ? x : 0; };
const newId = () => Math.random().toString(36).slice(2, 10);

type Person = { id: string; name: string; rate: string; travelHours: string; siteHours: string };
type Extra = { id: string; label: string; amount: string };
type State = {
  destination: string; mode: "drive" | "fly"; days: string;
  miles: string; mileRate: string; flight: string; bags: string;
  car: string; parking: string; nights: string; rooms: string; hotel: string; perDiem: string;
  travelPct: string; buffer: string; people: Person[]; extras: Extra[];
};

const START: State = {
  destination: "", mode: "drive", days: "1",
  miles: "", mileRate: "0.70", flight: "", bags: "",
  car: "", parking: "", nights: "0", rooms: "1", hotel: "", perDiem: "",
  travelPct: "50", buffer: "10",
  people: [{ id: "me", name: "You", rate: "100", travelHours: "", siteHours: "" }],
  extras: [],
};
const KEY = "ck-production-draft";

/** Work out a production fee for a shoot away from home: travel, stays, meals, team time and a buffer. */
export function ProductionFee({ quotes, members, hourlyRate }: { quotes: { id: string; name: string }[]; members: string[]; hourlyRate: number }) {
  const [s, setS] = useState<State>(() => ({ ...START, people: [{ ...START.people[0], rate: String(hourlyRate) }] }));
  const [quoteId, setQuoteId] = useState(quotes[0]?.id ?? "");
  // Once for this shoot, or every month for clients with monthly content shoots.
  const [often, setOften] = useState<"once" | "month" | "quarter" | "half">("once");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // Keep a draft on this computer, so a half-built fee isn't lost.
  useEffect(() => { try { const d = localStorage.getItem(KEY); if (d) setS({ ...START, ...JSON.parse(d) }); } catch { /* no saved draft */ } }, []);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage off */ } }, [s]);
  const reset = () => {
    if (s !== START && !confirm("Clear this production fee and start over?")) return;
    setS({ ...START, people: [{ ...START.people[0], rate: String(hourlyRate) }] }); setMsg(null);
  };
  const set = (patch: Partial<State>) => { setS((x) => ({ ...x, ...patch })); setMsg(null); };
  const setPerson = (id: string, patch: Partial<Person>) => set({ people: s.people.map((p) => (p.id === id ? { ...p, ...patch } : p)) });

  const crew = s.people.length;
  const days = Math.max(1, n(s.days));
  const nights = n(s.nights);
  const travel = s.mode === "drive" ? n(s.miles) * n(s.mileRate) : (n(s.flight) + n(s.bags)) * crew;
  const ground = n(s.car) * days + n(s.parking);
  const stay = nights * Math.max(1, n(s.rooms)) * n(s.hotel);
  const meals = n(s.perDiem) * crew * days;
  const extras = s.extras.reduce((t, e) => t + n(e.amount), 0);
  const travelTime = s.people.reduce((t, p) => t + n(p.travelHours) * n(p.rate) * (n(s.travelPct) / 100), 0);
  const siteTime = s.people.reduce((t, p) => t + n(p.siteHours) * n(p.rate), 0);
  const subtotal = travel + ground + stay + meals + extras + travelTime + siteTime;
  const buffer = subtotal * (n(s.buffer) / 100);
  const total = Math.ceil((subtotal + buffer) / 25) * 25;

  // What the client sees: what's covered, never each cost.
  const covers = [
    s.mode === "fly" ? `Round-trip flights for ${crew}` : n(s.miles) ? `Round-trip mileage (${n(s.miles)} miles)` : "",
    ground ? "Ground transportation and parking" : "",
    nights ? `${nights} night${nights === 1 ? "" : "s"} of accommodations` : "",
    meals ? "Meals while traveling" : "",
    travelTime ? `Travel time for ${crew === 1 ? "our team" : `our team of ${crew}`}` : "",
    siteTime ? "Setup and on-site production time" : "",
    ...s.extras.filter((e) => e.label.trim() && n(e.amount)).map((e) => e.label.trim()),
  ].filter(Boolean);

  const row = (label: string, value: number) => value ? <div><dt>{label}</dt><dd>{money(value)}</dd></div> : null;
  const field = (id: string, label: string, value: string, onChange: (v: string) => void, opts: { prefix?: string; suffix?: string; ph?: string } = {}) => (
    <div className="field pf-field"><label htmlFor={`pf-${id}`}>{label}</label>
      <span className="pf-input">{opts.prefix && <i aria-hidden="true">{opts.prefix}</i>}<input className="input" id={`pf-${id}`} inputMode="decimal" value={value} placeholder={opts.ph ?? "0"} onChange={(e) => onChange(e.target.value)} />{opts.suffix && <i aria-hidden="true">{opts.suffix}</i>}</span></div>
  );

  return (
    <div className="qb pf">
      <div className="qb-menu">
        <div className="qb-menu-head">
          <p className="note">Fill in the trip. The fee and what the client sees update on the right.</p>
          <button type="button" className="btn sm line" onClick={reset}>Start Over</button>
        </div>
        <section className="panel pf-card">
          <h2>The Trip</h2>
          <div className="pf-grid">
            <div className="field pf-field pf-wide"><label htmlFor="pf-dest">Where</label><input className="input" id="pf-dest" value={s.destination} onChange={(e) => set({ destination: e.target.value })} placeholder="Nashville, TN" /></div>
            {field("days", "Days there", s.days, (v) => set({ days: v }), { ph: "1" })}
            <div className="field pf-field"><span className="pf-label">Getting there</span>
              <span className="seg" role="group" aria-label="Getting there">
                <button type="button" aria-pressed={s.mode === "drive"} onClick={() => set({ mode: "drive" })}>Drive</button>
                <button type="button" aria-pressed={s.mode === "fly"} onClick={() => set({ mode: "fly" })}>Fly</button>
              </span></div>
          </div>
          <div className="pf-grid">
            {s.mode === "drive" ? <>
              {field("miles", "Round-trip miles", s.miles, (v) => set({ miles: v }))}
              {field("mrate", "Per mile", s.mileRate, (v) => set({ mileRate: v }), { prefix: "$" })}
            </> : <>
              {field("flight", "Flight per person", s.flight, (v) => set({ flight: v }), { prefix: "$" })}
              {field("bags", "Bags per person", s.bags, (v) => set({ bags: v }), { prefix: "$" })}
            </>}
            {field("car", "Rental car per day", s.car, (v) => set({ car: v }), { prefix: "$" })}
            {field("parking", "Parking and rideshare", s.parking, (v) => set({ parking: v }), { prefix: "$" })}
          </div>
          {s.mode === "drive" && <p className="note">Per mile starts at $0.70. Update it to the current IRS rate each year.</p>}
        </section>

        <section className="panel pf-card">
          <h2>Staying Over</h2>
          <div className="pf-grid">
            {field("nights", "Nights", s.nights, (v) => set({ nights: v }))}
            {field("rooms", "Rooms", s.rooms, (v) => set({ rooms: v }), { ph: "1" })}
            {field("hotel", "Hotel per night", s.hotel, (v) => set({ hotel: v }), { prefix: "$" })}
            {field("perdiem", "Meals per person a day", s.perDiem, (v) => set({ perDiem: v }), { prefix: "$" })}
          </div>
        </section>

        <section className="panel pf-card">
          <div className="sec-head"><h2>Your Team&apos;s Time</h2>
            <button type="button" className="btn sm line" onClick={() => set({ people: [...s.people, { id: newId(), name: members.find((m) => !s.people.some((p) => p.name === m)) ?? "Team member", rate: "50", travelHours: "", siteHours: "" }] })}>+ Add team member</button></div>
          <p className="note">Travel hours are billed at {s.travelPct || 0}% of each person&apos;s rate. On-site hours are setup, scouting or anything outside the shoot hours already on the quote.</p>
          <div className="pf-people">
            <div className="pf-person pf-head" aria-hidden="true"><span>Who</span><span>Rate / hr</span><span>Travel hrs</span><span>On-site hrs</span><span /></div>
            {s.people.map((p) => (
              <div key={p.id} className="pf-person">
                <input className="input" aria-label="Name" value={p.name} list="pf-members" onChange={(e) => setPerson(p.id, { name: e.target.value })} />
                <span className="pf-input"><i aria-hidden="true">$</i><input className="input" aria-label={`${p.name} rate`} inputMode="decimal" value={p.rate} onChange={(e) => setPerson(p.id, { rate: e.target.value })} /></span>
                <input className="input" aria-label={`${p.name} travel hours`} inputMode="decimal" value={p.travelHours} placeholder="0" onChange={(e) => setPerson(p.id, { travelHours: e.target.value })} />
                <input className="input" aria-label={`${p.name} on-site hours`} inputMode="decimal" value={p.siteHours} placeholder="0" onChange={(e) => setPerson(p.id, { siteHours: e.target.value })} />
                {s.people.length > 1 ? <button type="button" className="qb-x" aria-label={`Remove ${p.name}`} onClick={() => set({ people: s.people.filter((x) => x.id !== p.id) })}>×</button> : <span />}
              </div>
            ))}
            <datalist id="pf-members">{members.map((m) => <option key={m} value={m} />)}</datalist>
          </div>
          <div className="pf-grid">{field("tpct", "Travel time billed at", s.travelPct, (v) => set({ travelPct: v }), { suffix: "%" })}</div>
        </section>

        <section className="panel pf-card">
          <div className="sec-head"><h2>Anything Else</h2>
            <button type="button" className="btn sm line" onClick={() => set({ extras: [...s.extras, { id: newId(), label: "", amount: "" }] })}>+ Add expense</button></div>
          {s.extras.length ? s.extras.map((e) => (
            <div key={e.id} className="pf-extra">
              <input className="input" aria-label="Expense" value={e.label} placeholder="Studio rental, gear rental, props" onChange={(ev) => set({ extras: s.extras.map((x) => (x.id === e.id ? { ...x, label: ev.target.value } : x)) })} />
              <span className="pf-input"><i aria-hidden="true">$</i><input className="input" aria-label={`${e.label || "Expense"} amount`} inputMode="decimal" value={e.amount} placeholder="0" onChange={(ev) => set({ extras: s.extras.map((x) => (x.id === e.id ? { ...x, amount: ev.target.value } : x)) })} /></span>
              <button type="button" className="qb-x" aria-label="Remove expense" onClick={() => set({ extras: s.extras.filter((x) => x.id !== e.id) })}>×</button>
            </div>
          )) : <p className="note">Studio or gear rentals, props, anything else the trip costs.</p>}
          <div className="pf-grid">{field("buffer", "Buffer for surprises", s.buffer, (v) => set({ buffer: v }), { suffix: "%" })}</div>
        </section>
      </div>

      <aside className="qb-summary" aria-label="Production fee">
        <div className="panel qb-sheet">
          <h2 className="pf-title">Production Fee{s.destination ? `: ${s.destination}` : ""}</h2>
          <dl className="trk-dl pf-dl">
            {row(s.mode === "fly" ? `Flights and bags (${crew})` : "Mileage", travel)}
            {row("Rental car, parking", ground)}
            {row("Hotel", stay)}
            {row("Meals", meals)}
            {row("Travel time", travelTime)}
            {row("On-site time", siteTime)}
            {row("Other expenses", extras)}
            {row(`Buffer (${n(s.buffer)}%)`, buffer)}
          </dl>
          <div className="qb-totals"><div><span>Production Fee</span><b>{money(total)}</b></div><p className="note">Rounded up to the next $25.</p></div>
          {covers.length > 0 && <div className="pf-covers"><h3>On the proposal it says</h3><ul>{covers.map((c) => <li key={c}>{c}</li>)}</ul></div>}
          {quotes.length ? (
            <div className="pf-add">
              <label htmlFor="pf-often" className="note">Billed</label>
              <select className="sel" id="pf-often" value={often} onChange={(e) => setOften(e.target.value as typeof often)}>
                <option value="once">Once, for this shoot</option>
                <option value="month">Every month (monthly shoots)</option>
                <option value="quarter">Every 3 months (quarterly shoots)</option>
                <option value="half">Twice a year</option>
              </select>
              <label htmlFor="pf-quote" className="note">Add it to a saved quote</label>
              <div className="row" style={{ alignItems: "center", gap: 8 }}>
                <select className="sel" id="pf-quote" value={quoteId} onChange={(e) => setQuoteId(e.target.value)}>
                  {quotes.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}
                </select>
                <button type="button" className="btn sm" disabled={pending || !total || !quoteId} onClick={() => start(async () => {
                  const r = await addPickToQuote(quoteId, { id: newId(), label: `Production Fee${s.destination ? `: ${s.destination}` : ""}`, group: "production", kind: often === "month" ? "monthly" : "one_time", ...(often === "quarter" || often === "half" ? { cadence: often } : {}), price: total, includes: covers });
                  setMsg(r.error ?? `Added to ${quotes.find((q) => q.id === quoteId)?.name}.`);
                })}>{pending ? "Adding…" : "Add To Quote"}</button>
              </div>
              {msg && <p className={msg.startsWith("Added") ? "note qb-saved" : "error"}>{msg}</p>}
            </div>
          ) : <p className="note">Save a quote on Build A Quote first, then add this fee to it.</p>}
        </div>
      </aside>
    </div>
  );
}
