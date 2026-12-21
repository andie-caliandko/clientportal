"use client";

import { useActionState, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/app/Modal";
import { byWhen, eventDay, eventTime, type ClientEvent } from "@/lib/events";
import { deleteEvent, moveEvent, saveEvent } from "./actions";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const iso = (d: Date) => d.toISOString().slice(0, 10);
const monthLabel = (m: Date) => m.toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });

/** The weeks shown for a month, Sunday first. */
function weeksOf(month: Date) {
  const first = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1));
  const start = new Date(first);
  start.setUTCDate(1 - first.getUTCDay());
  const inMonth = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
  const total = Math.ceil((first.getUTCDay() + inMonth) / 7) * 7;
  return Array.from({ length: total }, (_, i) => {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    return iso(d);
  });
}

/**
 * A month calendar a client fills in with what's going on (a launch, a trip, an open house).
 * Click a day to add, click an event to change it, drag an event to another day to move it.
 */
export function EventCalendar({ clientId, events, today, canEdit, who, startMonth }: {
  clientId: string;
  events: ClientEvent[];
  /** YYYY-MM-DD in the agency's time zone. */
  today: string;
  canEdit: boolean;
  /** How the upcoming list talks about whose events these are, e.g. "your" or "their". */
  who: "your" | "their";
  /** Month to open on (yyyy-mm-01); today's month if not given. */
  startMonth?: string;
}) {
  const router = useRouter();
  const [month, setMonth] = useState(() => new Date(`${(startMonth ?? today).slice(0, 7)}-01T00:00:00Z`));
  const [list, setList] = useState(events);
  useEffect(() => setList(events), [events]);
  const [editing, setEditing] = useState<ClientEvent | { date: string } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const days = useMemo(() => weeksOf(month), [month]);
  const byDay = useMemo(() => {
    const m = new Map<string, ClientEvent[]>();
    for (const e of [...list].sort(byWhen)) m.set(e.event_date, [...(m.get(e.event_date) ?? []), e]);
    return m;
  }, [list]);
  const upcoming = useMemo(() => list.filter((e) => e.event_date >= today).sort(byWhen).slice(0, 8), [list, today]);
  const shift = (n: number) => setMonth((m) => new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + n, 1)));

  function drop(date: string) {
    const id = dragId;
    setDragId(null);
    setOver(null);
    const ev = list.find((e) => e.id === id);
    if (!ev || ev.event_date === date) return;
    // Move it right away; put it back if the save fails.
    setList((l) => l.map((e) => (e.id === id ? { ...e, event_date: date } : e)));
    setError(null);
    startTransition(async () => {
      const r = await moveEvent(clientId, ev.id, date);
      if (r.error) {
        setError(r.error);
        setList((l) => l.map((e) => (e.id === ev.id ? { ...e, event_date: ev.event_date } : e)));
      } else router.refresh();
    });
  }

  return (
    <div className="evcal">
      <div className="evcal-bar">
        <div className="row" style={{ gap: 6, alignItems: "center" }}>
          <button type="button" className="btn sm line" onClick={() => shift(-1)} aria-label="Previous month">‹</button>
          <button type="button" className="btn sm line" onClick={() => shift(1)} aria-label="Next month">›</button>
          <h3 className="evcal-month">{monthLabel(month)}</h3>
          {today.slice(0, 7) !== iso(month).slice(0, 7) && (
            <button type="button" className="linkbtn note" onClick={() => setMonth(new Date(`${today.slice(0, 7)}-01T00:00:00Z`))}>Today</button>
          )}
        </div>
        {canEdit && <button type="button" className="btn sm" onClick={() => setEditing({ date: today })}>Add an event</button>}
      </div>
      {error && <p className="error">{error}</p>}

      <div className="evcal-scroll">
        <div className="evcal-grid" role="grid" aria-label={monthLabel(month)}>
          {WEEKDAYS.map((d) => <div key={d} className="evcal-wd" role="columnheader">{d}</div>)}
          {days.map((date) => {
            const inMonth = date.slice(0, 7) === iso(month).slice(0, 7);
            const evs = byDay.get(date) ?? [];
            return (
              <div
                key={date}
                role="gridcell"
                className={`evcal-day${inMonth ? "" : " other"}${date === today ? " today" : ""}${over === date ? " over" : ""}${canEdit ? " can-add" : ""}`}
                onClick={canEdit ? (e) => { if (e.target === e.currentTarget) setEditing({ date }); } : undefined}
                onDragOver={canEdit && dragId ? (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== date) setOver(date); } : undefined}
                onDragLeave={canEdit ? () => setOver((o) => (o === date ? null : o)) : undefined}
                onDrop={canEdit ? (e) => { e.preventDefault(); drop(date); } : undefined}
              >
                <span className="evcal-num" aria-label={eventDay(date)}>{Number(date.slice(8))}</span>
                {evs.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    className={`evcal-ev${dragId === e.id ? " dragging" : ""}`}
                    draggable={canEdit}
                    onDragStart={(d) => { d.dataTransfer.effectAllowed = "move"; d.dataTransfer.setData("text/plain", e.id); setDragId(e.id); }}
                    onDragEnd={() => { setDragId(null); setOver(null); }}
                    onClick={() => canEdit && setEditing(e)}
                    title={[e.title, eventTime(e.event_time), e.note].filter(Boolean).join(" · ")}
                    aria-disabled={!canEdit || undefined}
                  >
                    {e.event_time && <span className="evcal-time">{eventTime(e.event_time)}</span>}
                    <b>{e.title}</b>
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </div>
      {canEdit && <p className="note">Click a day to add an event. Drag an event to another day to move it.</p>}

      <div className="evcal-up">
        <h3>Coming up</h3>
        {upcoming.length ? (
          <ul>
            {upcoming.map((e) => (
              <li key={e.id}>
                <span className="evcal-when">{eventDay(e.event_date)}{e.event_time ? ` · ${eventTime(e.event_time)}` : ""}</span>
                <span>
                  {canEdit ? <button type="button" className="linkbtn" onClick={() => setEditing(e)}><b>{e.title}</b></button> : <b>{e.title}</b>}
                  {e.note && <span className="note"> {e.note}</span>}
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="note">Nothing on {who} calendar yet.{who === "your" ? " Add anything we should know about: launches, trips, events, sales or days you're closed." : ""}</p>}
      </div>

      {editing && (
        <EventEditor clientId={clientId} event={"id" in editing ? editing : undefined} date={"id" in editing ? editing.event_date : editing.date} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

function EventEditor({ clientId, event, date, onClose }: { clientId: string; event?: ClientEvent; date: string; onClose: () => void }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(saveEvent, {});
  const [armed, setArmed] = useState(false);
  const [removing, startRemove] = useTransition();
  useEffect(() => { if (state.ok) { onClose(); router.refresh(); } }, [state, onClose, router]);
  const p = event?.id ?? "new";
  return (
    <Modal title={event ? "Edit event" : "Add an event"} onClose={onClose}>
      <form action={action}>
        <input type="hidden" name="client" value={clientId} />
        {event && <input type="hidden" name="id" value={event.id} />}
        <div className="field"><label htmlFor={`ev-title-${p}`}>What&apos;s happening</label>
          <input className="input" id={`ev-title-${p}`} name="title" defaultValue={event?.title ?? ""} placeholder="Grand opening" maxLength={120} required /></div>
        <div className="row top">
          <div className="field"><label htmlFor={`ev-date-${p}`}>Date</label>
            <input className="input" id={`ev-date-${p}`} name="date" type="date" defaultValue={date} required /></div>
          <div className="field"><label htmlFor={`ev-time-${p}`}>Time (optional)</label>
            <input className="input" id={`ev-time-${p}`} name="time" type="time" defaultValue={event?.event_time?.slice(0, 5) ?? ""} /></div>
        </div>
        <div className="field"><label htmlFor={`ev-note-${p}`}>Details (optional)</label>
          <textarea className="input" id={`ev-note-${p}`} name="note" rows={3} defaultValue={event?.note ?? ""} placeholder="Anything we should know, like where it is or what you'd like posted" maxLength={1000} /></div>
        {state.error && <p className="error">{state.error}</p>}
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <span className="row">
            <button className="btn sm" disabled={pending}>{pending ? "Saving…" : event ? "Save" : "Add event"}</button>
            <button type="button" className="btn sm line" onClick={onClose}>Cancel</button>
          </span>
          {event && (armed ? (
            <button type="button" className="btn sm warm" disabled={removing} onClick={() => startRemove(async () => { await deleteEvent(clientId, event.id); onClose(); router.refresh(); })}>
              {removing ? "Removing…" : "Remove this event?"}
            </button>
          ) : <button type="button" className="linkbtn note" onClick={() => setArmed(true)}>Remove</button>)}
        </div>
      </form>
    </Modal>
  );
}
