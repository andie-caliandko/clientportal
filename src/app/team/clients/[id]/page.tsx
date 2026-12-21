import { loadShoots } from "@/lib/shootsData";
import { Linkify } from "@/app/Linkify";
import { ShootEditor } from "@/app/team/shoots/ShootForms";
import { ShootList } from "@/app/team/shoots/ShootList";
import { slackChannelInfo } from "@/lib/slack";
import { AnswersButton } from "./AnswersButton";
import { formTitle, inOrder, type SentForm } from "@/lib/questionnaires";
import { UploadGroups } from "@/app/portal/UploadGroups";
import { isSocial } from "@/lib/services";
import { ServiceTag } from "../../ServicesPicker";
import { LoginEditor, RemoveLogin, RequestLogins, RevealPassword } from "@/app/logins/LoginForms";
import { loadLogins } from "@/app/logins/data";
import { EventCalendar } from "@/app/events/EventCalendar";
import type { ClientEvent } from "@/lib/events";
import { BriefForm } from "../BriefForm";
import { connectedMembers } from "@/lib/google";
import { inviteReplies, type CallRequest } from "@/lib/calls";
import { CallActions } from "../../calendar/CallRequestForm";
import { cancelCallRequest } from "../../calendar/actions";
import { memberColors } from "@/lib/memberColors";
import { Avatar } from "@/app/Avatar";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatDue } from "@/lib/approval";
import { requireTeam } from "@/lib/session";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { ROLE_LABEL, type Calendar, type ClientUser, type Doc, type Message, type Question, type Role, type Step } from "@/lib/types";
import { archiveClient, deleteBrief, removeClientContact, removeFromClient, replyAsTeam, setAccountManager, setStep } from "../../actions";
import { AddClientContact, EditContactName, AddTeammate, ResendInviteButton, SendLoginLinkButton, SendQuestionnaire, StartProject, SendSavedInvite, EditClientInfo, ClientLogoForm, ConfirmButton, ContractLinkForm, CopyButton, DeleteClientButton, EditCalendar, NewTask, PopupButton, SendCalendarForm, UploadDocForm } from "../../TeamForms";
import { HealthTab } from "./HealthTab";
import { loadHealth } from "@/lib/healthData";
import { weekStart } from "@/lib/health";
import { clientLogoUrl, driveFolderUrl } from "@/lib/links";
import { MessageComposer } from "@/app/portal/MessageComposer";
import { MessageFiles, signAttachments } from "@/app/portal/MessageFiles";
import { ScrollToLatest } from "@/app/portal/ScrollToLatest";
import { FilePreview } from "@/app/portal/FilePreview";
import { ApprovalCard, TaskCard } from "../../TaskCard";
import { loadTaskPeople } from "@/lib/taskPeople";
import type { Task } from "@/lib/types";
import { isClientFacing, isOldApprovalReminder } from "@/lib/tasks";
import { TeamPlanning } from "@/app/planning/TeamPlanning";

// Saving a Drive folder link copies the client's waiting files in the background.
export const maxDuration = 300;

export default async function ClientDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string; answers?: string; tab?: string; restored?: string; invite?: string; brief?: string; layout?: string; from?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { agency, member, userId } = await requireTeam();
  const isAdmin = member.role === "admin";
  // Anyone who can open this page is on the client's team (or an admin); creators are view only.
  const canEdit = member.role !== "creator";
  const supabase = await createClient();
  const { data: client } = await supabase.from("clients").select("*").eq("id", id).maybeSingle();
  if (!client) notFound();
  if (client.archived_at && member.role !== "admin") notFound();

  const [steps, status, cals, docs, people, messages, questions, answers, manager, teamRows, allMembers, tasks, taskPeople, uploads, callRows, linked, briefRows, sentRows] = await Promise.all([
    supabase.from("onboarding_steps").select("*").eq("agency_id", agency.id).order("position"),
    supabase.from("client_step_status").select("step_id, completed_at, skipped").eq("client_id", id),
    supabase.from("content_calendars").select("*").eq("client_id", id).order("sent_at", { ascending: false }),
    supabase.from("documents").select("*").eq("client_id", id).order("created_at", { ascending: false }),
    supabase.from("client_users").select("*").eq("client_id", id),
    supabase.from("messages").select("*").eq("client_id", id).order("created_at", { ascending: false }).limit(100),
    supabase.from("questions").select("*").eq("agency_id", agency.id).order("position"),
    supabase.from("answers").select("question_id, body").eq("client_id", id),
    client.account_manager_id
      ? supabase.from("agency_members").select("display_name").eq("user_id", client.account_manager_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("client_team").select("user_id").eq("client_id", id),
    supabase.from("agency_members").select("user_id, display_name, role, avatar_path").eq("agency_id", agency.id).order("display_name"),
    supabase.from("tasks").select("*").eq("client_id", id).order("created_at", { ascending: false }).limit(50),
    loadTaskPeople(supabase, agency.id, userId),
    supabase.from("uploads").select("id, kind, file_name, storage_path, drive_file_id, note, created_at").eq("client_id", id).order("created_at", { ascending: false }).limit(300),
    supabase.from("call_requests").select("*").eq("client_id", id).neq("status", "cancelled").order("created_at", { ascending: false }).limit(10),
    connectedMembers(agency.id),
    supabase.from("client_briefs").select("*").eq("client_id", id).order("created_at", { ascending: false }),
    supabase.from("client_questionnaires").select("form, sent_at, submitted_at").eq("client_id", id),
  ]);
  const briefs = (briefRows.data ?? []) as { id: string; title: string; notes: string | null; url: string | null; file_path: string | null; file_name: string | null; created_by: string | null; created_at: string }[];
  const uploadRows = uploads.data ?? [];
  const calls = (callRows.data ?? []) as CallRequest[];
  // File links and invite replies from Google, all at once.
  const briefPaths = briefs.map((b) => b.file_path).filter(Boolean) as string[];
  const [messageFileUrls, signedUploads, replyList, signedBriefs] = await Promise.all([
    signAttachments(supabase, (messages.data ?? []) as Message[]),
    uploadRows.length ? supabase.storage.from("uploads").createSignedUrls(uploadRows.map((u) => u.storage_path), 60 * 60) : Promise.resolve({ data: [] as { path: string | null; signedUrl: string }[] }),
    Promise.all(
      calls.filter((c) => c.kind === "invite" && c.status === "booked" && c.event_end && new Date(c.event_end).getTime() > Date.now())
        .map(async (c) => [c.id, await inviteReplies(c)] as const),
    ),
    briefPaths.length ? supabase.storage.from("briefs").createSignedUrls(briefPaths, 60 * 60) : Promise.resolve({ data: [] as { path: string | null; signedUrl: string }[] }),
  ]);
  const briefLinks = new Map((signedBriefs.data ?? []).map((u) => [u.path, u.signedUrl]));
  const uploadLinks = new Map<string | null, string>((signedUploads.data ?? []).filter((u) => u.signedUrl).map((u) => [u.path, u.signedUrl as string]));
  const replies = new Map(replyList);
  const names = new Map<string, string>(members0(allMembers.data));
  ((people.data ?? []) as ClientUser[]).forEach((p) => names.set(p.user_id, p.display_name));
  const allTasks = (tasks.data ?? []) as Task[];
  // Overdue first, then soonest due, then no date.
  const openTasks = allTasks.filter((t) => t.status !== "done" && !isOldApprovalReminder(t) && (!t.show_from || new Date(t.show_from).getTime() <= Date.now())).sort((a, b) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999"));
  const pendingCals = ((cals.data ?? []) as Calendar[]).filter((c) => c.status === "pending");
  // Client-finished tasks, newest first; shown folded so the box stays short.
  const finishedByClient = allTasks.filter((t) => t.status === "done" && t.client_assignee_id)
    .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? "")).slice(0, 8);
  const finishedThisWeek = finishedByClient.filter((t) => t.completed_at && Date.now() - new Date(t.completed_at).getTime() < 7 * 86400000).length;
  const onTeam = new Set((teamRows.data ?? []).map((t) => t.user_id));
  // Tasks made from a plan show which plan, in the task boxes below.
  const planIds = [...new Set(allTasks.map((t) => t.plan_id).filter(Boolean))] as string[];
  const { data: planRows } = planIds.length ? await supabase.from("client_plans").select("id, title").in("id", planIds) : { data: [] as { id: string; title: string }[] };
  const planTitles = new Map((planRows ?? []).map((p) => [p.id, p.title]));
  const members = (allMembers.data ?? []) as { user_id: string; display_name: string; role: Role; avatar_path: string | null }[];
  const colors = memberColors(members.map((m) => m.user_id));
  const photoOf = (m: Message) => members.find((x) => x.user_id === m.author_id)?.avatar_path ?? (m.author_kind === "team" ? members.find((x) => x.display_name === m.author_name)?.avatar_path : null);
  // Account managers and creators added here show to the client; admins never do
  // (unless an admin is the account manager). Admins can open every account anyway.
  const accountTeam = members.filter((m) => onTeam.has(m.user_id) && (m.role !== "admin" || m.user_id === client.account_manager_id));
  // The linked Slack channel's name, so a wrong link is easy to spot.
  const slackInfo = client.slack_channel_id ? await slackChannelInfo(client.slack_channel_id) : null;
  // Upcoming content shoots for this client.
  const shoots = await loadShoots(supabase, new Intl.DateTimeFormat("en-CA", { timeZone: agency.timezone }).format(new Date()), client.id);
  // Shared account logins (no passwords) and who last revealed each one.
  const canReveal = isAdmin || client.account_manager_id === userId;
  const logins = await loadLogins(client.id);
  // What the client put on their portal calendar.
  const { data: eventRows } = await supabase.from("client_events").select("id, title, event_date, event_time, note").eq("client_id", client.id).order("event_date");
  const todayHere = new Intl.DateTimeFormat("en-CA", { timeZone: agency.timezone }).format(new Date());
  const { data: revealRows } = logins.length
    ? await createAdminClient().from("client_login_reveals").select("login_id, user_id, revealed_at").eq("client_id", client.id).order("revealed_at", { ascending: false }).limit(200)
    : { data: [] as { login_id: string; user_id: string; revealed_at: string }[] };
  const lastReveal = new Map<string, { user_id: string; revealed_at: string }>();
  for (const r of revealRows ?? []) if (!lastReveal.has(r.login_id)) lastReveal.set(r.login_id, r);
  const otherAdmins = members.filter((m) => m.role === "admin" && m.user_id !== client.account_manager_id);
  const addable = members.filter((m) => m.role !== "admin" && !onTeam.has(m.user_id));

  const done = new Map((status.data ?? []).map((s) => [s.step_id, s.completed_at]));
  // Steps taken off this client's checklist: they count as finished but say so.
  const removed = new Set((status.data ?? []).filter((s) => s.skipped).map((s) => s.step_id));
  // Onboarding steps the client still has to do, shown with their tasks until they're all done.
  const allSteps = (steps.data ?? []) as Step[];
  const stepsLeft = allSteps.filter((s) => !done.has(s.id));
  // Who can host a client call: the account manager, teammates on the account, and admins.
  const hosts = members
    .filter((m) => m.role !== "creator" && (m.role === "admin" || onTeam.has(m.user_id) || m.user_id === client.account_manager_id))
    .map((m) => ({ user_id: m.user_id, display_name: m.display_name, connected: linked.has(m.user_id) }));
  const defaultHost = (client.account_manager_id && hosts.find((h) => h.user_id === client.account_manager_id && h.connected)?.user_id) || hosts.find((h) => h.connected)?.user_id || userId;
  const todayStr = new Intl.DateTimeFormat("en-CA", { timeZone: agency.timezone }).format(new Date());
  const plusDays = (n: number) => new Date(Date.parse(`${todayStr}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const answerBy = Object.fromEntries((answers.data ?? []).map((a) => [a.question_id, a.body]));
  const tz = agency.timezone;
  const short = (d: string) => new Date(d).toLocaleString("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const monthName = (m: string) => new Date(`${m}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

  const portalLink = `${process.env.NEXT_PUBLIC_SITE_URL}/login?client=${client.slug}`;
  const logo = clientLogoUrl(client.logo_path);
  const headActions = (
    <div className="head-actions">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {logo && <img className="head-logo" src={logo} alt={`${client.name} logo`} />}
      <CopyButton text={portalLink} label="Copy portal link" done="Link copied" />
      <Link className="btn sm" href={`/preview/${client.id}`}>View their portal</Link>
      {isAdmin && !client.archived_at && (
        <form action={archiveClient} title="For clients who didn't renew. They get 30 days to download their files, and you can restore them any time.">
          <input type="hidden" name="client" value={client.id} />
          <input type="hidden" name="archive" value="1" />
          <ConfirmButton label="Archive" confirmLabel={`Archive ${client.name}?`} />
        </form>
      )}
    </div>
  );
  // Questionnaires: under Onboarding on today's page, their own card under Questionnaires & files in the new layout.
  // Every questionnaire: the ones sent by project, plus any answered before questionnaires were sent that way.
  const sentList = (sentRows.data ?? []) as SentForm[];
  const answeredEarlier = [...new Set(((questions.data ?? []) as Question[]).filter((q) => answerBy[q.id]).map((q) => q.form))]
    .filter((f) => !sentList.some((r) => r.form === f))
    .map((f) => ({ form: f, sent_at: null as string | null, submitted_at: null as string | null }));
  const formRows = inOrder([...sentList.map((r) => ({ form: r.form as string, sent_at: r.sent_at as string | null, submitted_at: r.submitted_at })), ...answeredEarlier]);
  // Account health is for social clients only. It appears as soon as Social media is one of their services.
  const social = isSocial(client.services);
  // The planning board: being tested on one client at a time.
  const planning = !!(client as { planning_enabled?: boolean }).planning_enabled;
  const tab = sp.tab === "health" && social ? "health" : sp.tab === "messages" ? "messages" : sp.tab === "planning" && planning ? "planning" : "portal";
  // Portal: the client's work (tasks, briefs, calls, calendars, reports, shoots, files).
  // Client details: onboarding, questionnaires, links and accounts, logo, people, logins, client info and the team.
  const view: "portal" | "details" = ["details", "info", "onboarding"].includes(sp.tab ?? "") ? "details" : "portal";
  const DETAILS = new Set(["onboarding", "info", "logins"]);
  const show = (group: string) => (DETAILS.has(group) ? view === "details" : view === "portal");
  // Where each card sits on Client details: onboarding first, the team last.
  const place = (n: number, wide = false, rows = 1): React.CSSProperties | undefined =>
    view === "details" ? { order: n, ...(wide ? { gridColumn: "1 / -1" } : {}), ...(rows > 1 ? { gridRow: `span ${rows}` } : {}) } : undefined;
  // Order on the Portal tab: content calendar and reports, calls and shoots, client events and files, then briefs across the bottom.
  const pplace = (n: number): React.CSSProperties | undefined => (view === "portal" ? { order: n } : undefined);
  const tabs = (
    <div className="tabs" role="tablist" aria-label="Client sections">
      <Link href={`/team/clients/${client.id}`} role="tab" aria-selected={tab === "portal" && view === "portal"}>Portal</Link>
      {planning && <Link href={`/team/clients/${client.id}?tab=planning`} role="tab" aria-selected={tab === "planning"}>Planning</Link>}
      <Link href={`/team/clients/${client.id}?tab=messages`} role="tab" aria-selected={tab === "messages"}>Messages</Link>
      {social && <Link href={`/team/clients/${client.id}?tab=health`} role="tab" aria-selected={tab === "health"}>Account health · internal</Link>}
      <Link href={`/team/clients/${client.id}?tab=details`} role="tab" aria-selected={tab === "portal" && view === "details"}>Client details</Link>
    </div>
  );
  const tabsRow = (
    <>
      <div className="row client-tabs-row" style={{ alignItems: "center" }}>
        <span className="lyt-new" hidden />
        {tabs}
      </div>
      {view === "details" && tab === "portal" && !isAdmin && <p className="readonly">Admins change client details. You can see everything here, and you can add or edit the account logins.</p>}
    </>
  );

  // Planning: the look-ahead board for this client.
  if (tab === "planning") {
    const manager1 = manager.data?.display_name?.split(" ")[0];
    return (
      <section style={{ display: "grid", gap: 18 }}>
        <Link href="/team/clients" className="note">← All clients</Link>
        <div className="top">
          <div>
            <p className="eyebrow">Account manager: {manager.data?.display_name ?? "Unassigned"}</p>
            <h1 style={{ marginTop: 6 }}>{client.name}</h1>
          </div>
          {headActions}
        </div>
        {tabsRow}
        <TeamPlanning clientId={client.id} clientName={client.name} from={sp.from} today={todayHere} timeZone={tz} canEdit={canEdit}
          events={(eventRows ?? []) as ClientEvent[]} taskPeople={taskPeople} names={names}
          contacts={((people.data ?? []) as ClientUser[]).map((p) => ({ user_id: p.user_id, display_name: p.display_name }))}
          signOff={manager1 ?? member.display_name.split(" ")[0]} />
      </section>
    );
  }

  // Messages: the conversation with the client, on its own tab.
  if (tab === "messages") {
    return (
      <section style={{ display: "grid", gap: 18 }}>
        <Link href="/team/clients" className="note">← All clients</Link>
        <div className="top">
          <div>
            <p className="eyebrow">Account manager: {manager.data?.display_name ?? "Unassigned"}</p>
            <h1 style={{ marginTop: 6 }}>{client.name}</h1>
          </div>
          {headActions}
        </div>
        {tabsRow}
      <div className="panel">
        <h2>Messages</h2>
        <p className="note">These also appear in the client&apos;s Slack channel. Replies in Slack show up in their portal automatically.</p>
        <ScrollToLatest className="thread" style={{ maxHeight: 620 }} latest={messages.data?.[0]?.id}>
          {[...((messages.data ?? []) as Message[])].reverse().map((m) => (
            <div key={m.id} className={`msg ${m.author_kind === "team" ? "me" : ""}`}>
              <Avatar name={m.author_name} path={photoOf(m)} />
              <div className="bubble"><small>{m.author_name} · {short(m.created_at)}</small><Linkify text={m.body} /><MessageFiles files={m.attachments} urls={messageFileUrls} /></div>
            </div>
          ))}
        </ScrollToLatest>
        {canEdit && (
          <MessageComposer folder={`${agency.id}/${client.id}/messages`} placeholder={`Reply to ${client.name}…`} send={replyAsTeam} hidden={{ client: client.id }} />
        )}
      </div>
      </section>
    );
  }

  if (tab === "health") {
    const [{ byClient, health, performance, relationship }, { data: noteRows }] = await Promise.all([
      loadHealth(supabase, [client.id]),
      supabase.from("scorecard_notes").select("week, note").eq("client_id", client.id),
    ]);
    const todayLocal = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    return (
      <section style={{ display: "grid", gap: 18 }}>
        <Link href="/team/clients" className="note">← All clients</Link>
        <div className="top">
          <div>
            <p className="eyebrow">Account manager: {manager.data?.display_name ?? "Unassigned"}</p>
            <h1 style={{ marginTop: 6 }}>{client.name}</h1>
          {(client.services ?? []).length > 0 && (
            <div className="services" style={{ marginTop: 8 }}>{(client.services as string[]).map((s) => <ServiceTag key={s} id={s} />)}</div>
          )}
          </div>
          {headActions}
        </div>
        {tabsRow}
        <div className="row" style={{ alignItems: "center" }}>
          <Link className="btn sm" href={`/team/clients/${client.id}/report`}>Create a report</Link>
          <span className="note">Pick a time frame, then share it with the client or the team.</span>
        </div>
        <HealthTab clientId={client.id} clientName={client.name} kpis={byClient.get(client.id) ?? []}
          health={health.get(client.id) ?? null} performance={performance.get(client.id) ?? null} relationship={relationship.get(client.id) ?? null}
          notes={Object.fromEntries((noteRows ?? []).map((n) => [n.week, n.note]))}
          thisWeek={weekStart(todayLocal)} canEdit={canEdit} tracked={client.health_tracked !== false} />
      </section>
    );
  }

  return (
    <section style={{ display: "grid", gap: 18 }}>
      <Link href="/team/clients" className="note">← All clients</Link>
      <div className="top">
        <div>
          <p className="eyebrow">Account manager: {manager.data?.display_name ?? "Unassigned"}</p>
          <h1 style={{ marginTop: 6 }}>{client.name}</h1>
          {(client.services ?? []).length > 0 && (
            <div className="services" style={{ marginTop: 8 }}>{(client.services as string[]).map((s) => <ServiceTag key={s} id={s} />)}</div>
          )}
        </div>
        {headActions}
      </div>
      {!canEdit && <p className="readonly">View only. Creators can see this account but can&apos;t make changes.</p>}
      {tabsRow}
      {client.archived_at && (
        <div className="readonly" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
          <span>
            Archived on {new Date(client.archived_at).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric", year: "numeric" })}.{" "}
            {client.logins_removed_at
              ? `Their portal closed and their logins were removed on ${new Date(client.logins_removed_at).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" })}.`
              : client.access_ends_at && new Date(client.access_ends_at).getTime() > Date.now()
                ? `Their portal stays open until ${new Date(client.access_ends_at).toLocaleDateString("en-US", { timeZone: tz, month: "long", day: "numeric" })} so they can download what they need, then their logins are removed.`
                : "Their portal is closed."}{" "}
            Everything here is saved.
          </span>
          {isAdmin && (
            <form action={archiveClient}>
              <input type="hidden" name="client" value={client.id} />
              <input type="hidden" name="archive" value="0" />
              <button className="btn sm">Restore client</button>
            </form>
          )}
        </div>
      )}
      {sp.restored && <p className="flash">{client.name} is active again. Their portal is open.</p>}
      {sp.created && sp.invite === "later" && <p className="flash">Client created. Their portal is ready; send the invite under People on their portal when you&apos;re ready.</p>}
      {sp.created && !sp.invite && <p className="flash">Client created. {people.data?.[0]?.display_name ?? "The main contact"} has an invite to set their password.</p>}
      {sp.created && sp.invite === "failed" && <p className="readonly">Client created, but the portal invite didn&apos;t send. Check their email and add them under People on their portal.</p>}
      {sp.brief && <p className="readonly">The project brief didn&apos;t save{sp.brief === "brief-file" ? " (the file didn't upload)" : ""}. Add it under Project briefs below.</p>}

      {/* Tasks in two boxes: the team's on the left, the client's on the right in sage. */}
      {show("tasks") && (
      <div className="cgrid pairs">
        {[
          { key: "team", title: `${agency.brand.shortName ?? agency.name} tasks`, hint: "Only your team sees these.", list: openTasks.filter((t) => !isClientFacing(t)), approvals: [] as Calendar[], onboarding: 0 },
          { key: "client", title: `${client.name} tasks`, hint: "Assigned to the client, or waiting on them.", list: openTasks.filter(isClientFacing), approvals: pendingCals, onboarding: stepsLeft.length },
        ].map((g) => (
          <div className={`panel ${g.key === "client" ? "client-tasks" : ""}`} key={g.key}>
            <div className="sec-head">
              <h2>{g.title}</h2>
              <span className="note">{g.list.length + g.approvals.length + g.onboarding} open</span>
            </div>
            <p className="note" style={{ marginTop: -10 }}>{g.hint}</p>
            {canEdit && <div><NewTask clients={[{ id: client.id, name: client.name }]} people={taskPeople} clientId={client.id} /></div>}
            {g.key === "client" && allSteps.length > 0 && stepsLeft.length > 0 && (
              <div className="onb-progress">
                <div className="onb-head">
                  <b>Onboarding</b>
                  <span className="note">{allSteps.length - stepsLeft.length} of {allSteps.length} done</span>
                </div>
                <div className="goal-bar" role="progressbar" aria-valuemin={0} aria-valuemax={allSteps.length} aria-valuenow={allSteps.length - stepsLeft.length} aria-label="Onboarding progress">
                  <i style={{ width: `${((allSteps.length - stepsLeft.length) / allSteps.length) * 100}%` }} />
                </div>
                <ul className="onb-left">
                  {stepsLeft.map((st) => <li key={st.id}>{st.title}</li>)}
                </ul>
              </div>
            )}
            {g.list.length || g.approvals.length ? (
              (() => {
                // Compact cards: the first five, the rest one click away.
                const cards = [
                  ...g.approvals.map((c) => <ApprovalCard key={c.id} cal={c} clientName={client.name} timeZone={tz} showClient={false} canEdit={canEdit} />),
                  ...g.list.map((t) => (
                    <TaskCard key={t.id} task={t} clientName={client.name} planTitle={t.plan_id ? planTitles.get(t.plan_id) : undefined}
                      showClientChip={false} personName={(uid) => names.get(uid)} colorOf={(uid) => colors.get(uid)} timeZone={tz} canEdit={canEdit} />
                  )),
                ];
                return (
                  <div className="board client-task-list">
                    {cards.slice(0, 5)}
                    {cards.length > 5 && (
                      <details className="more-tasks">
                        <summary>Show {cards.length - 5} more</summary>
                        <div className="board client-task-list">{cards.slice(5)}</div>
                      </details>
                    )}
                  </div>
                );
              })()
            ) : (
              <p className="note">{g.key === "client" ? (stepsLeft.length ? "No other tasks for them right now." : `Nothing assigned to ${client.name} right now.`) : "No open team tasks."}</p>
            )}
            {g.key === "client" && finishedByClient.length > 0 && (
              <details className="finished-fold">
                <summary>
                  <span>Recently finished by {client.name}</span>
                  <span className="note">{finishedThisWeek ? `${finishedThisWeek} this week · ` : ""}latest {short(finishedByClient[0].completed_at ?? finishedByClient[0].created_at)}</span>
                </summary>
                <ul className="list">
                  {finishedByClient.map((t) => (
                    <li key={t.id} style={{ display: "grid", gap: 4 }}>
                      <span><b>{t.title}</b> <span className="note">· {names.get(t.client_assignee_id!)} · {t.completed_at ? short(t.completed_at) : ""}</span></span>
                      {t.completion_comment && <span className="note">&ldquo;<Linkify text={t.completion_comment} />&rdquo;</span>}
                      {t.completion_file_path && <FileLink path={t.completion_file_path} />}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        ))}
      </div>
      )}

      {/* Two columns. On Portal, cards keep their own height; on Client details, side-by-side cards match. */}
      <div className={`cgrid pairs ${view === "details" ? "details-grid" : "portal-grid"}`}>
      {show("tasks") && (
      <div className="panel" style={view === "portal" ? { order: 7, gridColumn: "1 / -1" } : undefined}>
        <div className="card-head">
          <div>
            <p className="eyebrow">Internal · the client never sees this</p>
            <h2 style={{ marginTop: 4 }}>Project briefs</h2>
          </div>
          {canEdit && <BriefForm agencyId={agency.id} clientId={client.id} />}
        </div>
        {briefs.length > 0 && (
          <ul className="list">
            {briefs.map((b) => {
              const file = b.file_path ? briefLinks.get(b.file_path) : null;
              return (
                <li key={b.id}>
                  <span><b>{b.title}</b><br /><span className="note">Added by {b.created_by ? names.get(b.created_by) ?? "a former teammate" : "the team"} · {short(b.created_at)}</span></span>
                  <span className="r">
                    {b.url && <a className="btn sm line" href={b.url} target="_blank" rel="noreferrer">Open</a>}
                    {file && <FilePreview url={file} name={b.file_name ?? "Brief"} label="Open file" />}
                    {canEdit && (
                      <form action={deleteBrief}>
                        <input type="hidden" name="id" value={b.id} />
                        <ConfirmButton label="Delete" confirmLabel={`Delete "${b.title}"?`} />
                      </form>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {!briefs.length && <p className="note">No briefs yet. Add the first one for {client.name}.</p>}
      </div>
      )}

      {show("tasks") && (
      <div className="panel" style={pplace(3)}>
        <div className="card-head">
          <h2>Calls</h2>
          {canEdit && (
          <CallActions clientId={client.id} hosts={hosts} defaultHost={defaultHost} from={plusDays(1)} to={plusDays(14)}
            contacts={((people.data ?? []) as ClientUser[]).map((p) => ({ user_id: p.user_id, display_name: p.display_name, email: p.email }))} />
        )}
        </div>
        {!calls.length && <p className="note">No calls scheduled. Ask them to pick a time, or send an invite for a time you choose.</p>}
        {calls.length > 0 && (
          <ul className="list">
            {calls.map((c) => (
              <li key={c.id}>
                <b>{c.title}</b>
                <span className="note">
                  with {names.get(c.host_id) ?? "the team"} ·{" "}
                  {c.kind === "invite" ? "Invite · " : ""}
                  {c.status === "booked" && c.event_start
                    ? new Date(c.event_start).toLocaleString("en-US", { timeZone: agency.timezone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
                    : `waiting for them to pick (${c.window_start.slice(5).replace("-", "/")} – ${c.window_end.slice(5).replace("-", "/")})`}
                </span>
                <span className="r">
                  {c.kind === "invite" ? (
                    (() => {
                      const r = replies.get(c.id);
                      if (c.accepted_at || (r && r.accepted)) return <span className="pill ok">Accepted{r ? ` · ${r.accepted} of ${r.total}` : ""}</span>;
                      if (r && r.declined === r.total) return <span className="pill crit">Declined</span>;
                      return <span className="pill warn">Waiting for a reply</span>;
                    })()
                  ) : c.status === "booked" ? <span className="pill ok">Booked</span> : <span className="pill warn">Waiting on client</span>}
                  {c.status === "booked" && c.meet_link && <a className="btn sm line" href={c.meet_link} target="_blank" rel="noreferrer">Meet link</a>}
                  {c.status === "open" && canEdit && (
                    <form action={cancelCallRequest}>
                      <input type="hidden" name="id" value={c.id} />
                      <ConfirmButton label="Cancel" confirmLabel="Cancel this request?" />
                    </form>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      )}

        {view === "details" && (
          <div className="panel pin-last" style={place(2)}>
            <div className="card-head">
              <h2>Questionnaires</h2>
              {isAdmin && (
              <SendQuestionnaire clientId={client.id} sent={(sentRows.data ?? []).map((r) => r.form)}
                contacts={((people.data ?? []) as ClientUser[]).map((p) => ({ user_id: p.user_id, display_name: p.display_name, email: p.email }))} />
            )}
            </div>
          <ul className="list">
              {formRows.map((r) => (
                <li key={r.form}>
                  {formTitle(r.form)}
                  <span className="r">
                    {r.submitted_at ? <span className="pill ok">Sent back {short(r.submitted_at)}</span> : r.sent_at ? <span className="note">Sent {short(r.sent_at)}, waiting</span> : <span className="pill ok">Answered</span>}
                    <AnswersButton clientId={client.id} clientName={client.name} form={r.form} title={formTitle(r.form)}
                      items={((questions.data ?? []) as Question[]).filter((q) => q.form === r.form).map((q) => ({ id: q.id, position: q.position, prompt: q.prompt, answer: answerBy[q.id] ?? "" }))} />
                  </span>
                </li>
              ))}
              {!formRows.length && <li className="note">None sent yet.</li>}
            </ul>
          </div>
        )}
        {show("calendars") && (
        <div className="panel" style={pplace(1)}>
          <div className="card-head">
            <h2>Content calendar</h2>
            {canEdit && (
              <PopupButton label="Send for approval" title="Send a content calendar for approval" primary>
                <p className="note">
                  The client gets an email right away and has {agency.approval_window_hours} hours{agency.approval_skip_weekends ? ", not counting weekends," : ""} to approve.
                  If they don&apos;t reply, it&apos;s approved automatically and marked that they didn&apos;t approve in time.
                </p>
                <SendCalendarForm clientId={client.id} />
              </PopupButton>
            )}
          </div>
          <ul className="list">
            {((cals.data ?? []) as Calendar[]).map((c) => (
              <li key={c.id}>
                <b>{monthName(c.month)}</b>
                <span className="note">Sent {short(c.sent_at)}</span>
                <span className="r">
                  {canEdit && <EditCalendar id={c.id} month={c.month.slice(0, 7)} url={c.rella_url} />}
                  {c.status === "pending" && <span className="pill warn">Due {formatDue(new Date(c.due_at), tz)}</span>}
                  {c.status === "approved" && <span className="pill ok">Approved by client</span>}
                  {c.status === "auto_approved" && <span className="pill info">Auto-approved</span>}
                </span>
              </li>
            ))}
            {!cals.data?.length && <li className="note">No calendars sent yet.</li>}
          </ul>
        </div>
        )}

        {show("files") && (
        <div className="panel" style={pplace(2)}>
          <div className="card-head">
            <h2>Strategy &amp; reports</h2>
            {canEdit && (
              <PopupButton label="Add a PDF" title="Add a strategy or report">
                <p className="note">PDFs show inside the client&apos;s portal. They can read them without downloading anything.</p>
                <UploadDocForm agencyId={agency.id} clientId={client.id} />
              </PopupButton>
            )}
          </div>
          <ul className="list">
            {((docs.data ?? []) as Doc[]).map((d) => (
              <li key={d.id}>
                <span className="pill info">{d.kind === "report" ? "Report" : "Strategy"}</span>
                {d.title}
                <span className="r note">{short(d.created_at)}</span>
              </li>
            ))}
            {!docs.data?.length && <li className="note">Nothing added yet.</li>}
          </ul>
        </div>
        )}

        {show("onboarding") && (
        <div className="panel pin-last" style={place(1, false, 2)}>
          <div className="card-head">
            <h2>Onboarding</h2>
            {isAdmin && !client.archived_at && (
            <StartProject clientId={client.id} templates={agency.project_tasks ?? {}} am={client.account_manager_id} me={userId}
              people={members.filter((m) => m.role === "admin" || m.user_id === client.account_manager_id || (teamRows.data ?? []).some((t) => t.user_id === m.user_id))} />
          )}
          </div>
          {view && (() => {
            const live = ((steps.data ?? []) as Step[]).filter((x) => !removed.has(x.id));
            const n = live.filter((x) => done.has(x.id)).length;
            return (
              <div className="onb-progress">
                <span><b>{n} of {live.length}</b> done{n === live.length && live.length ? " · all finished" : ""}</span>
                <span className="progress" aria-hidden="true"><i style={{ width: `${live.length ? (n / live.length) * 100 : 0}%` }} /></span>
              </div>
            );
          })()}
          <ul className="list">
            {((steps.data ?? []) as Step[]).map((s) => (
              <li key={s.id} className={removed.has(s.id) ? "step-removed" : undefined}>
                {s.title}
                <span className="r">
                  {removed.has(s.id) ? <span className="note">Removed for this client</span>
                    : done.has(s.id) ? <span className="pill ok">Done {short(done.get(s.id)!)}</span> : <span className="note">Not yet</span>}
                  {isAdmin && <form action={setStep}>
                    <input type="hidden" name="client" value={client.id} />
                    <input type="hidden" name="step" value={s.id} />
                    <input type="hidden" name="done" value={done.has(s.id) ? "0" : "1"} />
                    <button className="linkbtn note">{removed.has(s.id) ? "Put back" : done.has(s.id) ? "Undo" : "Mark done"}</button>
                  </form>}
                  {isAdmin && !done.has(s.id) && <form action={setStep}>
                    <input type="hidden" name="client" value={client.id} />
                    <input type="hidden" name="step" value={s.id} />
                    <input type="hidden" name="skip" value="1" />
                    <button className="linkbtn note" aria-label={`Remove ${s.title} for this client`}>Remove</button>
                  </form>}
                </span>
              </li>
            ))}
          </ul>
          {isAdmin ? <ContractLinkForm clientId={client.id} url={client.dubsado_project_url} /> : null}
        </div>
        )}

        {show("info") && (
        <div className="panel" style={place(0, true)}>
          <div className="card-head">
            <h2>Links and accounts</h2>
            {isAdmin && <EditClientInfo client={client} />}
          </div>
          <dl className="info-grid">
            <div><dt>Business</dt><dd>{client.name}</dd></div>
            <div><dt>Account manager</dt><dd>{manager.data?.display_name ?? "Unassigned"}</dd></div>
            <div><dt>Services</dt><dd>{(client.services ?? []).length ? <span className="services">{(client.services as string[]).map((x) => <ServiceTag key={x} id={x} />)}</span> : <span className="note">None picked</span>}</dd></div>
            <div><dt>Start date</dt><dd>{client.start_date ? new Date(`${client.start_date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : <span className="note">Not set</span>}</dd></div>
            <div><dt>Website</dt><dd>{client.website ? <a href={client.website} target="_blank" rel="noreferrer">{client.website.replace(/^https?:\/\//, "")}</a> : <span className="note">Not set</span>}</dd></div>
            <div><dt>Portal people</dt><dd>{((people.data ?? []) as ClientUser[]).map((x) => `${x.display_name}${x.role === "owner" ? " (owner)" : ""}`).join(" · ") || <span className="note">None yet</span>}</dd></div>
            <div><dt>Google Drive</dt><dd>{client.drive_folder_id ? <a href={driveFolderUrl(client.drive_folder_id)} target="_blank" rel="noreferrer">Open folder</a> : <span className="note">Not set</span>}</dd></div>
            <div><dt>Slack channel</dt><dd>{client.slack_channel_id
              ? slackInfo ? <>#{slackInfo.name}{!slackInfo.isMember && <><br /><span className="note">The portal app isn&apos;t in this channel yet. Type /invite @Cali Ko Portal there.</span></>}</> : client.slack_channel_id
              : <span className="note">Not set</span>}</dd></div>
            <div><dt>Rella space</dt><dd>{client.rella_space_url ? <a href={client.rella_space_url} target="_blank" rel="noreferrer">Open</a> : <span className="note">Not set</span>}</dd></div>
            <div><dt>Contract</dt><dd>{client.dubsado_project_url ? <a href={client.dubsado_project_url} target="_blank" rel="noreferrer">Open contract</a> : <span className="note">No link yet</span>}</dd></div>
            <div><dt>Dubsado email</dt><dd>{client.dubsado_email ?? <span className="note">Not set</span>}</dd></div>
          </dl>
        </div>
        )}

        {show("onboarding") && (
        <div className="panel pin-last" style={place(3)}>
          <div className="card-head">
            <h2>People on their portal</h2>
            {isAdmin ? <AddClientContact clientId={client.id} full={(people.data?.length ?? 0) >= 2} /> : (people.data?.length ?? 0) >= 2 && <span className="note">2 of 2 client seats used</span>}
          </div>
          {!(people.data ?? []).length && client.contact_email && isAdmin && !client.archived_at && (
            <SendSavedInvite clientId={client.id} name={client.contact_name ?? client.contact_email} email={client.contact_email} />
          )}
          <ul className="list">
            {((people.data ?? []) as ClientUser[]).map((p) => (
              <li key={p.user_id}>
                <span><b>{p.display_name}</b>{isAdmin && <> <EditContactName clientId={client.id} userId={p.user_id} name={p.display_name} /></>}<br /><span className="note">{p.email} · {p.role === "owner" ? "Owner" : "Team member"}</span></span>
                <span className="r">
                  {(() => {
                    // Joined, or still invited (and how long ago, with the reminders sent).
                    const x = p as ClientUser & { joined_at?: string | null; created_at?: string; invite_reminders?: number; invite_expires_at?: string | null };
                    if (!("joined_at" in x)) return null;
                    if (x.joined_at) return <><span className="pill ok">Joined {short(x.joined_at).split(",")[0]}</span>{isAdmin && !client.archived_at && <SendLoginLinkButton clientId={client.id} userId={p.user_id} />}</>;
                    const days = x.created_at ? Math.floor((Date.now() - new Date(x.created_at).getTime()) / 86_400_000) : 0;
                    return (
                      <>
                        <span className={`pill ${x.invite_expires_at && new Date(x.invite_expires_at).getTime() <= Date.now() ? "crit" : "warn"}`} title={x.invite_reminders ? "Reminder sent" : "Reminder goes out 2 days before the link expires"}>
                          Invited {days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`}
                          {x.invite_expires_at ? (new Date(x.invite_expires_at).getTime() <= Date.now()
                            ? " · link expired"
                            : ` · link works until ${new Date(x.invite_expires_at).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" })}`) : ""}
                          {x.invite_reminders ? " · reminded" : ""}
                        </span>
                        {isAdmin && !client.archived_at && <ResendInviteButton clientId={client.id} userId={p.user_id} />}
                      </>
                    );
                  })()}
                  {isAdmin && (
                    <form action={removeClientContact}>
                      <input type="hidden" name="client" value={client.id} />
                      <input type="hidden" name="user" value={p.user_id} />
                      <ConfirmButton label="Remove" confirmLabel={`Remove ${p.display_name.split(" ")[0]}'s access?`} />
                    </form>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
        )}

        {show("info") && (
        <div className="panel" style={place(6)}>
          {isAdmin ? (
            <ClientLogoForm agencyId={agency.id} clientId={client.id} logoUrl={logo} heading="Client logo" />
          ) : (
            <div style={{ display: "grid", gap: 14 }}>
            <h2>Client logo</h2>
            <div className="logo-box">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {logo ? <img src={logo} alt="Client logo" /> : <span className="note">No logo yet</span>}
            </div>
            </div>
          )}
        </div>
        )}

        {show("calendars") && (
        <div className="panel" id="shoots" style={pplace(4)}>
          <div className="sec-head">
            <h2>Content shoots</h2>
            {canEdit && !client.archived_at && <ShootEditor clientId={client.id} team={members} label="Schedule a shoot" />}
          </div>
          {shoots.length
            ? <ShootList shoots={shoots.slice(0, 1)} canEdit={canEdit} showClient={false} timeZone={tz} team={members} />
            : <p className="note">No shoots scheduled. Scheduled shoots show in {client.name}&apos;s portal, and planning tasks start 45 days before.</p>}
          {shoots.length > 1 && <Link className="note" href="/team/shoots">See all {shoots.length} scheduled shoots</Link>}
        </div>
        )}

        {show("calendars") && (
        <div className="panel" id="events" style={pplace(5)}>
          <div className="sec-head"><h2>Client events</h2></div>
          <p className="note">What {client.name} has coming up. They add these from Events in their portal, and you get a notification when they add, move or remove one.</p>
          <EventCalendar clientId={client.id} events={(eventRows ?? []) as ClientEvent[]} today={todayHere} canEdit={canEdit && !client.archived_at} who="their" />
        </div>
        )}

        {show("logins") && (
          <div className="panel" id="logins" style={place(5)}>
            <div className="sec-head">
              <h2>Logins</h2>
              {!client.archived_at && (
                <span className="row" style={{ gap: 10, alignItems: "center" }}>
                  <RequestLogins clientId={client.id} have={logins.map((l) => l.service)} />
                  <LoginEditor clientId={client.id} label="Add a login" />
                </span>
              )}
            </div>
            <p className="note">
              Accounts the client shared with us. Passwords are encrypted and stay hidden.{" "}
              {canReveal ? "Each reveal is recorded." : "Only admins and the account manager can reveal them."}
            </p>
            {logins.length ? (
              <ul className="logins">
                {logins.map((l) => {
                  const seen = lastReveal.get(l.id);
                  return (
                    <li key={l.id}>
                      <span>
                        <b>{l.url ? <a href={l.url} target="_blank" rel="noreferrer">{l.service}</a> : l.service}</b>
                        <span className="note">{l.username ?? "No username"}{l.note ? ` · ${l.note}` : ""}</span>
                        {seen && <span className="note">Last revealed by {names.get(seen.user_id) ?? "a teammate"}, {short(seen.revealed_at)}</span>}
                      </span>
                      <span className="row" style={{ gap: 12, alignItems: "center" }}>
                        {canReveal && l.has_secret && <RevealPassword id={l.id} />}
                        {!l.has_secret && <span className="pill warn">No password</span>}
                        <LoginEditor clientId={client.id} login={l} label="Edit" />
                        <RemoveLogin clientId={client.id} id={l.id} service={l.service} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="note">No logins shared yet. Clients can add them from Logins in their portal.</p>}
          </div>
        )}

        {show("files") && (
        <div className="panel" style={pplace(6)}>
          <div className="card-head">
            <h2>Files from the client</h2>
            {client.drive_folder_id && <a className="btn sm line" href={driveFolderUrl(client.drive_folder_id)} target="_blank" rel="noreferrer">Open their Drive folder</a>}
          </div>
          <p className="note">
            {client.drive_folder_id
              ? "Branding and content uploads are also copied into their Google Drive folder."
              : "Add their Google Drive folder under Client info, and branding and content uploads will be copied there."}
          </p>
          {uploadRows.length ? (
            <>
              <UploadGroups timeZone={tz} latestOnly driveUrl={client.drive_folder_id ? driveFolderUrl(client.drive_folder_id) : null} items={uploadRows.map((u) => ({
                id: u.id, url: uploadLinks.get(u.storage_path) ?? null, name: u.file_name, kind: u.kind, at: u.created_at, note: u.note,
                // Only branding and content are copied to Drive; the team files anything else.
                drive: u.drive_file_id ? "in" : client.drive_folder_id && (u.kind === "branding" || u.kind === "content") ? "copying" : null,
              }))} />
            </>
          ) : (
            <>
              <p className="note">Nothing uploaded yet.</p>
            </>
          )}
        </div>
        )}

        {show("info") && (
        <div className="panel" style={place(8)}>
          <div className="card-head">
            <h2>Team on this account</h2>
            {isAdmin && !client.archived_at && <AddTeammate clientId={client.id} clientName={client.name} existing={addable} />}
          </div>
          <p className="note">Everyone listed here shows in the client&apos;s Members panel. Admins aren&apos;t shown to clients, and can open every account.</p>
          <ul className="list">
            {accountTeam.map((m) => (
              <li key={m.user_id}>
                <Avatar name={m.display_name} path={m.avatar_path} style={{ width: 32, height: 32 }} />
                <b>{m.display_name}</b>
                <span className="note">{m.user_id === client.account_manager_id ? "Account manager" : ROLE_LABEL[m.role]}</span>
                <span className="r">
                  <span className="pill ok">Client sees them</span>
                  {isAdmin && !client.archived_at && m.role !== "creator" && m.user_id !== client.account_manager_id && (
                    <form action={setAccountManager}>
                      <input type="hidden" name="client" value={client.id} />
                      <input type="hidden" name="user" value={m.user_id} />
                      <button className="btn sm line">Make account manager</button>
                    </form>
                  )}
                  {isAdmin && (
                    <form action={removeFromClient}>
                      <input type="hidden" name="client" value={client.id} />
                      <input type="hidden" name="user" value={m.user_id} />
                      <ConfirmButton label="Remove" confirmLabel="Remove from account?" />
                    </form>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {!accountTeam.length && <p className="note">No one added yet.</p>}
          {otherAdmins.length > 0 && (
            <>
              <p className="note" style={{ marginTop: 6 }}>Admins with access. They aren&apos;t shown to the client unless they&apos;re the account manager.</p>
              <ul className="list">
                {otherAdmins.map((m) => (
                  <li key={m.user_id}>
                    <Avatar name={m.display_name} path={m.avatar_path} style={{ width: 32, height: 32 }} />
                    <b>{m.display_name}</b>
                    <span className="note">Admin</span>
                    {isAdmin && !client.archived_at && (
                      <span className="r">
                        <form action={setAccountManager}>
                          <input type="hidden" name="client" value={client.id} />
                          <input type="hidden" name="user" value={m.user_id} />
                          <ConfirmButton label="Make account manager" confirmLabel={`Make ${m.display_name.split(" ")[0]} the account manager?`} />
                        </form>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
          {client.archived_at && <p className="note">This client is archived, so no one new can be added. Restore them to change their team.</p>}
        </div>
        )}

        {show("info") && isAdmin && (
        <div style={{ display: "grid", gap: 18, alignContent: "start", ...place(9) }}>
        {!client.archived_at && (
          <div className="panel">
            <div className="card-head">
              <h2>Archive client</h2>
              <form action={archiveClient}>
              <input type="hidden" name="client" value={client.id} />
              <input type="hidden" name="archive" value="1" />
              <ConfirmButton label="Archive client" confirmLabel={`Archive ${client.name}?`} />
            </form>
            </div>
            <p className="note">For clients whose term has ended. Reminders stop right away. They get an email and have 30 days to download anything from their portal, then their logins are removed. Nothing on your side is deleted, and you can restore them any time.</p>
          </div>
        )}
          <div className="panel">
            <div className="card-head">
              <h2>Delete client</h2>
              <DeleteClientButton clientId={client.id} name={client.name} />
            </div>
            <p className="note">Removes their portal and everything in it. You&apos;ll be asked to type their name to confirm.</p>
          </div>
        </div>
        )}
      </div>

    </section>
  );
}

function members0(rows: { user_id: string; display_name: string }[] | null): [string, string][] {
  return (rows ?? []).map((m) => [m.user_id, m.display_name]);
}

async function FileLink({ path }: { path: string }) {
  const supabase = await createClient();
  const { data } = await supabase.storage.from("uploads").createSignedUrl(path, 60 * 60);
  const name = path.split("/").pop()?.replace(/^\d+-/, "") ?? "file";
  return data?.signedUrl ? <FilePreview url={data.signedUrl} name={name} label={`Attached: ${name}`} /> : null;
}
