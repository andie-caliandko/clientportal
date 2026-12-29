import Link from "next/link";
import { RatingPill } from "../clients/[id]/HealthTab";
import { periodStart } from "@/lib/goals";
import { GoalTile } from "../goals/GoalForms";
import { getDueDates, googleStatus, isPersonalCalendar } from "@/lib/google";
import { loadHealth } from "@/lib/healthData";
import { describeDueDates } from "@/lib/rhythm";
import { isSocial, serviceLabel } from "@/lib/services";
import { requireTeam } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { isClientFacing, isOldApprovalReminder } from "@/lib/tasks";
import { loadTeamDocs } from "@/lib/teamDocs";
import type { Task } from "@/lib/types";
import { DocPreview } from "../DocPreview";
import { TaskCheck } from "../TaskMoves";

export const dynamic = "force-dynamic";

const when = (d: number) => (d === 0 ? "Today" : d === 1 ? "Tomorrow" : `In ${d} days`);

/** A teammate's own dashboard: what needs them today, their accounts, their week, the due dates and their goals. */
export default async function Dashboard() {
  const { agency, userId, member } = await requireTeam();
  const tz = agency.timezone;
  const now = new Date();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now);
  const dayOf = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);
  const inDays = (n: number) => dayOf(new Date(now.getTime() + n * 86_400_000));
  const supabase = await createClient();
  const month = today.slice(0, 7);

  const [{ data: taskRows }, { data: clientRows }, { data: cals }, { data: shoots }, { data: goals }, google, { docs }] = await Promise.all([
    supabase.from("tasks").select("*").neq("status", "done").or(`show_from.is.null,show_from.lte.${now.toISOString()}`).order("due_at", { ascending: true, nullsFirst: false }),
    supabase.from("clients").select("id, name, services, health_tracked, account_manager_id").is("archived_at", null).eq("account_manager_id", userId).order("name"),
    supabase.from("content_calendars").select("client_id, month, status, due_at").gte("month", `${month}-01`).order("month"),
    supabase.from("content_shoots").select("id, client_id, shoot_date, start_time, location, clients!inner(name, account_manager_id, archived_at)")
      .eq("status", "scheduled").gte("shoot_date", today).lte("shoot_date", inDays(7)).is("clients.archived_at", null).order("shoot_date"),
    supabase.from("team_goals").select("id, title, target, progress, done, note").eq("agency_id", agency.id).eq("user_id", userId).eq("period", "month").eq("period_start", periodStart(today, "month")).order("created_at"),
    googleStatus(agency.id),
    loadTeamDocs(agency.id, userId),
  ]);
  const accounts = clientRows ?? [];
  const accountIds = new Set(accounts.map((c) => c.id));
  const { health } = accounts.length ? await loadHealth(supabase, [...accountIds]) : { health: new Map() };
  const dueDates = google.calendarId && !isPersonalCalendar(google.calendarId)
    ? describeDueDates(await getDueDates(agency.id, new Date(`${today}T00:00:00Z`).toISOString(), new Date(now.getTime() + 21 * 86_400_000).toISOString()), tz).filter((d) => d.daysAway >= 0).slice(0, 6)
    : [];

  // Shoots on accounts they manage, in the next week.
  // Their tasks: assigned to them, or sent to a client by them (they follow up on it).
  const mine = ((taskRows ?? []) as Task[]).filter((t) => (t.assignee_id === userId || (!t.assignee_id && t.created_by === userId)) && !isOldApprovalReminder(t));
  const overdue = mine.filter((t) => t.due_at && new Date(t.due_at).getTime() < now.getTime());
  const dueToday = mine.filter((t) => t.due_at && new Date(t.due_at).getTime() >= now.getTime() && dayOf(new Date(t.due_at)) === today);
  const waiting = mine.filter(isClientFacing);
  const thisWeek = mine.filter((t) => t.due_at && new Date(t.due_at).getTime() >= now.getTime() && dayOf(new Date(t.due_at)) <= inDays(7)).slice(0, 5);
  const myShoots = (shoots ?? []).filter((s) => (s.clients as unknown as { account_manager_id: string | null }).account_manager_id === userId);

  // The admin "Show" picker on Tasks starts on Everyone, so links from here ask for their own tasks.
  const tasksLink = (lane?: string) => `/team${member.role === "admin" ? "?who=me" : ""}${lane ? `#lane-${lane}` : "#board"}`;
  const calFor = (cid: string) => (cals ?? []).find((c) => c.client_id === cid && c.month.slice(0, 7) === month);
  const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: tz, weekday: "short" });
  const monthName = new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long" });
  const accountLine = (c: (typeof accounts)[number]) => {
    if (!isSocial(c.services)) return (c.services ?? []).map(serviceLabel).join(", ") || "No services picked yet";
    const cal = calFor(c.id);
    if (!cal) return `${monthName} calendar not sent yet`;
    if (cal.status === "pending") return `${monthName} calendar waiting on client · due ${shortDay(cal.due_at)}`;
    return `${monthName} calendar ${cal.status === "approved" ? "approved" : "approved automatically"}`;
  };
  const hour = +new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(now);
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const summary = [
    dueToday.length ? `${dueToday.length} task${dueToday.length === 1 ? "" : "s"} due today` : null,
    overdue.length ? `${overdue.length} overdue` : null,
  ].filter(Boolean);

  return (
    <section style={{ display: "grid", gap: 18 }}>
      <div className="hello">
        <p className="eyebrow">{agency.brand.shortName ?? agency.name} · Dashboard</p>
        <h1>{hello}, <em>{member.display_name.split(" ")[0]}.</em></h1>
        <p>{summary.length ? `You have ${summary.join(" and ")}.` : "You're all caught up. Nice work."}</p>
      </div>

      <div className="stats">
        <Link className={`stat ${overdue.length ? "crit" : ""}`} href={tasksLink("overdue")}><b>{overdue.length}</b><span>Overdue</span></Link>
        <Link className={`stat ${dueToday.length ? "warn" : ""}`} href={tasksLink("today")}><b>{dueToday.length}</b><span>Due today</span></Link>
        <Link className="stat" href={tasksLink("waiting")}><b>{waiting.length}</b><span>Waiting on clients</span></Link>
        <Link className="stat" href="/team/clients"><b>{accounts.length}</b><span>Your accounts</span></Link>
      </div>

      {/* Goals: their own bright box under the four tiles. */}
      <section className="dash-goals" aria-labelledby="h-goals">
        <div className="dash-goals-head">
          <div>
            <p className="eyebrow">Your goals</p>
            <h2 id="h-goals">{monthName}</h2>
          </div>
          <span className="dash-goals-count">
            {(goals ?? []).length ? <><b>{(goals ?? []).filter((g) => g.done).length}</b> of {(goals ?? []).length} done</> : null}
            <Link className="btn sm line" href="/team/goals">{(goals ?? []).length ? "All goals" : "Add your goals"}</Link>
          </span>
        </div>
        {(goals ?? []).length ? (
          <ul className="dash-goal-list">
            {(goals ?? []).map((g) => <GoalTile key={g.id} goal={{ ...g, note: g.note ?? null }} start={periodStart(today, "month")} />)}
          </ul>
        ) : <p className="dash-goals-empty">No goals for {monthName} yet. Set two or three you want to hit this month.</p>}
      </section>

      {docs.length > 0 && (
        <section className="panel" aria-labelledby="h-docs">
          <h2 id="h-docs">Your focus areas &amp; documents</h2>
          {docs.map((d) => (
            <details key={d.id} className="history-fold">
              <summary><b>{d.title}</b><span className="note">Added {new Date(d.created_at).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" })} · open to read</span></summary>
              <DocPreview title={d.title} fileName={d.file_name} url={d.url} />
              {d.url && <p className="note" style={{ marginTop: 8 }}><a href={d.url} target="_blank" rel="noreferrer">Open in a new tab</a></p>}
            </details>
          ))}
        </section>
      )}

      <div className="cgrid pairs">
        <div className="panel dash-accounts">
          <div className="sec-head"><h2>Your accounts</h2><Link className="note" href="/team/clients">All clients →</Link></div>
          {accounts.length ? (
            <ul className="list">
              {accounts.map((c) => {
                const h = health.get(c.id);
                return (
                  <li key={c.id}>
                    <span><Link href={`/team/clients/${c.id}`}><b>{c.name}</b></Link><br /><span className="note">{accountLine(c)}</span></span>
                    <span className="r">{isSocial(c.services) && c.health_tracked !== false
                      ? (h ? <Link href={`/team/clients/${c.id}?tab=health`}><RatingPill rating={h.rating} /></Link> : <span className="note">No scorecard yet</span>)
                      : <span className="note">—</span>}</span>
                  </li>
                );
              })}
            </ul>
          ) : <p className="note">You aren&apos;t the account manager on any clients yet.</p>}
        </div>

        <div className="dash-right">
        <div className="panel">
          <div className="sec-head"><h2>This week</h2><Link className="note" href={tasksLink("week")}>All tasks →</Link></div>
          {thisWeek.length || myShoots.length ? (
            <ul className="list">
              {myShoots.map((s) => (
                <li key={s.id}>
                  <span><b>Content shoot · {(s.clients as unknown as { name: string }).name}</b><br /><span className="note">{[s.start_time, s.location].filter(Boolean).join(" · ") || "Time to be set"}</span></span>
                  <span className="r note">{new Date(`${s.shoot_date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })}</span>
                </li>
              ))}
              {thisWeek.map((t) => (
                <li key={t.id} data-task-row={t.id} className="dash-task">
                  <span className="dash-task-main">
                    {member.role !== "creator" && <TaskCheck id={t.id} title={t.title} forClient={!!t.client_assignee_id} />}
                    <Link href={`/team/tasks/${t.id}`} scroll={false}><b>{t.title}</b></Link>
                  </span>
                  <span className="r note">{dayOf(new Date(t.due_at!)) === today ? "Today" : shortDay(t.due_at!)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="note">Nothing else due in the next 7 days.</p>}

        </div>
          {google.calendarId && (
            <section className="panel dash-due" aria-labelledby="h-due">
              <div className="sec-head"><h2 id="h-due">C&amp;K Due Dates</h2><span className="note">Next three weeks</span></div>
              {dueDates.length ? (
                <ul className="list">
                  {dueDates.map((d) => (
                    <li key={d.id} className={d.daysAway <= 3 ? "soon" : ""}>
                      <span><b>{d.title}</b></span>
                      <span className={`r ${d.daysAway <= 3 ? "pill warn" : "note"}`}>{d.label} · {when(d.daysAway)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="note">Nothing due in the next three weeks.</p>}
            </section>
          )}
        </div>
      </div>

    </section>
  );
}
