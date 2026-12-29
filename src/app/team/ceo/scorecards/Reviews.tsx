"use client";

import { useRef, useState } from "react";
import { changedSince, emptyReview, quarterText, type PostedReview, type Review, type ReviewScores, type Topic } from "@/lib/teamReviews";
import { newId, SaveNote, Text, type SaveState } from "../tracker/TrackerBits";
import { postReview, saveReview, unpostReview } from "./actions";

const pct = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${Math.round(n)}%`);
const dayText = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
const stamp = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const scoreLine = (r: { scores: ReviewScores | null }) => (r.scores ? `Overall ${pct(r.scores.overall)} · scorecard ${pct(r.scores.scorecard)} · client accounts ${pct(r.scores.accountsHealth)}` : null);

/** On a person's scorecard: log each quarter's review, and collect things to discuss before it. */
export function Reviews({ userId, name, reviews, posts, quarters, start, today }: {
  userId: string;
  name: string;
  reviews: Review[];
  /** What's been posted for them to see. */
  posts: PostedReview[];
  /** The quarters to pick from, newest first. */
  quarters: string[];
  /** The quarter to open on. */
  start: string;
  today: string;
}) {
  const [all, setAll] = useState(() => new Map(reviews.map((r) => [r.quarter, r])));
  const [live, setLive] = useState(() => new Map(posts.map((p) => [p.quarter, p])));
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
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
      if ("scores" in res) setAll((m) => new Map(m).set(quarter, { ...(m.get(quarter) ?? emptyReview(quarter)), scores: res.scores ?? null }));
    });
  };
  const posted = live.get(quarter);
  const changed = !!posted && changedSince(r, posted);
  // Waits for anything still saving, so what's posted is what's on screen.
  const post = async (up: boolean) => {
    setPosting(true);
    setPostError(null);
    await queue.current;
    const res: { error?: string; posted?: PostedReview } = await (up ? postReview(userId, quarter) : unpostReview(userId, quarter)).catch(() => ({ error: "That didn't go through. Try again." }));
    if (res.error) setPostError(res.error);
    else setLive((m) => { const n = new Map(m); if (res.posted) n.set(quarter, res.posted); else n.delete(quarter); return n; });
    setPosting(false);
  };
  const setTopics = (topics: Topic[]) => save({ topics });
  const add = () => {
    if (!adding.trim()) return;
    setTopics([...r.topics, { id: newId(), text: adding.trim(), done: false }]);
    setAdding("");
  };
  const box = (key: "wins" | "improve" | "next_steps", label: string, placeholder: string) => (
    <div className="field">
      <label htmlFor={`rv-${key}`}>{label}</label>
      <Text key={`${quarter}-${key}`} id={`rv-${key}`} area label={label} value={r[key]} placeholder={placeholder} onSave={(t) => save({ [key]: t })} />
    </div>
  );
  return (
    <div className="scv">
      <section className="scv-review-bar">
        <div>
          <p className="eyebrow">Quarterly review</p>
          <h2>{quarterText(quarter)}</h2>
          {scoreLine(r) && <p className="note">{scoreLine(r)}</p>}
        </div>
        <div className="scv-review-acts">
          <SaveNote state={state} />
          <select className="sel" aria-label="Quarter" value={quarter} onChange={(e) => { setQuarter(e.target.value); setAdding(""); setState("idle"); setPostError(null); }}>
            {quarters.map((q) => <option key={q} value={q}>{quarterText(q)}{all.get(q)?.held_on ? " (done)" : ""}</option>)}
          </select>
          {r.held_on ? (
            <><span className="pill ok">Held {dayText(r.held_on)}</span><button type="button" className="linkbtn note" onClick={() => save({ held_on: null, scores: null })}>Undo</button></>
          ) : (
            <><input className="input" aria-label="Date you met" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              <button type="button" className="btn sm" disabled={!date} onClick={() => save({ held_on: date })}>Mark review done</button></>
          )}
        </div>
      </section>

      <section className="panel scv-post">
        <div>
          <b>{!posted ? `${name} can't see this review yet` : changed ? `${name} sees the version you posted ${stamp(posted.posted_at)}` : `Posted. ${name} can see this review`}</b>
          <p className="note">{!posted ? "Posting shows everything on this page, including your notes." : changed ? "Your changes since then are hidden until you post them." : "If you change anything, it stays hidden until you post again."}</p>
          {postError && <p className="error">{postError}</p>}
        </div>
        <div className="row" style={{ alignItems: "center" }}>
          {posted && <button type="button" className="linkbtn note" disabled={posting} onClick={() => post(false)}>Take down</button>}
          {(!posted || changed) && <button type="button" className="btn sm" disabled={posting} onClick={() => post(true)}>{posting ? "Posting…" : posted ? "Post changes" : `Post to ${name}`}</button>}
        </div>
      </section>

      <div className="scv-two scv-review">
        <div className="scv-left">
        <section className="panel">
          <div className="sec-head"><h2>To discuss</h2>{r.topics.length > 0 && <span className="note">{r.topics.filter((t) => t.done).length} of {r.topics.length} covered</span>}</div>
          <form className="scv-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
            <input className="input" aria-label="Something to discuss" value={adding} onChange={(e) => setAdding(e.target.value)} placeholder={`Something to bring up with ${name}`} />
            <button className="btn sm line">Add</button>
          </form>
          {r.topics.length ? (
            <ul className="list scv-topics">
              {r.topics.map((t) => (
                <li key={t.id} className={t.done ? "done" : undefined}>
                  <label>
                    <input type="checkbox" checked={t.done} onChange={(e) => setTopics(r.topics.map((x) => (x.id === t.id ? { ...x, done: e.target.checked } : x)))} />
                    <span>{t.text}</span>
                  </label>
                  <button type="button" className="linkbtn note" aria-label={`Remove ${t.text}`} onClick={() => setTopics(r.topics.filter((x) => x.id !== t.id))}>Remove</button>
                </li>
              ))}
            </ul>
          ) : <p className="note">Add topics as they come up during the quarter, then check them off when you meet.</p>}
        </section>
        <section className="panel scv-mynotes">
          <h2><label htmlFor="rv-private_note">My notes</label></h2>
          <Text key={`${quarter}-notes`} id="rv-private_note" area label="My notes" value={r.private_note} placeholder={`Hidden from ${name} until you post the review`} onSave={(t) => save({ private_note: t })} />
        </section>
        </div>

        <section className="panel">
          <h2>What you covered</h2>
          {box("wins", "What went well", "Wins this quarter")}
          {box("improve", "What to work on", "KPIs that were off target, and why")}
          {box("next_steps", "Next steps", "What you agreed on for next quarter, and by when")}
        </section>
      </div>
    </div>
  );
}

/** Posted reviews, view only. */
export function PostedReviews({ reviews }: { reviews: PostedReview[] }) {
  if (!reviews.length) return null;
  return (
    <section className="panel">
      <h2>Quarterly reviews</h2>
      {reviews.map(({ quarter, content: r }, i) => (
        <details key={quarter} className="history-fold" open={i === 0}>
          <summary><b>{quarterText(quarter)}</b> <span className="note">{r.held_on ? `Held ${dayText(r.held_on)}` : "Not held yet"}</span></summary>
          <div style={{ display: "grid", gap: 10, padding: "8px 0 14px" }}>
            {scoreLine(r) && <p className="note" style={{ margin: 0 }}>{scoreLine(r)}</p>}
            {r.topics.length > 0 && <div><p className="eyebrow">To discuss</p><ul className="list">{r.topics.map((t) => <li key={t.id}>{t.text}{t.done && <span className="r note">Discussed</span>}</li>)}</ul></div>}
            {([["What went well", r.wins], ["What to work on", r.improve], ["Next steps", r.next_steps], ["Notes", r.note]] as const).filter(([, text]) => text).map(([label, text]) => (
              <div key={label}><p className="eyebrow">{label}</p><p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{text}</p></div>
            ))}
          </div>
        </details>
      ))}
    </section>
  );
}
