import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { NewTask, type TaskPeople } from "@/app/team/TeamForms";
import { isClientFacing } from "@/lib/tasks";
import { eventDay, eventTime, type ClientEvent } from "@/lib/events";
import type { Task } from "@/lib/types";
import {
  addMonths, KIND_LABEL, monthFlag, monthLabel, monthOf, monthsBetween, planningRhythm, quarterName, quarterOf, quarterPlanningMonth,
  quarterStart, radarNote, rangeLabel, stageFor, STATUS_LABEL, weekLabel, weeksOf, type Plan, type Quarter,
} from "@/lib/planning";
import { EventButton, PlanButton, PlanPdfButton, QuarterButton, RadarNoteButton } from "./PlanningForms";
import { deletePlan, quickPlan } from "./actions";

const shortDay = (iso: string, tz: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" });
const dayOf = (iso: string, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));

/** The planning board on a client's page: quarter big ideas, then four months of plans, tasks, client to-dos, and their events, under this month's planning rhythm. */
export async function TeamPlanning({ clientId, clientName, from, today, timeZone, canEdit, events, taskPeople, names, contacts, signOff }: {
  clientId: string;
  clientName: string;
  /** First month shown (yyyy-mm-01), from the page's ?from=. */
  from?: string;
  /** Today in the agency's time zone (yyyy-mm-dd). */
  today: string;
  timeZone: string;
  canEdit: boolean;
  events: ClientEvent[];
  taskPeople: TaskPeople;
  names: Map<string, string>;
  contacts: { user_id: string; display_name: string }[];
  signOff: string;
}) {
  const supabase = await createClient();
  const thisMonth = monthOf(today);
  const first = from && /^\d{4}-\d{2}-01$/.test(from) ? from : addMonths(thisMonth, 1);
  const months = [0, 1, 2, 3].map((i) => addMonths(first, i));
  const end = addMonths(first, 4);
  const [{ data: planRows, error }, { data: quarterRows }, { data: taskRows }] = await Promise.all([
    supabase.from("client_plans").select("*").eq("client_id", clientId).order("created_at"),
    supabase.from("client_quarters").select("quarter, theme, summary, big_ideas").eq("client_id", clientId),
    supabase.from("tasks").select("*").eq("client_id", clientId).or("status.neq.done,plan_id.not.is.null").order("due_at", { ascending: true, nullsFirst: false }).limit(400),
  ]);
  if (error) {
    return <div className="panel"><h2>Planning</h2><p className="note">The planning board needs one database update first: run migration 0067_client_planning.sql in Supabase.</p></div>;
  }
  const plans = (planRows ?? []) as Plan[];
  const quarters = new Map(((quarterRows ?? []) as Quarter[]).map((q) => [q.quarter, q]));
  const tasks = (taskRows ?? []) as Task[];
  const tasksOf = (planId: string) => tasks.filter((t) => t.plan_id === planId);
  // Client to-dos not made from a plan, in the month they're due.
  const looseTodos = tasks.filter((t) => !t.plan_id && t.status !== "done" && isClientFacing(t) && t.due_at);
  const team = taskPeople.team.filter((m) => m.role === "admin" || taskPeople.onClient[clientId]?.includes(m.user_id));
  const monthChoices: [string, string][] = Array.from({ length: 15 }, (_, i) => addMonths(thisMonth, i - 2)).map((m) => {
    const l = monthLabel(m);
    return [m, `${l.name} ${l.year}`];
  });

  const q = quarterOf(first);
  const quarter = quarters.get(q) ?? null;
  const quarterChips = [-1, 0, 1, 2, 3].map((n) => quarterOf(addMonths(thisMonth, n * 3)));
  const href = (m: string) => `/team/clients/${clientId}?tab=planning&from=${m}`;

  const openTodos = tasks.filter((t) => t.status !== "done" && isClientFacing(t));
  const draft = radarNote({
    firstName: contacts[0]?.display_name.split(" ")[0] ?? "there",
    clientName,
    thisMonth,
    plans,
    events,
    todos: openTodos.slice(0, 6).map((t) => ({ title: t.title, due: t.due_at ? shortDay(t.due_at, timeZone) : null })),
    signOff,
  });
  const rhythmNow = planningRhythm(thisMonth);
  const week = rhythmNow.weekOf(today);
  const attention = [1, 2, 3, 4]
    .map((i) => ({ m: addMonths(thisMonth, i), f: monthFlag(i, plans.filter((p) => p.month === addMonths(thisMonth, i))) }))
    .filter((x) => x.f && (x.f.tone === "warn" || x.f.tone === "crit"));

  return (
    <div className="pb">
      <div className="pb-bar">
        <span className="pb-this">
          <span className="print-only" style={{ flexBasis: "100%" }}><b>{clientName} · planning {rangeLabel(first)}</b></span>
          <span>
            {week > 0
              ? <><b>This week:</b> {rhythmNow.weeks[week - 1].text}</>
              : <><b>Next:</b> strategy call, week of {rhythmNow.weeks[0].when}.</>}
            {rhythmNow.quarter.isThisMonth && week > 0 && week < 4 && <> Quarter planning for {quarterName(rhythmNow.quarter.quarter)} is week 4 ({rhythmNow.quarter.when}).</>}
          </span>
          {attention.length > 0 && (
            <span className="pb-flags no-print">
              {attention.map(({ m, f }) => (
                <span key={m} className={`pb-pill ${f!.tone}`}>{monthLabel(m).name}: {f!.text.toLowerCase()}</span>
              ))}
            </span>
          )}
        </span>
        <span className="pb-bar-act no-print">
          <PlanPdfButton title={`${clientName} planning ${rangeLabel(first)}`} />
          {canEdit && <RadarNoteButton clientId={clientId} draft={draft} to={contacts.map((c) => c.display_name)} />}
        </span>
      </div>

      <div className="pb-nav">
        <span className="pb-range">
          <Link className="btn sm line" href={href(addMonths(first, -1))} aria-label="Earlier months">‹</Link>
          <b>{rangeLabel(first)}</b>
          <Link className="btn sm line" href={href(addMonths(first, 1))} aria-label="Later months">›</Link>
        </span>
        {first !== addMonths(thisMonth, 1) && <Link className="note" href={href(addMonths(thisMonth, 1))}>Back to now</Link>}
        <span className="pb-chips" role="group" aria-label="Jump to a quarter">
          {quarterChips.map((c) => (
            <Link key={c} className="pb-chip" aria-current={c === q ? "true" : undefined} href={href(quarterStart(c))}>
              {quarterName(c)}{c === quarterOf(thisMonth) && <small> now</small>}
            </Link>
          ))}
        </span>
      </div>

      <section className="pb-quarter" aria-label="Quarter big ideas">
        <div>
          <p className="eyebrow">{quarterName(q)} · big ideas</p>
          <h3>{quarter?.theme ?? "No theme yet"}</h3>
          <p className="note">{quarter?.summary ?? "Set the theme and 3 big ideas at quarter planning."}</p>
          <p className={`pb-due ${!quarter?.theme && monthsBetween(thisMonth, quarterPlanningMonth(q)) < 0 ? "late" : ""}`}>
            Quarter planning: week 4 of {monthLabel(quarterPlanningMonth(q)).name} ({weekLabel(weeksOf(quarterPlanningMonth(q))[3])}), before the {monthLabel(quarterStart(q)).name} strategy call
          </p>
          {canEdit && <div style={{ marginTop: 10 }}><QuarterButton clientId={clientId} quarter={q} name={quarterName(q)} data={quarter} /></div>}
        </div>
        <div className="pb-bigs">
          {(quarter?.big_ideas ?? []).map((b, i) => (
            <div key={i} className="pb-big"><b>{b.title}</b>{b.when && <span>{b.when}</span>}</div>
          ))}
          {plans.filter((p) => p.big_idea && quarterOf(p.month) === q && !(quarter?.big_ideas ?? []).some((b) => b.title === p.title)).map((p) => (
            <div key={p.id} className="pb-big"><b>{p.title}</b><span>{monthLabel(p.month).name} · plan</span></div>
          ))}
          {!(quarter?.big_ideas ?? []).length && !plans.some((p) => p.big_idea && quarterOf(p.month) === q) && <p className="note">No big ideas yet.</p>}
        </div>
      </section>

      <div className="pb-board">
        {months.map((m) => {
          const off = monthsBetween(thisMonth, m);
          const stage = stageFor(off, thisMonth);
          const mine = plans.filter((p) => p.month === m);
          const flag = monthFlag(off, mine);
          const l = monthLabel(m);
          const evs = events.filter((e) => monthOf(e.event_date) === m);
          const todos = looseTodos.filter((t) => monthOf(dayOf(t.due_at!, timeZone)) === m);
          return (
            <section key={m} className={`pb-col ${off < 0 ? "past" : ""}`} aria-label={`${l.name} ${l.year}`}>
              <div className="pb-st"><b>{stage.team}</b>{flag && <span className={`pb-pill ${flag.tone}`}>{flag.text}</span>}</div>
              <h3>{l.name} <span>{l.year}</span></h3>
              <p className="pb-job">{stage.job}</p>
              {stage.due && <p className="pb-due">{stage.due}</p>}

              {mine.map((p) => {
                const pt = tasksOf(p.id);
                const done = pt.filter((t) => t.status === "done").length;
                const late = pt.filter((t) => t.status !== "done" && t.due_at && new Date(t.due_at).getTime() < Date.now()).length;
                return (
                  <details key={p.id} className="pb-plan">
                    <summary>
                      <span className="pb-k"><span>{KIND_LABEL[p.kind]}{p.big_idea ? " · Big idea" : ""}</span><span>{p.shared ? "Shared" : "Internal"}</span></span>
                      <b>{p.title}</b>
                      <span className="pb-m">
                        <span><i className={`pb-dot ${p.status}`} />{STATUS_LABEL[p.status]}</span>
                        {p.owner_id ? <span>{names.get(p.owner_id) ?? "Former teammate"}</span> : off > 0 && off <= 4 ? <span className="pb-late">No owner</span> : null}
                        {p.dates && <span>{p.dates}</span>}
                      </span>
                      {p.result ? <span className="pb-m"><span className="pb-good">{p.result}</span></span>
                        : pt.length ? <>
                          <span className="pb-m"><span>{done} of {pt.length} tasks</span>{late > 0 && <span className="pb-late">{late} overdue</span>}</span>
                          <span className="pb-progress"><i style={{ width: `${(done / pt.length) * 100}%` }} /></span>
                        </> : <span className="pb-m"><span>No tasks yet</span></span>}
                    </summary>
                    <div className="pb-more">
                      {p.note && <p className="pb-plan-note">{p.note}</p>}
                      {pt.map((t) => {
                        const forClient = isClientFacing(t);
                        const overdue = t.status !== "done" && t.due_at && new Date(t.due_at).getTime() < Date.now();
                        const who = t.client_assignee_id ? names.get(t.client_assignee_id) ?? "Client" : t.assignee_id ? names.get(t.assignee_id) ?? "Former teammate" : forClient ? clientName : "";
                        return (
                          <Link key={t.id} href={`/team/tasks/${t.id}`} scroll={false} className={`pb-t ${forClient ? "client" : ""}`}>
                            <span className={`pb-box ${t.status === "done" ? "on" : ""}`} aria-label={t.status === "done" ? "Done" : "Open"}>{t.status === "done" ? "✓" : ""}</span>
                            <span>{t.title}<small>{forClient ? `Client to-do · ${who}` : who}{overdue ? " · overdue" : ""}</small></span>
                            <em className={overdue ? "pb-late" : ""}>{t.due_at ? shortDay(t.due_at, timeZone) : "No date"}</em>
                          </Link>
                        );
                      })}
                      {canEdit && (
                        <div className="pb-acts">
                          <NewTask clients={[{ id: clientId, name: clientName }]} people={taskPeople} clientId={clientId} plan={{ id: p.id, title: p.title }} label="+ Task" />
                          <NewTask clients={[{ id: clientId, name: clientName }]} people={taskPeople} clientId={clientId} plan={{ id: p.id, title: p.title }} label="+ Client to-do" forClient />
                          {p.status !== "confirmed" && (
                            <form action={quickPlan}><input type="hidden" name="client" value={clientId} /><input type="hidden" name="id" value={p.id} /><input type="hidden" name="status" value="confirmed" /><button className="btn sm line">Confirm</button></form>
                          )}
                          <form action={quickPlan}><input type="hidden" name="client" value={clientId} /><input type="hidden" name="id" value={p.id} /><input type="hidden" name="month" value={addMonths(p.month, 1)} /><button className="btn sm line">Push to {monthLabel(addMonths(p.month, 1)).name}</button></form>
                          <PlanButton clientId={clientId} month={m} months={monthChoices} plan={p} people={team} label="Edit" className="btn sm line" />
                          <form action={deletePlan}><input type="hidden" name="client" value={clientId} /><input type="hidden" name="id" value={p.id} /><button className="linkbtn note">Remove</button></form>
                        </div>
                      )}
                    </div>
                  </details>
                );
              })}

              {todos.map((t) => (
                <Link key={t.id} href={`/team/tasks/${t.id}`} scroll={false} className="pb-item todo">
                  <span className="pb-k"><span>Needed from client</span></span>
                  <b>{t.title}</b>
                  <span className="pb-m">Due {shortDay(t.due_at!, timeZone)}</span>
                </Link>
              ))}

              {evs.map((e) => (
                <Link key={e.id} href={`/team/clients/${clientId}#events`} className="pb-item event">
                  <span className="pb-k"><span>Their event</span></span>
                  <b>{e.title}</b>
                  <span className="pb-m">{eventDay(e.event_date)}{e.event_time ? ` · ${eventTime(e.event_time)}` : ""}</span>
                </Link>
              ))}


              {!mine.length && !todos.length && !evs.length && <p className="pb-job">{off >= 3 ? "Bring ideas they didn't ask for." : "Nothing here yet."}</p>}
              {canEdit && off >= 0 && (
                <div className="pb-adds">
                  <PlanButton clientId={clientId} month={m} months={monthChoices} people={team} label="+ Plan" className="pb-add" />
                  <EventButton clientId={clientId} clientName={clientName} events={events} today={today} month={m} />
                </div>
              )}
            </section>
          );
        })}
      </div>

      <div className="pb-legend">
        <span><i />Plan (click to open its tasks)</span>
        <span><i className="todo" />Client to-do</span>
        <span><i className="event" />Their event, from their Events page</span>
        <span className="note">Plans marked &ldquo;Shared&rdquo; show on {clientName}&apos;s Planning page.</span>
      </div>
      {/* Months outside the four shown, so nothing planned is out of sight. */}
      {(() => {
        const elsewhere = plans.filter((p) => p.month < first || p.month >= end).filter((p) => p.month >= thisMonth);
        return elsewhere.length ? (
          <p className="note">Also planned: {elsewhere.map((p, i) => (
            <span key={p.id}>{i ? ", " : ""}<Link href={href(p.month)}>{p.title} ({monthLabel(p.month).name})</Link></span>
          ))}</p>
        ) : null;
      })()}
    </div>
  );
}
