"use client";

import { useRef, useState } from "react";
import { emptyReview, quarterText, type Review, type SharedReview, type Topic } from "@/lib/teamReviews";
import { newId, SaveNote, Text, type SaveState } from "../tracker/TrackerBits";
import { saveReview } from "./actions";

const pct = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${Math.round(n)}%`);
const dayText = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
const scoreLine = (r: SharedReview) => (r.scores ? `Overall ${pct(r.scores.overall)} · scorecard ${pct(r.scores.scorecard)} · client accounts ${pct(r.scores.accountsHealth)}` : null);

/** On a person's scorecard: log each quarter's review, and collect things to discuss before it. */
export function Reviews({ userId, name, reviews, quarters, start, today, scorecardShared }: {
  userId: string;
  name: string;
  reviews: Review[];
  /** The quarters to pick from, newest first. */
  quarters: string[];
  /** The quarter to open on. */
  start: string;
  today: string;
  /** Whether the person can see their scorecard. */
  scorecardShared: boolean;
}) {
  const [all, setAll] = useState(() => new Map(reviews.map((r) => [r.quarter, r])));
  const [quarter, setQuarter] = useState(start);
  const [state, setState] = useState<SaveState>("idle");
  const [adding, setAdding] = useState("");
  const [date, setDate] = useState(today);
  // One save at a time, in order, so quick changes to the topics can't overwrite each other.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const r = all.get(quarter) ?? emptyReview(quarter);

  const save = (patch: Partial<Review>) => {
    setAll((m) => new Map(m).set(quarter, { ...(m.get(quarter) ?? emptyReview(quarter)), ...patch }));
    setState("saving");
    queue.current = queue.current.then(async () => {
      const res = await saveReview(userId, quarter, patch).catch(() => ({ error: "x" }));
      setState(res.error ? "error" : "saved");
    });
  };
  const setTopics = (topics: Topic[]) => save({ topics });
  const add = () => {
    if (!adding.trim()) return;
    setTopics([...r.topics, { id: newId(), text: adding.trim(), done: false }]);
    setAdding("");
  };
  const box = (key: "wins" | "improve" | "next_steps" | "private_note", label: string, placeholder: string) => (
    <div className="field">
      <label htmlFor={`rv-${key}`}>{label}</label>
      <Text key={`${quarter}-${key}`} id={`rv-${key}`} area label={label} value={r[key]} placeholder={placeholder} onSave={(t) => save({ [key]: t })} />
    </div>
  );
  return (
    <section className="panel" id="reviews">
      <div className="sec-head">
        <h2>Quarterly reviews</h2>
        <SaveNote state={state} />
      </div>
      <div className="row" style={{ alignItems: "center", justifyContent: "space-between" }}>
        <div className="field" style={{ minWidth: 220 }}>
          <label htmlFor="rv-quarter">Quarter</label>
          <select className="sel" id="rv-quarter" value={quarter} onChange={(e) => { setQuarter(e.target.value); setAdding(""); setState("idle"); }}>
            {quarters.map((q) => <option key={q} value={q}>{quarterText(q)}{all.get(q)?.held_on ? " (done)" : ""}</option>)}
          </select>
        </div>
        {r.held_on ? (
          <div className="row" style={{ alignItems: "center" }}>
            <span className="pill ok">Held {dayText(r.held_on)}</span>
            <button type="button" className="linkbtn note" onClick={() => save({ held_on: null, scores: null })}>Undo</button>
          </div>
        ) : (
          <div className="row" style={{ alignItems: "end" }}>
            <div className="field"><label htmlFor="rv-date">Date you met</label><input className="input" id="rv-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <button type="button" className="btn sm" disabled={!date} onClick={() => save({ held_on: date })}>Mark review done</button>
          </div>
        )}
      </div>
      {r.held_on && <p className="note">The quarter&apos;s scores were saved with this review.</p>}

      <h3 className="eyebrow" style={{ margin: "14px 0 6px" }}>To discuss</h3>
      {r.topics.length > 0 && (
        <ul className="list">
          {r.topics.map((t) => (
            <li key={t.id}>
              <label className="row" style={{ alignItems: "baseline", gap: 10, flexWrap: "nowrap" }}>
                <input type="checkbox" checked={t.done} onChange={(e) => setTopics(r.topics.map((x) => (x.id === t.id ? { ...x, done: e.target.checked } : x)))} />
                <span style={t.done ? { textDecoration: "line-through", opacity: 0.65 } : undefined}>{t.text}</span>
              </label>
              <button type="button" className="linkbtn note r" aria-label={`Remove ${t.text}`} onClick={() => setTopics(r.topics.filter((x) => x.id !== t.id))}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <form className="row" style={{ alignItems: "center", marginBottom: 14 }} onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input className="input" style={{ flex: 1, minWidth: 220 }} aria-label="Something to discuss" value={adding} onChange={(e) => setAdding(e.target.value)} placeholder={`Something to bring up with ${name}`} />
        <button className="btn sm line">Add</button>
      </form>

      <div className="trk-two">
        {box("wins", "What went well", "Wins this quarter")}
        {box("improve", "What to work on", "KPIs that were off target, and why")}
        {box("next_steps", "Next steps", "What you agreed on for next quarter, and by when")}
        {box("private_note", "Private notes (never shared)", `Only for you and admins who can see every scorecard`)}
      </div>
      <label className="row note" style={{ alignItems: "center", gap: 8, cursor: "pointer", marginTop: 12 }}>
        <input type="checkbox" checked={r.shared} onChange={(e) => save({ shared: e.target.checked })} />
        <span>Show the {quarterText(quarter)} review on {name}&apos;s shared scorecard, without private notes{scorecardShared ? "" : `. ${name} can't see their scorecard until you share it with them`}</span>
      </label>
    </section>
  );
}

/** Shared reviews, view only. */
export function SharedReviews({ reviews }: { reviews: SharedReview[] }) {
  if (!reviews.length) return null;
  return (
    <section className="panel">
      <h2>Quarterly reviews</h2>
      {reviews.map((r, i) => (
        <details key={r.quarter} className="history-fold" open={i === 0}>
          <summary><b>{quarterText(r.quarter)}</b> <span className="note">{r.held_on ? `Held ${dayText(r.held_on)}` : "Not held yet"}</span></summary>
          <div style={{ display: "grid", gap: 10, padding: "8px 0 14px" }}>
            {scoreLine(r) && <p className="note" style={{ margin: 0 }}>{scoreLine(r)}</p>}
            {r.topics.length > 0 && <div><p className="eyebrow">To discuss</p><ul className="list">{r.topics.map((t) => <li key={t.id}>{t.text}{t.done && <span className="r note">Discussed</span>}</li>)}</ul></div>}
            {([["What went well", r.wins], ["What to work on", r.improve], ["Next steps", r.next_steps]] as const).filter(([, text]) => text).map(([label, text]) => (
              <div key={label}><p className="eyebrow">{label}</p><p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{text}</p></div>
            ))}
          </div>
        </details>
      ))}
    </section>
  );
}
