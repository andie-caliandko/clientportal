import { memberColors } from "@/lib/memberColors";
import { requireTeam } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { loadTaskPeople } from "@/lib/taskPeople";
import type { Task } from "@/lib/types";
import { getDueDates, googleStatus, isPersonalCalendar } from "@/lib/google";
import { describeDueDates, monthKey, weekOfMonth, weekRange } from "@/lib/rhythm";
import { RhythmPanel } from "./RhythmPanel";
import { ApprovalCard, TaskCard } from "./TaskCard";
import { WhoSelect } from "./TaskFilter";
import { AutoRefresh } from "./AutoRefresh";
import { DragBoard, DragCard, DropColumn } from "./DragBoard";
import { NewTask } from "./TeamForms";
import { isClientFacing, isOldApprovalReminder } from "@/lib/tasks";

// The board sorts itself by date: tasks move left as their due date gets closer.
const LANES = [
  { key: "recent", label: "Recently Assigned", empty: "Nothing new in the last two days." },
  { key: "overdue", label: "Overdue", empty: "Nothing overdue. Nice." },
  { key: "today", label: "Due Today", empty: "Nothing due today." },
  { key: "week", label: "Next 7 Days", empty: "Nothing due this week." },
  { key: "later", label: "Due Later", empty: "Nothing further out." },
  { key: "waiting", label: "Waiting On Client", empty: "Nothing waiting on clients." },
] as const;
type Lane = (typeof LANES)[number]["key"];

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ who?: string }> }) {
  const { agency, userId, member } = await requireTeam();
  const canEdit = member.role !== "creator";
  const { who: whoParam } = await searchParams;
  // Admins start on everyone's tasks and can narrow to one person (or their own); everyone else sees their own.
  const who = member.role === "admin" ? whoParam || "all" : "me";
  const supabase = await createClient();
  const monthStart = new Date(`${monthKey(agency.timezone)}T00:00:00Z`);
  const horizon = new Date(monthStart.getTime() + 75 * 86_400_000);
  const [{ data: tasks }, { data: clients }, { data: members }, people, { data: checks }, dueEvents, google, { data: openApprovalRows }] = await Promise.all([
    // Recurring tasks stay hidden until a little before they're due.
    supabase.from("tasks").select("*").neq("status", "done").or(`show_from.is.null,show_from.lte.${new Date().toISOString()}`).order("due_at", { ascending: true, nullsFirst: false }),
    supabase.from("clients").select("id, name").is("archived_at", null).order("name"),
    supabase.from("agency_members").select("user_id, display_name").eq("agency_id", agency.id),
    loadTaskPeople(supabase, agency.id, userId),
    supabase.from("rhythm_checks").select("user_id, week, item").eq("agency_id", agency.id).eq("month", monthKey(agency.timezone)),
    getDueDates(agency.id, monthStart.toISOString(), horizon.toISOString()),
    googleStatus(agency.id),
    supabase.from("content_calendars").select("id, client_id, month, rella_url, due_at, clients!inner(archived_at)").eq("status", "pending").is("clients.archived_at", null).order("due_at"),
  ]);
  const pendingCals = (openApprovalRows ?? []) as { id: string; client_id: string; month: string; rella_url: string; due_at: string }[];
  const openApprovals = pendingCals.length;
  // My own check-offs. Admins also get everyone else's rows (RLS), for the progress circles.
  const rhythmChecks = Object.fromEntries((checks ?? []).filter((c) => c.user_id === userId).map((c) => [`${c.week}-${c.item}`, true]));
  const rhythm = agency.monthly_rhythm ?? [];
  const currentWeek = weekOfMonth(agency.timezone);
  const weekTotal = rhythm.find((w) => w.week === currentWeek)?.items.length ?? 0;
  const soFarTotal = rhythm.filter((w) => w.week <= currentWeek).reduce((n, w) => n + w.items.length, 0);
  const teamProgress = member.role === "admin"
    ? (members ?? []).map((m) => {
        const mine = (checks ?? []).filter((c) => c.user_id === m.user_id);
        return {
          id: m.user_id,
          name: m.display_name,
          weekDone: mine.filter((c) => c.week === currentWeek).length,
          weekTotal,
          soFarDone: mine.filter((c) => c.week <= currentWeek).length,
          soFarTotal,
          items: mine.filter((c) => c.week === currentWeek).map((c) => c.item),
        };
      })
    : null;

  const clientName = Object.fromEntries((clients ?? []).map((c) => [c.id, c.name]));
  const names = new Map<string, string>((members ?? []).map((m) => [m.user_id, m.display_name]));
  const colors = memberColors((members ?? []).map((m) => m.user_id));
  Object.values(people.contacts).flat().forEach((c) => names.set(c.user_id, c.display_name));
  // Archived clients drop off the board.
  // Someone's tasks: assigned to them, or sent to a client by them (they follow up on it).
  const isFor = (t: Task, id: string) => t.assignee_id === id || (!t.assignee_id && t.created_by === id);
  const forWho = ((tasks ?? []) as Task[]).filter((t) => (!t.client_id || t.client_id in clientName) && !isOldApprovalReminder(t)).filter((t) => who === "all" || isFor(t, who === "me" ? userId : who));

  const now = Date.now();
  const dayOf = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: agency.timezone }).format(d);
  const todayKey = dayOf(new Date());
  const weekEnd = dayOf(new Date(now + 6 * 86_400_000));
  const overdue = (t: Task) => !!t.due_at && new Date(t.due_at).getTime() < now;
  const isToday = (t: Task) => !!t.due_at && !overdue(t) && dayOf(new Date(t.due_at)) === todayKey;
  const inWeek = (t: Task) => !!t.due_at && dayOf(new Date(t.due_at)) <= weekEnd;
  // Which lane a task sits in. Waiting on the client wins, then lateness, then new, then the date.
  const twoDaysAgo = now - 2 * 86_400_000;
  const laneOf = (t: Task): Lane => {
    if (t.status === "waiting" || isClientFacing(t)) return "waiting";
    if (overdue(t)) return "overdue";
    if (isToday(t)) return "today";
    if (Date.parse(t.created_at) >= twoDaysAgo) return "recent";
    if (inWeek(t)) return "week";
    return "later";
  };
  const byDue = (a: Task, b: Task) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999");
  const lanes = Object.fromEntries(LANES.map((l) => [l.key, [] as Task[]])) as Record<Lane, Task[]>;
  for (const t of forWho) lanes[laneOf(t)].push(t);
  for (const k of Object.keys(lanes) as Lane[]) lanes[k].sort(k === "recent" ? (a, b) => b.created_at.localeCompare(a.created_at) : byDue);
  const approvals = pendingCals.filter((c) => c.client_id in clientName);

  return (
    <section style={{ display: "grid", gap: 22 }}>
      <div className="top">
        <div>
          <p className="eyebrow">{agency.brand.shortName ?? agency.name} · Week {currentWeek}</p>
          <h1 style={{ marginTop: 6 }}>Tasks</h1>
        </div>
        <div className="row" style={{ alignItems: "center", gap: 12 }}>
        {member.role === "admin" && (
          <WhoSelect value={who} options={[{ value: "all", label: "Everyone" }, { value: "me", label: "Me" }, ...(members ?? []).filter((m) => m.user_id !== userId).map((m) => ({ value: m.user_id, label: m.display_name }))]} />
        )}
          {canEdit && <NewTask clients={clients ?? []} people={people} />}
        </div>
      </div>

      <RhythmPanel rhythm={rhythm} current={currentWeek} teamProgress={teamProgress}
        ranges={Object.fromEntries([1, 2, 3, 4].map((w) => [w, weekRange(w, agency.timezone)]))}
        checks={rhythmChecks} canEdit
        dueDates={describeDueDates(dueEvents, agency.timezone)} calendarName={google.calendarId && !isPersonalCalendar(google.calendarId) ? google.calendarName : null} />

      <div className="stats">
        <a className={`stat ${lanes.today.length ? "warn" : ""}`} href="#lane-today"><b>{lanes.today.length}</b><span>Due today</span></a>
        <a className={`stat ${lanes.overdue.length ? "crit" : ""}`} href="#lane-overdue"><b>{lanes.overdue.length}</b><span>Overdue</span></a>
        <a className="stat" href="#lane-waiting"><b>{lanes.waiting.length}</b><span>Waiting on clients</span></a>
        <a className="stat" href="#lane-waiting"><b>{openApprovals ?? 0}</b><span>Content approvals open</span></a>
      </div>

      {!canEdit && <p className="note">You have view-only access. You can see tasks on your clients but can&apos;t change them.</p>}
      <div id="board" style={{ scrollMarginTop: 16 }} />
      <p className="note lanes-hint">The board sorts itself by due date and updates on its own. Slide sideways to see every column.{canEdit && " Check a task off to finish it, or drag it to another column: date columns change the due date."}</p>
      <AutoRefresh />
      <DragBoard enabled={canEdit} className="lanes">
        {LANES.map((lane) => {
          const items = lanes[lane.key];
          const cals = lane.key === "waiting" ? approvals : [];
          const n = items.length + cals.length;
          return (
            <DropColumn status={`lane:${lane.key}`} key={lane.key} id={`lane-${lane.key}`} className={`lane lane-${lane.key}`}>
              <h2>{lane.label}<span>{n}</span></h2>
              {cals.map((c) => (
                <ApprovalCard key={c.id} cal={c} clientName={clientName[c.client_id]} timeZone={agency.timezone} canEdit={canEdit} />
              ))}
              {items.map((t) => (
                <DragCard id={t.id} key={t.id}>
                  <TaskCard task={t} clientName={t.client_id ? clientName[t.client_id] : undefined}
                    personName={(id) => names.get(id)} colorOf={(id) => colors.get(id)} timeZone={agency.timezone} canEdit={canEdit} />
                </DragCard>
              ))}
              {!n && <p className="note lane-empty">{lane.empty}</p>}
            </DropColumn>
          );
        })}
      </DragBoard>
    </section>
  );
}
