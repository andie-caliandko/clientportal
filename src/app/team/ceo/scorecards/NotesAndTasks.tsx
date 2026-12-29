"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import type { PersonTask, ScorecardNote } from "@/lib/scorecardExtras";
import { addScorecardNote, removeScorecardNote } from "./actions";

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

/** All of someone's tasks: open ones whenever they're due, and what they finished this month. */
export function TasksBox({ tasks, monthLabel }: { tasks: PersonTask[]; monthLabel: string }) {
  const groups = [
    { id: "open", label: "Open", list: tasks.filter((t) => !t.done) },
    { id: "late", label: "Overdue", list: tasks.filter((t) => !t.done && t.late) },
    { id: "done", label: `Done in ${monthLabel}`, list: tasks.filter((t) => t.done) },
  ];
  const [tab, setTab] = useState("open");
  const shown = groups.find((g) => g.id === tab)!.list;
  return (
    <section className="panel scv-box">
      <h2>Tasks</h2>
      <div className="tabs scv-mini" role="tablist" aria-label="Which tasks">
        {groups.map((g) => <button key={g.id} type="button" role="tab" aria-selected={tab === g.id} onClick={() => setTab(g.id)}>{g.label} ({g.list.length})</button>)}
      </div>
      <div className="scv-scroll" tabIndex={0} role="region" aria-label="Task list">
        {shown.length ? (
          <ul className="list">
            {shown.map((t) => (
              <li key={t.id}>
                <span><Link href={`/team/tasks/${t.id}`} scroll={false}><b>{t.title}</b></Link>{t.client && <><br /><span className="note">{t.client}</span></>}</span>
                <span className="r note">{!t.done && t.late ? <span className="pill crit">Due {day(t.due!)}</span> : t.done ? <span className={`pill ${t.late ? "warn" : "ok"}`}>{t.late ? "Done late" : "Done"}</span> : t.due ? day(t.due) : "No date"}</span>
              </li>
            ))}
          </ul>
        ) : <p className="note">{tab === "late" ? "Nothing overdue." : tab === "done" ? `Nothing finished in ${monthLabel} yet.` : "No open tasks."}</p>}
      </div>
    </section>
  );
}

/** A month's notes, from admins and from the person. Each says who posted it. */
export function NotesBox({ userId, name, month, monthLabel, notes, as, shared }: {
  userId: string;
  name: string;
  month: string;
  monthLabel: string;
  notes: ScorecardNote[];
  /** Who's looking: an admin who can post or keep notes private, the person, or someone who can only read. */
  as: "admin" | "person" | "viewer";
  /** Whether the person can see this scorecard. */
  shared: boolean;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const add = (isPrivate: boolean) => start(async () => {
    setError(null);
    const r = await addScorecardNote(userId, month, text, isPrivate).catch(() => ({ error: "That didn't save. Try again." }));
    if (r.error) return setError(r.error);
    setText("");
  });
  return (
    <section className={`panel scv-box ${as !== "viewer" && !notes.length ? "scv-blank" : ""}`}>
      <h2>Notes for {monthLabel}</h2>
      {as !== "viewer" && (
        <div className="scv-compose">
          <textarea className="input" rows={2} aria-label={`Add a note for ${monthLabel}`} value={text} onChange={(e) => setText(e.target.value)}
            placeholder={as === "person" ? "Add a note: wins, blockers, anything to talk about" : `Add a note for ${name}, or just for you`} />
          <div className="row" style={{ alignItems: "center" }}>
            <button type="button" className="btn sm" disabled={pending || !text.trim()} onClick={() => add(false)}>{as === "person" ? "Post note" : `Post to ${name}`}</button>
            {as === "admin" && <button type="button" className="btn sm line" disabled={pending || !text.trim()} onClick={() => add(true)}>Save privately</button>}
          </div>
          {as === "admin" && !shared && <p className="note">{name} can&apos;t see or add notes until you share this scorecard with them.</p>}
          {error && <p className="error">{error}</p>}
        </div>
      )}
      <div className="scv-scroll" tabIndex={0} role="region" aria-label="Notes">
        {notes.length ? (
          <ul className="scv-notes">
            {notes.map((n) => (
              <li key={n.id} className={n.by_admin ? undefined : "theirs"}>
                <div className="scv-note-head">
                  <span className={`pill ${n.private ? "warn" : n.by_admin ? "info" : "ok"}`}>{n.private ? `Private · ${n.author}` : n.by_admin ? `Posted by admin · ${n.author}` : `Posted by ${n.author}`}</span>
                  <span className="note">{new Date(n.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
                  {n.mine && <button type="button" className="linkbtn note" disabled={pending} onClick={() => { if (confirm("Delete this note?")) start(async () => { const r = await removeScorecardNote(n.id); if (r.error) setError(r.error); }); }}>Delete</button>}
                </div>
                <p>{n.body}</p>
              </li>
            ))}
          </ul>
        ) : <p className="note">No notes for {monthLabel} yet.</p>}
      </div>
    </section>
  );
}
