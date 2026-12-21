import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { eventDay, type ClientEvent } from "@/lib/events";
import type { PortalCtx } from "@/app/portal/sections";
import {
  addMonths, CLIENT_STATUS, KIND_LABEL, monthLabel, monthOf, monthsBetween, quarterName, quarterOf, quarterStart,
  rangeLabel, stageFor, weekLabel, weeksOf, type Plan, type Quarter,
} from "@/lib/planning";

/** The client's Planning page: shared plans, their events and what's needed from them, four months at a time. */
export async function PlanningSection(ctx: PortalCtx) {
  const short = ctx.agency.brand.shortName ?? ctx.agency.name;
  if (!(ctx.client as { planning_enabled?: boolean }).planning_enabled) {
    return <div className="page-head"><h1>Planning</h1><p>{short} hasn&apos;t turned on planning for your account yet.</p></div>;
  }
  const supabase = await createClient();
  const tz = ctx.agency.timezone;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  const thisMonth = monthOf(today);
  const from = ctx.params.from;
  const first = from && /^\d{4}-\d{2}-01$/.test(from) ? from : addMonths(thisMonth, 1);
  const months = [0, 1, 2, 3].map((i) => addMonths(first, i));
  const [{ data: planRows }, { data: quarterRows }, { data: eventRows }, { data: taskRows }] = await Promise.all([
    // Only shared plans: the team preview sees everything otherwise.
    supabase.from("client_plans").select("*").eq("client_id", ctx.client.id).eq("shared", true).order("created_at"),
    supabase.from("client_quarters").select("quarter, theme, summary, big_ideas").eq("client_id", ctx.client.id),
    supabase.from("client_events").select("id, title, event_date, event_time, note").eq("client_id", ctx.client.id).order("event_date"),
    supabase.from("tasks").select("id, title, due_at").eq("client_id", ctx.client.id)
      .or("client_assignee_id.not.is.null,and(status.eq.waiting,source.neq.rella,auto.eq.false)")
      .neq("status", "done").order("due_at", { ascending: true, nullsFirst: false }),
  ]);
  const plans = (planRows ?? []) as Plan[];
  const quarters = new Map(((quarterRows ?? []) as Quarter[]).map((q) => [q.quarter, q]));
  const events = (eventRows ?? []) as ClientEvent[];
  const todos = (taskRows ?? []) as { id: string; title: string; due_at: string | null }[];
  const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));
  const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric" });
  const q = quarterOf(first);
  const quarter = quarters.get(q) ?? null;
  const chips = [0, 1, 2].map((n) => quarterOf(addMonths(thisMonth, n * 3)));
  const href = (m: string) => `${ctx.base}/planning?from=${m}`;

  return (
    <>
      <div className="page-head">
        <h1>What&apos;s coming up</h1>
        <p>{short} plans four months ahead. Next month is set, the month after is being finalized, and further out are ideas we shape with you at each monthly strategy call.</p>
        <p className="pb-due" style={{ maxWidth: "none" }}>
          Your {monthLabel(addMonths(thisMonth, 1)).name} content calendar comes in week 3 of {monthLabel(thisMonth).name} ({weekLabel(weeksOf(thisMonth)[2])}). Next strategy call: week of {weekLabel(weeksOf(addMonths(thisMonth, 1))[0])}.
        </p>
      </div>

      {todos.length > 0 && (
        <div className="pb-needs">
          <b>{todos.length} {todos.length === 1 ? "thing" : "things"} we need from you</b>
          <span className="note">{todos.slice(0, 3).map((t) => `${t.title}${t.due_at ? ` by ${shortDay(t.due_at).replace(/^\w+, /, "")}` : ""}`).join(" · ")}</span>
          <Link className="btn sm" href={ctx.base}>Open my tasks</Link>
        </div>
      )}

      <div className="pb-nav">
        <span className="pb-range">
          <Link className="btn sm line" href={href(addMonths(first, -1))} aria-label="Earlier months">‹</Link>
          <b>{rangeLabel(first)}</b>
          <Link className="btn sm line" href={href(addMonths(first, 1))} aria-label="Later months">›</Link>
        </span>
        <span className="pb-chips" role="group" aria-label="Jump to a quarter">
          {chips.map((c) => (
            <Link key={c} className="pb-chip" aria-current={c === q ? "true" : undefined} href={href(c === quarterOf(thisMonth) ? addMonths(thisMonth, 1) : quarterStart(c))}>{quarterName(c)}</Link>
          ))}
        </span>
      </div>

      {(quarter?.theme || (quarter?.big_ideas ?? []).length > 0) && (
        <section className="pb-quarter" aria-label="This quarter">
          <div>
            <p className="eyebrow">{quarterName(q)} · our focus</p>
            <h3>{quarter?.theme ?? "Big ideas"}</h3>
            {quarter?.summary && <p className="note">{quarter.summary}</p>}
          </div>
          <div className="pb-bigs">
            {(quarter?.big_ideas ?? []).map((b, i) => <div key={i} className="pb-big"><b>{b.title}</b>{b.when && <span>{b.when}</span>}</div>)}
          </div>
        </section>
      )}

      <div className="pb-board">
        {months.map((m) => {
          const off = monthsBetween(thisMonth, m);
          const stage = stageFor(off, thisMonth);
          const l = monthLabel(m);
          const mine = plans.filter((p) => p.month === m);
          const evs = events.filter((e) => monthOf(e.event_date) === m);
          const due = todos.filter((t) => t.due_at && monthOf(dayOf(t.due_at)) === m);
          return (
            <section key={m} className={`pb-col ${off < 0 ? "past" : ""}`} aria-label={`${l.name} ${l.year}`}>
              <div className="pb-st"><span className={`pb-pill ${off >= 0 && off <= 1 ? "ok" : off === 2 ? "warn" : ""}`}>{stage.client}</span></div>
              <h3>{l.name} <span>{l.year}</span></h3>
              {mine.map((p) => (
                <div key={p.id} className="pb-item">
                  <span className="pb-k"><span>{KIND_LABEL[p.kind]}</span></span>
                  <b>{p.title}</b>
                  <span className="pb-m">
                    <span><i className={`pb-dot ${p.status}`} />{off < 0 && p.result ? p.result : CLIENT_STATUS[p.status]}</span>
                    {p.dates && <span>{p.dates}</span>}
                  </span>
                </div>
              ))}
              {due.map((t) => (
                <Link key={t.id} href={ctx.base} className="pb-item todo">
                  <span className="pb-k"><span>Needed from you</span></span>
                  <b>{t.title}</b>
                  <span className="pb-m">Due {shortDay(t.due_at!)}</span>
                </Link>
              ))}
              {evs.map((e) => (
                <Link key={e.id} href={`${ctx.base}/events`} className="pb-item event">
                  <span className="pb-k"><span>Your event</span></span>
                  <b>{e.title}</b>
                  <span className="pb-m">{eventDay(e.event_date)}</span>
                </Link>
              ))}
              {!mine.length && !due.length && !evs.length && <p className="pb-job">{off >= 3 ? "Ideas coming to your next call." : "Nothing here yet."}</p>}
              {off >= 0 && <Link className="pb-add" href={`${ctx.base}/events`}>+ Add an event in {l.name}</Link>}
            </section>
          );
        })}
      </div>

      <div className="pb-legend">
        <span><i />What we&apos;re planning</span>
        <span><i className="todo" />Needed from you</span>
        <span><i className="event" />Your event</span>
      </div>
    </>
  );
}
