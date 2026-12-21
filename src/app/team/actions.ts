"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { catchUpDrive, createClientDriveFolder, ensureClientFolders, syncDocumentsToDrive } from "@/lib/drive";
import { approvalDueAt, dateAtHour, formatDue } from "@/lib/approval";
import { emailClient, sendEmail, tellAddedToClient } from "@/lib/notify";
import { notifyClient, notifyUser } from "@/lib/notifications";
import { afterMessageFiles, readAttachments } from "@/lib/messageFiles";
import { weekStart } from "@/lib/health";
import { driveFolderId, isUrl, slackChannelId } from "@/lib/links";
import { monthKey } from "@/lib/rhythm";
import { requireAdmin, requireEditor, requireTeam } from "@/lib/session";
import { isPersonalCalendar } from "@/lib/google";
import { REPEATS } from "@/lib/recurring";
import { scheduleNextRepeat } from "@/lib/repeatTasks";
import { linkSignup } from "@/lib/signups";
import { postToSlack, slackChannelInfo } from "@/lib/slack";
import { channelBelongsToOther } from "@/lib/slackMatch";
import { isSocial, readServices, SERVICES } from "@/lib/services";
import { formTitle, isForm, readForms } from "@/lib/questionnaires";
import { isProject, planProject, projectLabel, readTemplate } from "@/lib/projectTasks";
import { createAdminClient, createClient } from "@/lib/supabase/server";

type Result = { error?: string; ok?: string };

const VIEW_ONLY = "Creators have view-only access. Ask an admin or the account manager to make this change.";
/** Client details (onboarding, people, links, logins, logo, projects, questionnaires): account managers can see them, only admins change them. */
const ADMIN_ONLY = "Only admins can change client details. Ask an admin to make this change.";

export async function addTask(_: Result, form: FormData): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role === "creator") return { error: VIEW_ONLY };
  const title = String(form.get("title") ?? "").trim();
  if (!title) return { error: "Give the task a name." };
  const clientId = String(form.get("client") ?? "") || null;
  const [kind, assignee] = String(form.get("assignee") || `team:${v.userId}`).split(":");
  const note = String(form.get("note") ?? "").trim() || null;
  const due = String(form.get("due") ?? "");
  const dueAt = due ? dateAtHour(due, 17, v.agency.timezone) : null;
  const supabase = await createClient();
  // Made from a plan on the client's planning board: tagged with it.
  const planId = String(form.get("plan") ?? "") || null;
  if (planId) {
    const { data: plan } = await supabase.from("client_plans").select("id").eq("id", planId).eq("client_id", clientId ?? "").maybeSingle();
    if (!plan) return { error: "That plan isn't on this client's board." };
  }
  const plan_id = planId ?? undefined;

  // Everyone on the client's portal: a Waiting on client task every contact sees.
  if (kind === "client" && assignee === "all") {
    if (!clientId) return { error: "Pick the client this task is for." };
    const { error } = await supabase.from("tasks").insert({
      agency_id: v.agency.id, client_id: clientId, title, note, due_at: dueAt?.toISOString() ?? null,
      status: "waiting", source: "manual", created_by: v.userId, plan_id,
    });
    if (error) return { error: "That task couldn't be saved." };
    await notifyClient(clientId, { kind: "task", title: `New task: ${title}`, body: note, link: "/portal" });
    await emailClient(
      clientId,
      `${v.member.display_name} added a task for you`,
      `${title}${note ? `\n\n${note}` : ""}${dueAt ? `\n\nDue ${formatDue(dueAt, v.agency.timezone)}.` : ""}\n\nOpen your portal to mark it done.\n${process.env.NEXT_PUBLIC_SITE_URL}/portal`,
    );
    revalidatePath("/team");
    revalidatePath(`/team/clients/${clientId}`);
    return { ok: "Sent to everyone on their portal. They'll each get an email." };
  }

  if (kind === "client") {
    if (!clientId) return { error: "Pick the client this task is for." };
    const { data: contact } = await supabase
      .from("client_users")
      .select("display_name, email")
      .eq("client_id", clientId)
      .eq("user_id", assignee)
      .maybeSingle();
    if (!contact) return { error: "That person isn't on this client's portal." };
    const { error } = await supabase.from("tasks").insert({
      agency_id: v.agency.id,
      client_id: clientId,
      client_assignee_id: assignee,
      title,
      note,
      due_at: dueAt?.toISOString() ?? null,
      status: "waiting",
      source: "manual",
      created_by: v.userId,
      plan_id,
    });
    if (error) return { error: "That task couldn't be saved." };
    await notifyClient(clientId, { kind: "task", title: `New task: ${title}`, body: note, link: "/portal" }, [assignee]);
    await sendEmail(
      [contact.email],
      `${v.member.display_name} added a task for you`,
      `${title}${note ? `\n\n${note}` : ""}${dueAt ? `\n\nDue ${formatDue(dueAt, v.agency.timezone)}.` : ""}\n\nOpen your portal to mark it done.\n${process.env.NEXT_PUBLIC_SITE_URL}/portal`,
    );
    revalidatePath("/team");
    if (clientId) revalidatePath(`/team/clients/${clientId}`);
    return { ok: `Sent to ${contact.display_name.split(" ")[0]}. They'll get an email and see it in their portal.` };
  }

  const repeat = REPEATS.some((r) => r.key === form.get("repeat")) ? String(form.get("repeat")) : null;
  const { data: created, error } = await supabase.from("tasks").insert({
    agency_id: v.agency.id,
    client_id: clientId,
    assignee_id: assignee,
    title,
    note,
    due_at: dueAt?.toISOString() ?? null,
    source: "manual",
    created_by: v.userId,
    repeat,
    plan_id,
  }).select("id").single();
  if (error) return { error: "That task couldn't be saved. Is that teammate on this client?" };
  await notifyUser(v.agency.id, clientId, assignee, {
    kind: "task", title: `${v.member.display_name.split(" ")[0]} assigned you: ${title}`, body: note, link: `/team/tasks/${created!.id}`,
  }, v.userId);
  revalidatePath("/team");
  if (clientId) revalidatePath(`/team/clients/${clientId}`);
  return { ok: "Task added." };
}

export async function sendCalendar(_: Result, form: FormData): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role === "creator") return { error: VIEW_ONLY };
  const clientId = String(form.get("client"));
  const month = String(form.get("month")); // yyyy-mm
  const url = String(form.get("url") ?? "").trim();
  if (!/^https?:\/\//.test(url)) return { error: "Paste the full Rella link, starting with https://" };

  const supabase = await createClient();
  const { data: client } = await supabase.from("clients").select("id, name, account_manager_id").eq("id", clientId).single();
  if (!client) return { error: "You don't have access to that client." };

  const sentAt = new Date();
  const due = approvalDueAt(sentAt, {
    hours: v.agency.approval_window_hours,
    skipWeekends: v.agency.approval_skip_weekends,
    timeZone: v.agency.timezone,
  });
  const monthLabel = new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });

  const { error } = await supabase.from("content_calendars").insert({
    agency_id: v.agency.id,
    client_id: client.id,
    month: `${month}-01`,
    rella_url: url,
    sent_at: sentAt.toISOString(),
    due_at: due.toISOString(),
    created_by: v.userId,
  });
  if (error) return { error: "That calendar couldn't be saved." };

  // No separate team task: the approval shows as the client's approval card on the board.

  const dueText = formatDue(due, v.agency.timezone);
  await notifyClient(client.id, { kind: "approval", title: `Your ${monthLabel} content is ready for approval`, body: `Please approve by ${dueText}.`, link: "/portal" });
  await emailClient(
    client.id,
    `Your ${monthLabel} content is ready for approval`,
    `Your ${monthLabel} content calendar is ready. Please review and approve it in Rella by ${dueText}.\n\n${url}\n\nIf we don't hear from you by then, we'll post as planned.`,
  );
  revalidatePath(`/team/clients/${client.id}`);
  return { ok: `Sent. ${client.name} has until ${dueText} to approve.` };
}

/** Records a PDF the browser already uploaded to storage (see UploadDocForm). */
export async function registerDocument(input: { clientId: string; kind: string; title: string; path: string }): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role === "creator") return { error: VIEW_ONLY };
  const kind = input.kind === "report" ? "report" : "strategy";
  const title = input.title.trim();
  if (!title) return { error: "Give the PDF a title clients will recognize." };
  if (!input.path.startsWith(`${v.agency.id}/${input.clientId}/`)) return { error: "That file is in the wrong place. Try uploading again." };

  const supabase = await createClient();
  const { data: doc, error } = await supabase.from("documents").insert({
    agency_id: v.agency.id,
    client_id: input.clientId,
    kind,
    title,
    storage_path: input.path,
    created_by: v.userId,
  }).select("id").single();
  if (error || !doc) return { error: "The PDF uploaded but couldn't be added to the portal. Try again." };
  // A copy in their Drive folder: Reports/Strategy or Reports/Analytics.
  after(async () => { try { await syncDocumentsToDrive({ documentIds: [doc.id] }); } catch (err) { console.error("Report to Drive failed", err); } });
  await emailClient(
    input.clientId,
    kind === "report" ? `Your ${title} is ready` : `Your new strategy is ready: ${title}`,
    `We just added "${title}" to your portal. You can read it right there, nothing to download.`,
  );
  revalidatePath(`/team/clients/${input.clientId}`);
  return { ok: `${title} is now in their portal.` };
}

export async function replyAsTeam(form: FormData) {
  const v = await requireEditor();
  const clientId = String(form.get("client"));
  const body = String(form.get("body") ?? "").trim();
  const attachments = readAttachments(form, v.agency.id, clientId);
  if (!body && !attachments.length) return;
  const supabase = await createClient();
  const { data: client } = await supabase.from("clients").select("id, slack_channel_id").eq("id", clientId).single();
  if (!client) return;
  const ts = body ? await postToSlack(client.slack_channel_id, `*${v.member.display_name}* (replied from the team workspace):\n${body}`) : null;
  afterMessageFiles({
    agencyId: v.agency.id, clientId: client.id, userId: v.userId, attachments,
    slackChannel: client.slack_channel_id, slackComment: body ? undefined : `*${v.member.display_name}* shared a file with the client`,
  });
  await supabase.from("messages").insert({
    agency_id: v.agency.id,
    client_id: client.id,
    author_id: v.userId,
    author_name: v.member.display_name,
    author_kind: "team",
    body,
    attachments,
    source: "portal",
    slack_ts: ts,
  });
  const summary = body || `${v.member.display_name.split(" ")[0]} sent ${attachments.map((a) => a.name).join(", ")}`;
  await emailClient(client.id, `New message from ${v.member.display_name}`, summary);
  await notifyClient(client.id, { kind: "message", title: `New message from ${v.member.display_name.split(" ")[0]}`, body: summary.slice(0, 160), link: "/portal/messages" });
  revalidatePath(`/team/clients/${client.id}`);
}

export async function setStep(form: FormData) {
  // Client details: only admins change them.
  await requireAdmin();
  const supabase = await createClient();
  const clientId = String(form.get("client"));
  const stepId = String(form.get("step"));
  if (form.get("skip") === "1") {
    // Not needed for this client: off their checklist, and counted as finished.
    await supabase.from("client_step_status").upsert({ client_id: clientId, step_id: stepId, skipped: true });
  } else if (form.get("done") === "1") {
    await supabase.from("client_step_status").upsert({ client_id: clientId, step_id: stepId }, { ignoreDuplicates: true });
  } else {
    await supabase.from("client_step_status").delete().eq("client_id", clientId).eq("step_id", stepId);
  }
  revalidatePath(`/team/clients/${clientId}`);
}

type Connection = { key: string; label: string; laterTask: string };
const CONNECTIONS: Connection[] = [
  { key: "drive", label: "Google Drive folder", laterTask: "Create their Google Drive folder and add the link on their client page" },
  { key: "slack", label: "Slack channel", laterTask: "Create their Slack channel, invite the portal app, and add the channel on their client page" },
  { key: "rella", label: "Rella space", laterTask: "Set up their Rella space and add the link on their client page" },
  { key: "dubsado", label: "Contract", laterTask: "Set up the client in Dubsado and add their contract link and Dubsado email on their client page" },
];

export type ProposedTask = { title: string; note: string | null; date: string; assignee_id: string };

export async function createClientAccount(_: Result, form: FormData): Promise<Result & { clientId?: string; proposed?: ProposedTask[] }> {
  const v = await requireTeam();
  if (v.member.role !== "admin") return { error: "Only admins can add clients." };
  const get = (k: string) => String(form.get(k) ?? "").trim();
  const later = (k: string) => form.get(`${k}_later`) === "on";

  const name = get("name");
  const contactName = get("contact_name");
  const contactEmail = get("contact_email").toLowerCase();
  const am = get("account_manager");
  if (!name) return { error: "Add the business name." };
  const sendInvite = form.get("send_invite") === "on";
  if (sendInvite && (!contactName || !contactEmail)) return { error: "Add the main contact's name and email to send the invite, or untick Send the invite now." };
  if (!am) return { error: "Choose an account manager." };
  // Who brought them in: earns on this client in Pay & commission.
  const source = get("source");
  const sourceMember = get("source_member");
  if (!["none", "referral", "setter", "setter_closer", "closer"].includes(source)) return { error: "Pick whether anyone on the team brought them in." };
  if (source !== "none" && !sourceMember) return { error: source === "referral" ? "Pick who referred them." : source === "closer" ? "Pick the closer." : "Pick the setter." };

  const driveId = driveFolderId(get("drive_folder"));
  // With a Clients folder set in Settings, leaving the link empty makes their folder automatically.
  const autoDrive = !driveId && !later("drive") && !!v.agency.drive_clients_folder_id;
  const slackId = slackChannelId(get("slack_channel"));
  const rella = get("rella");
  const dubsadoEmail = (get("dubsado_email") || contactEmail).toLowerCase();
  const missing: string[] = [];
  if (!later("drive") && !driveId && !autoDrive) missing.push("paste the Google Drive folder link");
  if (!later("slack") && !slackId) missing.push("paste the Slack channel link");
  if (!later("rella") && !isUrl(rella)) missing.push("paste the Rella space link");
  if (!later("dubsado") && !dubsadoEmail) missing.push("add the client's Dubsado email");
  if (!later("dubsado") && get("dubsado_project") && !isUrl(get("dubsado_project"))) missing.push("paste the full contract link, starting with https://");
  if (missing.length) return { error: `Almost there: ${missing.join(", ")}, or tick "Set up later" for it.` };
  if (slackId && !later("slack")) {
    const check = await checkSlackChannel(slackId, name, null);
    if (check.error) return { error: check.error };
  }

  const website = get("website");
  const extraTeam = form.getAll("team").map(String).filter((id) => id && id !== am);
  const slug = name.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const supabase = await createClient();
  const { data: client, error } = await supabase
    .from("clients")
    .insert({
      agency_id: v.agency.id,
      name,
      slug,
      account_manager_id: am,
      slack_channel_id: later("slack") ? null : slackId,
      drive_folder_id: later("drive") ? null : driveId,
      rella_space_url: later("rella") ? null : rella,
      dubsado_email: later("dubsado") ? null : dubsadoEmail,
      dubsado_project_url: later("dubsado") ? null : get("dubsado_project") || null,
      website: website ? (/^https?:\/\//.test(website) ? website : `https://${website}`) : null,
      start_date: get("start_date") || null,
      // Saved for later when the invite isn't sent now.
      contact_name: sendInvite ? null : contactName || null,
      contact_email: sendInvite ? null : contactEmail || null,
    })
    .select("id")
    .single();
  if (error || !client) return { error: "That client couldn't be created. Is there already a client with that name?" };
  // What they get from us; only social clients get health scorecards.
  const services = readServices(form);
  if (services.length) await supabase.from("clients").update({ services, health_tracked: isSocial(services) }).eq("id", client.id);
  if (extraTeam.length) {
    await supabase.from("client_team").insert(extraTeam.map((user_id) => ({ client_id: client.id, user_id })));
  }
  if (source !== "none") {
    const admin = createAdminClient();
    const { data: person } = await admin.from("agency_members").select("user_id, display_name").eq("agency_id", v.agency.id).eq("user_id", sourceMember).maybeSingle();
    if (person) {
      const signed = get("start_date") || new Intl.DateTimeFormat("en-CA", { timeZone: v.agency.timezone }).format(new Date());
      await admin.from("pay_commissions").insert({
        agency_id: v.agency.id, client_id: client.id, member_id: person.user_id, member_name: person.display_name, role: source, signed_on: signed, created_by: v.userId,
      });
    }
  }
  // The questionnaires picked for them. None picked: nothing to fill out, so that step starts checked off.
  const forms = readForms(form);
  if (forms.length) {
    await supabase.from("client_questionnaires").insert(forms.map((f) => ({ client_id: client.id, form: f, sent_by: v.userId })));
  } else {
    const { data: qStep } = await supabase.from("onboarding_steps").select("id").eq("agency_id", v.agency.id).eq("kind", "questionnaire").maybeSingle();
    if (qStep) await supabase.from("client_step_status").insert({ client_id: client.id, step_id: qStep.id, completed_by: v.userId });
  }
  // Came in through Dubsado? Link their signed contract and payment, and check off the setup task.
  after(() => linkSignup(client.id, v.agency.id, [dubsadoEmail, contactEmail], v.agency.timezone));
  // Let the account manager and anyone else on the account know.
  after(async () => {
    await tellAddedToClient(client.id, [am], v.userId, true);
    await tellAddedToClient(client.id, extraTeam, v.userId);
  });

  // The agency's new-client checklist, plus a task for anything set up later. These come back for a
  // look first (addReviewedTasks saves them), so the team can change them before they're posted.
  const today = new Date();
  const template = (v.agency.new_client_tasks ?? []) as { title: string; note?: string; days?: number; assignee?: string }[];
  const dayAfter = (days: number) => new Intl.DateTimeFormat("en-CA", { timeZone: v.agency.timezone }).format(new Date(today.getTime() + days * 86_400_000));
  const proposed: ProposedTask[] = [
    ...template.map((t) => ({
      title: t.title,
      note: t.note ?? null,
      date: dayAfter(t.days ?? 0),
      // "me" goes to the admin adding the client; everything else to the account manager.
      assignee_id: t.assignee === "me" ? v.userId : am,
    })),
    ...CONNECTIONS.filter((c) => later(c.key)).map((c) => ({ title: c.laterTask, note: null, date: dayAfter(1), assignee_id: am })),
    // Sending the website or branding questionnaire starts that project's month-long timeline too.
    ...forms.filter((f) => f !== "social" && isProject(f)).flatMap((p) => planProject(p, v.agency.project_tasks?.[p] ?? [], { start: dayAfter(0), am, me: v.userId })),
  ];

  // Their Drive folder, with Branding and Content inside (made for them in the Clients folder if no link was pasted).
  after(async () => {
    try {
      if (autoDrive) await createClientDriveFolder(client.id);
      else await ensureClientFolders({ clientId: client.id });
    } catch (err) {
      console.error("Client Drive folder failed", err);
    }
  });
  if (!sendInvite) {
    return { ok: `${name} is set up. Send their portal invite from their page when you're ready.`, clientId: client.id, proposed };
  }

  const { inviteToPortal } = await import("@/lib/invites.server");
  const sent = await inviteToPortal({ clientId: client.id, email: contactEmail, name: contactName, role: "owner" });
  if (sent.error) {
    return { clientId: client.id, proposed, error: `${name} was created, but the invite to ${contactEmail} didn't send. Check the address and invite them from the client page.` };
  }
  return { ok: `${name} is set up.`, clientId: client.id, proposed };
}

// ---------------------------------------------------------------------------
// Admin only: team, roles and client info
// ---------------------------------------------------------------------------

const ROLES = ["admin", "account_manager", "creator"] as const;

export async function inviteTeammate(_: Result, form: FormData): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role !== "admin") return { error: "Only admins can invite teammates." };
  const name = String(form.get("name") ?? "").trim();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const role = String(form.get("role")) as (typeof ROLES)[number];
  const title = String(form.get("title") ?? "").trim() || null;
  const picked = form.getAll("clients").map(String);
  if (!name || !email) return { error: "Add their name and email." };
  if (!ROLES.includes(role)) return { error: "Pick a role." };

  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL}/auth/confirm?next=/set-password`,
    data: { display_name: name },
  });
  if (error || !data.user) return { error: "That invite didn't send. Check the email address, or they may already have an account." };

  const supabase = await createClient();
  // Only active clients; archived portals can't get new teammates.
  const { data: activeRows } = picked.length
    ? await supabase.from("clients").select("id").in("id", picked).is("archived_at", null)
    : { data: [] as { id: string }[] };
  const clientIds = (activeRows ?? []).map((c) => c.id);
  const { error: memberErr } = await supabase.from("agency_members").insert({
    agency_id: v.agency.id,
    user_id: data.user.id,
    role,
    display_name: name,
    title,
    email,
  });
  if (memberErr) return { error: "They were invited but couldn't be added to the team. Try again." };
  if (role !== "admin" && clientIds.length) {
    await supabase.from("client_team").insert(clientIds.map((client_id) => ({ client_id, user_id: data.user!.id })));
  }
  revalidatePath("/team/team");
  return { ok: `Invite sent to ${name}.` };
}

/** Change a teammate's name, job title or role. Admins can edit anyone, including themselves. */
export async function updateTeammate(_: Result, form: FormData): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role !== "admin") return { error: "Only admins can change roles." };
  const userId = String(form.get("user"));
  const role = String(form.get("role")) as (typeof ROLES)[number];
  const name = String(form.get("name") ?? "").trim();
  const title = String(form.get("title") ?? "").trim() || null;
  if (!ROLES.includes(role)) return { error: "Pick a role." };
  if (!name) return { error: "Add their name." };

  const supabase = await createClient();
  if (role !== "admin") {
    // Never leave the agency without an admin.
    const { data: admins } = await supabase.from("agency_members").select("user_id").eq("agency_id", v.agency.id).eq("role", "admin");
    if ((admins ?? []).every((a) => a.user_id === userId)) {
      return { error: "There has to be at least one admin. Make someone else an admin first." };
    }
  }
  const { error } = await supabase
    .from("agency_members")
    .update({ role, display_name: name, title })
    .eq("agency_id", v.agency.id)
    .eq("user_id", userId);
  if (error) return { error: "That change couldn't be saved." };
  revalidatePath("/team", "layout");
  return { ok: "Saved." };
}

export async function removeTeammate(form: FormData) {
  const v = await requireAdmin();
  const userId = String(form.get("user"));
  if (userId === v.userId) return;
  const supabase = await createClient();
  const { data: clients } = await supabase.from("clients").select("id").eq("agency_id", v.agency.id);
  const ids = (clients ?? []).map((c) => c.id);
  if (ids.length) {
    await supabase.from("client_team").delete().eq("user_id", userId).in("client_id", ids);
    await supabase.from("clients").update({ account_manager_id: null }).eq("account_manager_id", userId).in("id", ids);
  }
  await supabase.from("agency_members").delete().eq("agency_id", v.agency.id).eq("user_id", userId);
  revalidatePath("/team/team");
}

export async function addToClient(form: FormData) {
  const v = await requireAdmin();
  const clientId = String(form.get("client"));
  const userId = String(form.get("user"));
  if (!userId) return;
  const supabase = await createClient();
  const { data: active } = await supabase.from("clients").select("id").eq("id", clientId).is("archived_at", null).maybeSingle();
  if (!active) return; // Archived portals can't get new teammates.
  const { data: already } = await supabase.from("client_team").select("user_id").eq("client_id", clientId).eq("user_id", userId).maybeSingle();
  await supabase.from("client_team").upsert({ client_id: clientId, user_id: userId }, { ignoreDuplicates: true });
  if (!already) await tellAddedToClient(clientId, [userId], v.userId);
  revalidatePath(`/team/clients/${clientId}`);
}

export async function removeFromClient(form: FormData) {
  await requireAdmin();
  const clientId = String(form.get("client"));
  const userId = String(form.get("user"));
  const supabase = await createClient();
  await supabase.from("clients").update({ account_manager_id: null }).eq("id", clientId).eq("account_manager_id", userId);
  await supabase.from("client_team").delete().eq("client_id", clientId).eq("user_id", userId);
  revalidatePath(`/team/clients/${clientId}`);
}

export async function setAccountManager(form: FormData) {
  const v = await requireAdmin();
  const clientId = String(form.get("client"));
  const supabase = await createClient();
  const { data: active } = await supabase.from("clients").select("id").eq("id", clientId).is("archived_at", null).maybeSingle();
  if (!active) return;
  await supabase.from("clients").update({ account_manager_id: String(form.get("user")) }).eq("id", clientId);
  await tellAddedToClient(clientId, [String(form.get("user"))], v.userId, true);
  revalidatePath(`/team/clients/${clientId}`);
}

export async function updateClientInfo(_: Result, form: FormData): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role !== "admin") return { error: "Only admins can change client info." };
  const clientId = String(form.get("client"));
  const get = (k: string) => String(form.get(k) ?? "").trim();
  if (!get("name")) return { error: "The client needs a name." };
  const drive = get("drive_folder"), slack = get("slack_channel"), rella = get("rella");
  if (drive && !driveFolderId(drive)) return { error: "That doesn't look like a Google Drive folder link." };
  if (slack && !slackChannelId(slack)) return { error: "That doesn't look like a Slack channel link. In Slack, right-click the channel and choose Copy link." };
  // Only check when the channel changes, so other edits aren't held up.
  let slackNote = "";
  if (slack) {
    const { data: before } = await createAdminClient().from("clients").select("slack_channel_id").eq("id", clientId).maybeSingle();
    if (before?.slack_channel_id !== slackChannelId(slack)) {
      const check = await checkSlackChannel(slackChannelId(slack)!, get("name"), clientId);
      if (check.error) return { error: check.error };
      slackNote = check.note ?? "";
    }
  }
  if (rella && !isUrl(rella)) return { error: "Paste the full Rella link, starting with https://" };
  const website = get("website");
  const supabase = await createClient();
  const { error } = await supabase
    .from("clients")
    .update({
      name: get("name"),
      drive_folder_id: drive ? driveFolderId(drive) : null,
      slack_channel_id: slack ? slackChannelId(slack) : null,
      rella_space_url: rella || null,
      dubsado_email: get("dubsado_email").toLowerCase() || null,
      dubsado_project_url: get("dubsado_project") || null,
      website: website ? (/^https?:\/\//.test(website) ? website : `https://${website}`) : null,
      start_date: get("start_date") || null,
    })
    .eq("id", clientId);
  if (error) return { error: "Those changes couldn't be saved." };
  // Services, and health tracking to match (social clients get scorecards).
  const services = readServices(form);
  await supabase.from("clients").update({ services, ...(services.length ? { health_tracked: isSocial(services) } : {}) }).eq("id", clientId);
  revalidatePath("/team/engagement");
  revalidatePath("/team/clients");
  // Keep their first contract term starting on the same date (CEO dashboard).
  const startDate = get("start_date");
  if (startDate) {
    const admin = createAdminClient();
    const { data: first } = await admin.from("client_contracts").select("id").eq("client_id", clientId).order("start_date").limit(1).maybeSingle();
    if (first) await admin.from("client_contracts").update({ start_date: startDate, renewal_flagged_at: null }).eq("id", first.id);
    revalidatePath("/team/ceo");
  }
  // Branding and Content folders in their Drive folder, and any files that were waiting for it.
  if (drive) after(() => catchUpDrive({ clientId }));
  revalidatePath(`/team/clients/${clientId}`);
  return { ok: slackNote ? `Saved. ${slackNote}` : "Saved." };
}

export async function deleteClient(_: Result, form: FormData): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role !== "admin") return { error: "Only admins can delete clients." };
  const clientId = String(form.get("client"));
  const supabase = await createClient();
  const { data: client } = await supabase.from("clients").select("name").eq("id", clientId).single();
  if (!client) return { error: "That client wasn't found." };
  if (String(form.get("confirm") ?? "").trim() !== client.name) {
    return { error: `Type the client's name exactly (${client.name}) to confirm.` };
  }
  const { error } = await supabase.from("clients").delete().eq("id", clientId);
  if (error) return { error: "That client couldn't be deleted." };
  redirect("/team/clients");
}

// ---------------------------------------------------------------------------
// Monthly rhythm and task editing
// ---------------------------------------------------------------------------

/** Personal check-off on the monthly rhythm. Everyone, creators included, keeps their own list. */
export async function toggleRhythm(input: { week: number; item: number; checked: boolean }) {
  const v = await requireTeam();
  const supabase = await createClient();
  const key = { agency_id: v.agency.id, user_id: v.userId, month: monthKey(v.agency.timezone), week: input.week, item: input.item };
  if (input.checked) {
    await supabase.from("rhythm_checks").upsert(key);
  } else {
    await supabase.from("rhythm_checks").delete().match(key);
  }
  revalidatePath("/team");
}

export async function updateTask(_: Result, form: FormData): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role === "creator") return { error: VIEW_ONLY };
  const id = String(form.get("id"));
  const title = String(form.get("title") ?? "").trim();
  if (!title) return { error: "The task needs a name." };
  const statusIn = String(form.get("status"));
  if (!["todo", "doing", "waiting", "done"].includes(statusIn)) return { error: "Pick a status." };
  const clientId = String(form.get("client") ?? "") || null;
  const [kind, assignee] = String(form.get("assignee") ?? "").split(":");
  // "Everyone at the client" is a Waiting on client task every contact sees.
  const everyone = kind === "client" && assignee === "all";
  const status = everyone && statusIn !== "done" ? "waiting" : statusIn;
  const due = String(form.get("due") ?? "");
  const note = String(form.get("note") ?? "").trim() || null;

  const supabase = await createClient();
  const { data: before } = await supabase.from("tasks").select("*").eq("id", id).maybeSingle();
  if (!before) return { error: "That task wasn't found." };

  let contact: { display_name: string; email: string } | null = null;
  if (everyone && !clientId) return { error: "Pick the client this task is for." };
  if (kind === "client" && !everyone) {
    if (!clientId) return { error: "Pick the client this task is for." };
    const { data } = await supabase
      .from("client_users")
      .select("display_name, email")
      .eq("client_id", clientId)
      .eq("user_id", assignee)
      .maybeSingle();
    if (!data) return { error: "That person isn't on this client's portal." };
    contact = data;
  }

  const dueAt = due ? dateAtHour(due, 17, v.agency.timezone).toISOString() : null;
  const { error } = await supabase
    .from("tasks")
    .update({
      title,
      status,
      note,
      client_id: clientId,
      assignee_id: kind === "team" ? assignee : null,
      client_assignee_id: kind === "client" && !everyone ? assignee : null,
      due_at: dueAt,
      // A new due date or a new person starts the reminder schedule over.
      reminders_sent: dueAt !== before.due_at || assignee !== before.client_assignee_id ? 0 : before.reminders_sent,
      completed_at: status === "done" ? (before.completed_at ?? new Date().toISOString()) : null,
      // Choosing a client (or everyone there) on purpose makes it a client task, even if it started automatic.
      ...(kind === "client" ? { auto: false } : {}),
      // Only your team's own tasks repeat.
      repeat: kind === "team" && REPEATS.some((r) => r.key === form.get("repeat")) ? String(form.get("repeat")) : null,
    })
    .eq("id", id);
  if (status === "done" && before.status !== "done") await scheduleNextRepeat(id);
  if (error) return { error: "Those changes couldn't be saved. Is that teammate on this client?" };

  if (kind === "team" && assignee !== before.assignee_id && status !== "done") {
    await notifyUser(v.agency.id, clientId, assignee, {
      kind: "task", title: `${v.member.display_name.split(" ")[0]} assigned you: ${title}`, body: note, link: `/team/tasks/${id}`,
    }, v.userId);
  }
  const becameClientFacing = everyone || (kind === "team" && !before.auto && before.source !== "rella");
  if (clientId && status === "waiting" && (before.status !== "waiting" || (everyone && before.client_assignee_id)) && becameClientFacing) {
    await notifyClient(clientId, { kind: "task", title: `New task: ${title}`, body: note, link: "/portal" });
    await emailClient(
      clientId,
      `New task from your team: ${title}`,
      `Your team added a task for you:\n\n${title}${note ? `\n${note}` : ""}\n\nOpen your portal to see it and mark it done.\n${process.env.NEXT_PUBLIC_SITE_URL}/portal`,
    );
  }
  if (contact && assignee !== before.client_assignee_id && status !== "done") {
    await notifyClient(clientId!, { kind: "task", title: `New task: ${title}`, body: note, link: "/portal" }, [assignee]);
    await sendEmail(
      [contact.email],
      `${v.member.display_name} added a task for you`,
      `${title}${note ? `\n\n${note}` : ""}${dueAt ? `\n\nDue ${formatDue(new Date(dueAt), v.agency.timezone)}.` : ""}\n\nOpen your portal to mark it done.\n${process.env.NEXT_PUBLIC_SITE_URL}/portal`,
    );
  }
  revalidatePath("/team");
  revalidatePath(`/team/tasks/${id}`);
  if (clientId) revalidatePath(`/team/clients/${clientId}`);
  return { ok: "Saved." };
}

/** Delete without leaving the page (the task pop-up closes itself). */
export async function deleteTaskNow(id: string) {
  await requireEditor();
  const supabase = await createClient();
  const { data } = await supabase.from("tasks").delete().eq("id", id).select("client_id").maybeSingle();
  revalidatePath("/team");
  if (data?.client_id) revalidatePath(`/team/clients/${data.client_id}`);
}

export async function deleteTask(form: FormData) {
  await requireEditor();
  const supabase = await createClient();
  await supabase.from("tasks").delete().eq("id", String(form.get("id")));
  revalidatePath("/team");
  redirect(String(form.get("back") || "/team"));
}

// ---------------------------------------------------------------------------
// Google connection (admin only)
// ---------------------------------------------------------------------------

export async function setDeadlinesCalendar(form: FormData) {
  const v = await requireAdmin();
  const [id, ...name] = String(form.get("calendar") ?? "").split("|");
  if (id && isPersonalCalendar(id)) return; // Due dates come from a shared calendar, not someone's own.
  await createAdminClient()
    .from("agency_integrations")
    .update({ deadlines_calendar_id: id || null, deadlines_calendar_name: name.join("|") || null, updated_at: new Date().toISOString() })
    .eq("agency_id", v.agency.id);
  revalidateTag(`due-dates-${v.agency.id}`);
  revalidatePath("/team/settings");
  revalidatePath("/team");
}

export async function disconnectGoogle() {
  const v = await requireAdmin();
  await createAdminClient().from("agency_integrations").delete().eq("agency_id", v.agency.id);
  revalidateTag(`due-dates-${v.agency.id}`);
  revalidatePath("/team/settings");
}

// ---------------------------------------------------------------------------
// Content calendars: fix the month or link after sending
// ---------------------------------------------------------------------------

export async function editCalendar(_: Result, form: FormData): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role === "creator") return { error: VIEW_ONLY };
  const id = String(form.get("id"));
  const month = String(form.get("month") ?? "");
  const url = String(form.get("url") ?? "").trim();
  if (!/^\d{4}-\d{2}$/.test(month)) return { error: "Pick a month." };
  if (!/^https?:\/\//.test(url)) return { error: "Paste the full Rella link, starting with https://" };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("content_calendars")
    .update({ month: `${month}-01`, rella_url: url })
    .eq("id", id)
    .select("client_id")
    .single();
  if (error || !data) return { error: "That change couldn't be saved." };
  revalidatePath(`/team/clients/${data.client_id}`);
  revalidatePath("/portal");
  return { ok: "Saved. The deadline stays the same." };
}

// ---------------------------------------------------------------------------
// Account health: KPIs and weekly scorecards (team only)
// ---------------------------------------------------------------------------

function readKpi(form: FormData) {
  const num = (k: string) => Number(String(form.get(k) ?? "").replace(/[$,%\s]/g, ""));
  const unit = String(form.get("unit"));
  return {
    name: String(form.get("name") ?? "").trim(),
    unit: ["number", "percent", "currency"].includes(unit) ? unit : "number",
    higher_is_better: form.get("direction") !== "lower",
    good: num("good"),
    better: num("better"),
    best: num("best"),
    benchmark: String(form.get("benchmark") ?? "").trim() || null,
    cadence: form.get("cadence") === "monthly" ? "monthly" : "weekly",
  };
}

function kpiProblem(k: ReturnType<typeof readKpi>) {
  if (!k.name) return "Give the KPI a name.";
  if ([k.good, k.better, k.best].some((n) => !Number.isFinite(n))) return "Good, Better and Best need to be numbers.";
  const ordered = k.higher_is_better ? k.good <= k.better && k.better <= k.best : k.good >= k.better && k.better >= k.best;
  if (!ordered) {
    return k.higher_is_better
      ? "For this KPI, Good should be the lowest goal and Best the highest."
      : "When lower is better, Good should be the highest number and Best the lowest.";
  }
  return null;
}

export async function saveKpi(_: Result, form: FormData): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role === "creator") return { error: VIEW_ONLY };
  const clientId = String(form.get("client"));
  const id = String(form.get("id") ?? "");
  const kpi = readKpi(form);
  const problem = kpiProblem(kpi);
  if (problem) return { error: problem };
  const supabase = await createClient();
  const { error } = id
    ? await supabase.from("kpis").update(kpi).eq("id", id)
    : await supabase.from("kpis").insert({ ...kpi, agency_id: v.agency.id, client_id: clientId, position: Date.now() % 1_000_000 });
  if (error) return { error: "That KPI couldn't be saved." };
  revalidatePath(`/team/clients/${clientId}`);
  return { ok: id ? "KPI updated." : "KPI added." };
}

export async function deleteKpi(form: FormData) {
  await requireEditor();
  const supabase = await createClient();
  const clientId = String(form.get("client"));
  await supabase.from("kpis").delete().eq("id", String(form.get("id")));
  revalidatePath(`/team/clients/${clientId}`);
}

export async function saveScorecard(_: Result, form: FormData): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role === "creator") return { error: VIEW_ONLY };
  const clientId = String(form.get("client"));
  // The Monthly client check sends a month (yyyy-mm) and saves on the 1st; the weekly scorecard sends a date.
  const month = String(form.get("month") ?? "");
  const monthly = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  const date = String(form.get("week") ?? "");
  if (!monthly && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Pick the week you're reviewing." };
  const week = monthly ? `${month}-01` : weekStart(date);
  const supabase = await createClient();

  const rows: { kpi_id: string; client_id: string; week: string; value: number; entered_by: string }[] = [];
  const cleared: string[] = [];
  for (const [key, raw] of form.entries()) {
    if (!key.startsWith("kpi:")) continue;
    const text = String(raw).replace(/[$,%\s]/g, "");
    if (text === "") { cleared.push(key.slice(4)); continue; }
    const value = Number(text);
    if (!Number.isFinite(value)) return { error: "Scorecard values need to be numbers." };
    rows.push({ kpi_id: key.slice(4), client_id: clientId, week, value, entered_by: v.userId });
  }
  if (rows.length) {
    const { error } = await supabase.from("kpi_entries").upsert(rows);
    if (error) return { error: "The scorecard couldn't be saved." };
  }
  if (cleared.length) await supabase.from("kpi_entries").delete().eq("week", week).in("kpi_id", cleared);

  const note = String(form.get("note") ?? "").trim();
  if (note) await supabase.from("scorecard_notes").upsert({ client_id: clientId, week, note, updated_by: v.userId, updated_at: new Date().toISOString() });
  else await supabase.from("scorecard_notes").delete().eq("client_id", clientId).eq("week", week);

  // Saving checks off that client's "update this week's scorecard" (or monthly client check) task.
  await supabase
    .from("tasks")
    .update({ status: "done", completed_at: new Date().toISOString() })
    .eq("client_id", clientId)
    .eq("source", monthly ? "client_check" : "scorecard")
    .neq("status", "done");

  revalidatePath(`/team/clients/${clientId}`);
  revalidatePath("/team/clients");
  revalidatePath("/team");
  return { ok: monthly ? "Monthly client check saved." : "Scorecard saved." };
}

export async function saveNewClientTasks(_: Result, form: FormData): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role !== "admin") return { error: "Only admins can change this list." };
  const titles = form.getAll("title").map((t) => String(t).trim());
  const days = form.getAll("days").map((d) => Math.max(0, Math.min(365, Math.round(Number(d) || 0))));
  const assignees = form.getAll("assignee").map(String);
  const list = titles
    .map((title, i) => ({ title, days: days[i] ?? 0, assignee: assignees[i] === "me" ? "me" : "account_manager" }))
    .filter((t) => t.title)
    .sort((a, b) => a.days - b.days);
  const supabase = await createClient();
  const { error } = await supabase.from("agencies").update({ new_client_tasks: list }).eq("id", v.agency.id);
  if (error) return { error: "The list couldn't be saved." };
  revalidatePath("/team/settings");
  return { ok: `Saved ${list.length} tasks. New clients from now on get this list.` };
}

/** Account managers and admins can set the client's contract link from the onboarding panel. */
export async function setContractLink(_: Result, form: FormData): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role !== "admin") return { error: ADMIN_ONLY };
  const clientId = String(form.get("client"));
  const url = String(form.get("contract") ?? "").trim();
  if (url && !isUrl(url)) return { error: "Paste the full contract link, starting with https://" };
  const supabase = await createClient();
  // RLS limits client edits to admins, so confirm access, then save just this field.
  const { data: ok } = await supabase.rpc("can_edit_client", { c: clientId });
  if (!ok) return { error: "You don't have access to change this client." };
  const { error } = await createAdminClient().from("clients").update({ dubsado_project_url: url || null }).eq("id", clientId);
  if (error) return { error: "The link couldn't be saved." };
  revalidatePath(`/team/clients/${clientId}`);
  return { ok: url ? "Saved. The client now sees an Open contract button." : "Removed." };
}

/** Days an archived client can still get into their portal before their logins are removed. */
const ARCHIVE_GRACE_DAYS = 30;

export async function archiveClient(form: FormData) {
  const v = await requireAdmin();
  const clientId = String(form.get("client"));
  const archive = form.get("archive") === "1";
  const supabase = await createClient();
  const now = new Date();
  const endsAt = new Date(now.getTime() + ARCHIVE_GRACE_DAYS * 86_400_000);
  await supabase
    .from("clients")
    .update(archive
      ? { archived_at: now.toISOString(), archived_by: v.userId, access_ends_at: endsAt.toISOString() }
      : { archived_at: null, archived_by: null, access_ends_at: null, logins_removed_at: null })
    .eq("id", clientId);
  if (archive) {
    // Let their people know how long they have to download what they need.
    const { data: contacts } = await createAdminClient().from("client_users").select("email").eq("client_id", clientId);
    const when = endsAt.toLocaleDateString("en-US", { timeZone: v.agency.timezone, weekday: "long", month: "long", day: "numeric", year: "numeric" });
    const short = v.agency.brand.shortName ?? v.agency.name;
    if (contacts?.length) {
      await sendEmail(
        contacts.map((c) => c.email),
        `Your ${short} portal closes on ${when}`,
        `Thank you for working with ${short}.\n\nYour portal will stay open until ${when} so you can download your strategy, reports, content calendars and anything else you'd like to keep. After that, your login will be closed.\n\nOpen your portal:\n${process.env.NEXT_PUBLIC_SITE_URL}/portal`,
      );
    }
  }
  revalidatePath("/team", "layout");
  // From the Clients list, stay on the list you were looking at.
  if (form.get("from") === "list") redirect(archive ? "/team/clients?done=archived" : "/team/clients?archived=1&done=restored");
  redirect(archive ? "/team/clients?archived=1&done=archived" : `/team/clients/${clientId}?restored=1`);
}

/** Saves (or clears) the client's logo after the browser uploaded it to storage. */
export async function setClientLogo(input: { clientId: string; path: string | null }): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role !== "admin") return { error: ADMIN_ONLY };
  const supabase = await createClient();
  const { data: ok } = await supabase.rpc("can_edit_client", { c: input.clientId });
  if (!ok) return { error: "You don't have access to change this client." };
  if (input.path && !input.path.startsWith(`${v.agency.id}/${input.clientId}/`)) return { error: "That file is in the wrong place. Try again." };
  const { error } = await createAdminClient().from("clients").update({ logo_path: input.path }).eq("id", input.clientId);
  if (error) return { error: "The logo couldn't be saved." };
  revalidatePath(`/team/clients/${input.clientId}`);
  revalidatePath("/team/clients");
  return { ok: input.path ? "Logo saved. It now shows on their portal." : "Logo removed." };
}

/** Drag and drop on the task board. Moving a team task to Waiting on client tells the client (never for automatic tasks, which stay the team's). */
export async function setTaskStatus(id: string, status: string) {
  await requireEditor();
  if (!["todo", "doing", "waiting", "done"].includes(status)) return;
  const supabase = await createClient();
  const { data: before } = await supabase.from("tasks").select("status, client_id, client_assignee_id, title, note, auto, source").eq("id", id).maybeSingle();
  if (!before || before.status === status) return;
  await supabase
    .from("tasks")
    .update({ status, completed_at: status === "done" ? new Date().toISOString() : null })
    .eq("id", id);
  if (status === "done") await scheduleNextRepeat(id);
  if (status === "waiting" && before.client_id && !before.client_assignee_id && !before.auto && before.source !== "rella") {
    await notifyClient(before.client_id, { kind: "task", title: `New task: ${before.title}`, body: before.note, link: "/portal" });
    await emailClient(
      before.client_id,
      `New task from your team: ${before.title}`,
      `Your team added a task for you:\n\n${before.title}${before.note ? `\n${before.note}` : ""}\n\nOpen your portal to see it and mark it done.\n${process.env.NEXT_PUBLIC_SITE_URL}/portal`,
    );
  }
  revalidatePath("/team");
  if (before.client_id) revalidatePath(`/team/clients/${before.client_id}`);
}

/**
 * A task dragged onto a board column. Date columns set the due date to match
 * (today, tomorrow, or two weeks out) unless it already fits; Waiting On Client
 * changes the status instead. Leaving Waiting On Client puts it back to do.
 */
export async function moveTaskToLane(id: string, lane: string) {
  const v = await requireEditor();
  if (lane === "waiting") return setTaskStatus(id, "waiting");
  if (!["today", "week", "later"].includes(lane)) return;
  const supabase = await createClient();
  const { data: t } = await supabase.from("tasks").select("status, due_at, client_id").eq("id", id).maybeSingle();
  if (!t) return;
  const tz = v.agency.timezone;
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);
  const today = day(new Date());
  const plus = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const due = t.due_at ? day(new Date(t.due_at)) : null;
  const fits = lane === "today" ? due === today : lane === "week" ? !!due && due > today && due <= plus(6) : !due || due > plus(6);
  const update: { due_at?: string; status?: string } = {};
  if (!fits) update.due_at = dateAtHour(lane === "today" ? today : lane === "week" ? plus(1) : plus(14), 17, tz).toISOString();
  if (t.status === "waiting") update.status = "todo";
  if (!Object.keys(update).length) return;
  await supabase.from("tasks").update(update).eq("id", id);
  revalidatePath("/team");
  if (t.client_id) revalidatePath(`/team/clients/${t.client_id}`);
}

/** Team adds a person to a client's portal (client seats are capped at 2). */
export async function addClientContact(_: Result, form: FormData): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role !== "admin") return { error: ADMIN_ONLY };
  const clientId = String(form.get("client"));
  const name = String(form.get("name") ?? "").trim();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!name || !email) return { error: "Add their name and email." };
  const supabase = await createClient();
  const { data: ok } = await supabase.rpc("can_edit_client", { c: clientId });
  if (!ok) return { error: "You don't have access to change this client." };
  const { count } = await supabase.from("client_users").select("*", { count: "exact", head: true }).eq("client_id", clientId);
  if ((count ?? 0) >= 2) return { error: "This client already has 2 people on their portal, which is the limit. Remove someone first." };

  const { inviteToPortal } = await import("@/lib/invites.server");
  const sent = await inviteToPortal({ clientId, email, name, role: count ? "member" : "owner" });
  if (sent.error) return { error: sent.error };
  const admin = createAdminClient();
  // The saved "invite later" contact has now been invited.
  await admin.from("clients").update({ contact_name: null, contact_email: null }).eq("id", clientId).ilike("contact_email", email);
  // Their Drive folder is shared with the client: share it with this person too.
  const { data: shared } = await admin.from("clients").select("drive_shared").eq("id", clientId).maybeSingle();
  if (shared?.drive_shared) after(async () => { const { setClientDriveAccess } = await import("@/lib/drive"); await setClientDriveAccess(clientId, true); });
  revalidatePath(`/team/clients/${clientId}`);
  return { ok: `Invite sent to ${name}. Their link works for a week, and they'll get a reminder 2 days before it expires.` };
}

/** Take someone off a client's portal, the owner included. If the owner goes, the other person becomes the owner. */
export async function removeClientContact(form: FormData) {
  // Client details: only admins change them.
  await requireAdmin();
  const clientId = String(form.get("client"));
  const userId = String(form.get("user"));
  const supabase = await createClient();
  const { data: canEdit } = await supabase.rpc("can_edit_client", { c: clientId });
  if (!canEdit) return;
  const admin = createAdminClient();
  await admin.from("client_users").delete().eq("client_id", clientId).eq("user_id", userId);
  const { data: left } = await admin.from("client_users").select("user_id, role").eq("client_id", clientId).order("created_at");
  if (left?.length && !left.some((p) => p.role === "owner")) {
    await admin.from("client_users").update({ role: "owner" }).eq("client_id", clientId).eq("user_id", left[0].user_id);
  }
  revalidatePath(`/team/clients/${clientId}`);
}

/** Change the name a client contact goes by in their portal (greeting, menu and Members). */
export async function renameClientContact(_: Result, form: FormData): Promise<Result> {
  // Client details: only admins change them.
  await requireAdmin();
  const clientId = String(form.get("client"));
  const userId = String(form.get("user"));
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  if (!name) return { error: "Add their name." };
  const supabase = await createClient();
  const { data: canEdit } = await supabase.rpc("can_edit_client", { c: clientId });
  if (!canEdit) return { error: "You can't change this client's portal." };
  const { error } = await createAdminClient().from("client_users").update({ display_name: name }).eq("client_id", clientId).eq("user_id", userId);
  if (error) return { error: "That name couldn't be saved." };
  revalidatePath(`/team/clients/${clientId}`);
  revalidatePath("/portal", "layout");
  return { ok: "Name saved." };
}

/** Set what a client gets from us. Social clients have their health tracked; everyone else is "Not tracked". */
export async function setClientServices(clientId: string, picked: string[]): Promise<Result> {
  await requireEditor();
  const supabase = await createClient();
  const { data: canEdit } = await supabase.rpc("can_edit_client", { c: clientId });
  if (!canEdit) return { error: "You can't change this client." };
  const form = new FormData();
  picked.forEach((p) => form.append("services", p));
  const services = readServices(form);
  const { error } = await createAdminClient().from("clients")
    .update({ services, ...(services.length ? { health_tracked: isSocial(services) } : {}) }).eq("id", clientId);
  if (error) return { error: "Services couldn't be saved." };
  if (services.length && !isSocial(services)) await clearScorecardTasks(clientId);
  revalidatePath("/team/clients");
  revalidatePath(`/team/clients/${clientId}`);
  revalidatePath("/team/engagement");
  return { ok: "Saved." };
}

/**
 * Make sure a Slack channel is this client's own: not linked to another client,
 * and not named for one (like #epting-events on 100 Prince Condos).
 */
async function checkSlackChannel(channelId: string, clientName: string, clientId: string | null): Promise<{ error?: string; note?: string }> {
  const admin = createAdminClient();
  let taken = admin.from("clients").select("name").eq("slack_channel_id", channelId).is("archived_at", null).limit(1);
  if (clientId) taken = taken.neq("id", clientId);
  const { data: owner } = await taken.maybeSingle();
  if (owner) return { error: `That Slack channel already belongs to ${owner.name}. Each client needs their own channel.` };
  const info = await slackChannelInfo(channelId);
  if (!info) return {};
  let q = admin.from("clients").select("name").is("archived_at", null);
  if (clientId) q = q.neq("id", clientId);
  const { data: others } = await q;
  const other = channelBelongsToOther(info.name, clientName, (others ?? []).map((o) => o.name));
  if (other) return { error: `That link is for #${info.name}, which looks like ${other}'s channel. Copy the link from ${clientName}'s own channel.` };
  return { note: info.isMember ? `Linked to #${info.name}.` : `Linked to #${info.name}. Type /invite @Cali Ko Portal in that channel so messages come through.` };
}

/** A client whose health isn't tracked doesn't need the scorecard reminders already waiting for them. */
async function clearScorecardTasks(clientId: string) {
  await createAdminClient().from("tasks").delete().eq("client_id", clientId).in("source", ["scorecard", "client_check"]).neq("status", "done");
  revalidatePath("/team");
}

/** Turn a client's health rating on or off (off shows "Not tracked", with no scorecard reminders). */
export async function setHealthTracked(clientId: string, tracked: boolean): Promise<Result> {
  await requireEditor();
  const supabase = await createClient();
  const { data: canEdit } = await supabase.rpc("can_edit_client", { c: clientId });
  if (!canEdit) return { error: "You can't change this client." };
  const { error } = await createAdminClient().from("clients").update({ health_tracked: tracked }).eq("id", clientId);
  if (error) return { error: "That couldn't be saved." };
  if (!tracked) await clearScorecardTasks(clientId);
  revalidatePath(`/team/clients/${clientId}`);
  revalidatePath("/team/clients");
  return { ok: tracked ? "Tracking health." : "Not tracking health." };
}

/** Put back any client health template KPIs that were removed from a social client. */
export async function addHealthTemplate(form: FormData) {
  await requireEditor();
  const clientId = String(form.get("client"));
  const supabase = await createClient();
  const { data: canEdit } = await supabase.rpc("can_edit_client", { c: clientId });
  if (!canEdit) return;
  await createAdminClient().rpc("seed_health_template", { c: clientId });
  revalidatePath(`/team/clients/${clientId}`);
}

/** A teammate adds, replaces or removes their own photo. */
export async function setMyPhoto(path: string | null): Promise<Result> {
  const v = await requireTeam();
  if (path && !path.startsWith(`${v.userId}/`)) return { error: "That photo is in the wrong place. Try again." };
  const { error } = await createAdminClient()
    .from("agency_members")
    .update({ avatar_path: path })
    .eq("user_id", v.userId)
    .eq("agency_id", v.agency.id);
  if (error) return { error: "Your photo couldn't be saved." };
  revalidatePath("/", "layout");
  return { ok: path ? "Photo saved." : "Photo removed." };
}

/** Admins add a template for the team: a link, a file, or both. */
export async function addTemplate(input: { title: string; description: string; url: string; filePath: string | null; fileName: string | null; visibleTo: string[]; section?: "templates" | "sops" }): Promise<Result> {
  const v = await requireAdmin().catch(() => null);
  if (!v) return { error: "Only admins can add templates." };
  const title = input.title.trim();
  const url = input.url.trim() || null;
  if (!title) return { error: "Give the template a name." };
  if (!url && !input.filePath) return { error: "Add a link or a file." };
  if (url && !/^https:\/\/\S+$/.test(url)) return { error: "Links need to start with https://" };
  if (input.filePath && !input.filePath.startsWith(`${v.agency.id}/`)) return { error: "That file is in the wrong place. Try again." };
  const supabase = await createClient();
  const { error } = await supabase.from("agency_templates").insert({
    agency_id: v.agency.id, title, description: input.description.trim() || null, url,
    file_path: input.filePath, file_name: input.fileName, created_by: v.userId,
    // Admins always see templates; the others only when chosen.
    visible_to: ["admin", ...input.visibleTo.filter((r) => r === "account_manager" || r === "creator")],
    section: input.section === "sops" ? "sops" : "templates",
  });
  if (error) return { error: "The template couldn't be saved." };
  revalidatePath("/team/templates");
  return { ok: input.section === "sops" ? "SOP added." : "Template added." };
}

export async function deleteTemplate(form: FormData) {
  const v = await requireAdmin();
  const supabase = await createClient();
  const { data } = await supabase.from("agency_templates").select("file_path").eq("id", String(form.get("id"))).eq("agency_id", v.agency.id).maybeSingle();
  if (!data) return;
  await supabase.from("agency_templates").delete().eq("id", String(form.get("id")));
  if (data.file_path) await supabase.storage.from("templates").remove([data.file_path]);
  revalidatePath("/team/templates");
}


/** The team marks a content calendar approved for the client (for example, they said yes by phone). */
export async function markCalendarApproved(form: FormData) {
  await requireEditor();
  const id = String(form.get("id"));
  const supabase = await createClient();
  const { data } = await supabase
    .from("content_calendars")
    .update({ status: "approved", resolved_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "pending")
    .select("client_id")
    .maybeSingle();
  if (!data) return;
  revalidatePath("/team");
  revalidatePath(`/team/clients/${data.client_id}`);
  revalidatePath("/portal", "layout");
}

/** Add an internal project brief to a client: a link, a file, or both. */
export async function addBrief(input: { clientId: string; title: string; notes: string; url: string; filePath: string | null; fileName: string | null }): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role === "creator") return { error: VIEW_ONLY };
  const title = input.title.trim();
  const url = input.url.trim() || null;
  if (!title) return { error: "Give the brief a name." };
  if (!url && !input.filePath) return { error: "Add a link or a file." };
  if (url && !/^https:\/\/\S+$/.test(url)) return { error: "Links need to start with https://" };
  if (input.filePath && !input.filePath.startsWith(`${v.agency.id}/${input.clientId}/`)) return { error: "That file is in the wrong place. Try again." };
  const supabase = await createClient();
  const { error } = await supabase.from("client_briefs").insert({
    agency_id: v.agency.id, client_id: input.clientId, title, notes: input.notes.trim() || null, url,
    file_path: input.filePath, file_name: input.fileName, created_by: v.userId,
  });
  if (error) return { error: "The brief couldn't be saved." };
  revalidatePath(`/team/clients/${input.clientId}`);
  return { ok: "Brief added." };
}

export async function deleteBrief(form: FormData) {
  await requireEditor();
  const supabase = await createClient();
  const { data } = await supabase.from("client_briefs").select("client_id, file_path").eq("id", String(form.get("id"))).maybeSingle();
  if (!data) return;
  await supabase.from("client_briefs").delete().eq("id", String(form.get("id")));
  if (data.file_path) await supabase.storage.from("briefs").remove([data.file_path]);
  revalidatePath(`/team/clients/${data.client_id}`);
}

/**
 * Send a client a questionnaire (social media, website or branding), at onboarding or any time
 * after, and email the people chosen. Sending one they've had before opens it back up with their
 * earlier answers kept so they can update them, unless the team chooses to start fresh.
 */
export async function sendQuestionnaire(_: Result, form: FormData): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role !== "admin") return { error: ADMIN_ONLY };
  const clientId = String(form.get("client") ?? "");
  const kind = String(form.get("form") ?? "");
  if (!isForm(kind)) return { error: "Choose which questionnaire to send." };
  const supabase = await createClient();
  const { data: canEdit } = await supabase.rpc("can_edit_client", { c: clientId });
  if (!canEdit) return { error: "You don't have access to this client." };
  const admin = createAdminClient();
  const [{ data: step }, { data: contacts }, { data: questions }, { data: before }] = await Promise.all([
    admin.from("onboarding_steps").select("id").eq("agency_id", v.agency.id).eq("kind", "questionnaire").maybeSingle(),
    admin.from("client_users").select("user_id, display_name, email").eq("client_id", clientId),
    admin.from("questions").select("id").eq("agency_id", v.agency.id).eq("form", kind),
    admin.from("client_questionnaires").select("form").eq("client_id", clientId).eq("form", kind).maybeSingle(),
  ]);
  if (!questions?.length) return { error: `The ${formTitle(kind).toLowerCase()} has no questions yet.` };
  const picked = new Set(form.getAll("contact").map(String));
  const to = (contacts ?? []).filter((c) => picked.has(c.user_id));
  // With no portal logins yet it just waits on their to-do list; otherwise someone has to get it.
  if (contacts?.length && !to.length) return { error: "Choose who should fill it out." };

  const { error } = await admin.from("client_questionnaires").upsert(
    { client_id: clientId, form: kind, sent_at: new Date().toISOString(), sent_by: v.userId, submitted_at: null },
    { onConflict: "client_id,form" },
  );
  if (error) return { error: "That questionnaire couldn't be sent. Try again." };
  // Back on their onboarding checklist until it's in.
  if (step) await admin.from("client_step_status").delete().eq("client_id", clientId).eq("step_id", step.id);
  const fresh = form.get("fresh") === "on";
  if (fresh) await admin.from("answers").delete().eq("client_id", clientId).in("question_id", questions.map((q) => q.id));

  const title = formTitle(kind).toLowerCase();
  const link = `/portal/questionnaire?form=${kind}`;
  const note = String(form.get("note") ?? "").trim();
  if (to.length) {
    const short = v.agency.brand.shortName ?? v.agency.name;
    const what = !before ? `sent you a ${title}` : `opened your ${title} back up${fresh ? "" : " so you can review and update your answers"}`;
    await sendEmail(
      to.map((c) => c.email),
      `Please fill out your ${short} ${title}`,
      `${v.member.display_name} ${what}.${note ? `\n\n${note}` : ""}\n\nOpen it here:\n${process.env.NEXT_PUBLIC_SITE_URL}${link}`,
    );
    await notifyClient(clientId, { kind: "task", title: `Your ${title} is ready`, body: note || null, link }, to.map((c) => c.user_id));
  }
  revalidatePath(`/team/clients/${clientId}`);
  return { ok: to.length ? `Sent to ${to.map((c) => c.display_name.split(" ")[0]).join(" and ")}.` : "Added to their to-do list. They'll see it when they sign in." };
}

/** Team page: set which clients a teammate is on, all at once. Account managers stay on their own accounts. */
export async function setTeammateClients(_: Result, form: FormData): Promise<Result> {
  const v = await requireAdmin().catch(() => null);
  if (!v) return { error: "Only admins can change this." };
  const userId = String(form.get("user") ?? "");
  const wanted = new Set(form.getAll("client").map(String));
  const supabase = await createClient();
  const [{ data: clients }, { data: current }] = await Promise.all([
    supabase.from("clients").select("id, account_manager_id").eq("agency_id", v.agency.id).is("archived_at", null),
    supabase.from("client_team").select("client_id").eq("user_id", userId),
  ]);
  const active = new Set((clients ?? []).map((c) => c.id));
  const manages = new Set((clients ?? []).filter((c) => c.account_manager_id === userId).map((c) => c.id));
  const now = new Set((current ?? []).map((r) => r.client_id).filter((id) => active.has(id)));
  const add = [...wanted].filter((id) => active.has(id) && !now.has(id));
  const remove = [...now].filter((id) => !wanted.has(id) && !manages.has(id));
  if (add.length) {
    await supabase.from("client_team").upsert(add.map((client_id) => ({ client_id, user_id: userId })), { ignoreDuplicates: true });
    for (const id of add) await tellAddedToClient(id, [userId], v.userId);
  }
  if (remove.length) await supabase.from("client_team").delete().eq("user_id", userId).in("client_id", remove);
  revalidatePath("/team/team");
  [...add, ...remove].forEach((id) => revalidatePath(`/team/clients/${id}`));
  return { ok: add.length || remove.length ? "Clients updated." : "No changes." };
}

/** Save the new client's onboarding tasks after the team has looked them over. */
export async function addReviewedTasks(clientId: string, tasks: ProposedTask[]): Promise<Result> {
  const v = await requireAdmin().catch(() => null);
  if (!v) return { error: "Only admins can add clients." };
  const rows = tasks
    .map((t) => ({ ...t, title: t.title.trim() }))
    .filter((t) => t.title && /^\d{4}-\d{2}-\d{2}$/.test(t.date))
    .map((t) => ({
      agency_id: v.agency.id, client_id: clientId, title: t.title, note: t.note?.trim() || null,
      due_at: dateAtHour(t.date, 17, v.agency.timezone).toISOString(), assignee_id: t.assignee_id || null,
      source: "manual", auto: true, created_by: v.userId,
    }));
  if (rows.length) {
    const { error } = await (await createClient()).from("tasks").insert(rows);
    if (error) return { error: "Those tasks couldn't be saved." };
  }
  revalidatePath(`/team/clients/${clientId}`);
  revalidatePath("/team");
  return { ok: rows.length ? `${rows.length} task${rows.length === 1 ? "" : "s"} added.` : "No tasks added." };
}

/** Admins: a service's project timeline in Settings. */
export async function saveProjectTasks(_: Result, form: FormData): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role !== "admin") return { error: "Only admins can change this list." };
  const project = String(form.get("project") ?? "");
  if (!isProject(project)) return { error: "That project wasn't found." };
  const list = readTemplate(form);
  const { error } = await createAdminClient().from("agencies")
    .update({ project_tasks: { ...(v.agency.project_tasks ?? {}), [project]: list } }).eq("id", v.agency.id);
  if (error) return { error: "The list couldn't be saved." };
  revalidatePath("/team/settings");
  return { ok: `Saved ${list.length} tasks. New ${projectLabel(project).toLowerCase()} projects get this timeline.` };
}

/**
 * Start a new project (website, branding or any other service): post its timeline (as looked over and changed on the
 * client's page) to the team, and let each person know what's coming their way.
 */
export async function addProjectTasks(clientId: string, project: string, tasks: ProposedTask[]): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role !== "admin") return { error: ADMIN_ONLY };
  if (!isProject(project)) return { error: "That project wasn't found." };
  const supabase = await createClient();
  const { data: canEdit } = await supabase.rpc("can_edit_client", { c: clientId });
  if (!canEdit) return { error: "You don't have access to this client." };
  const rows = tasks
    .map((t) => ({ ...t, title: t.title.trim().slice(0, 300) }))
    .filter((t) => t.title && /^\d{4}-\d{2}-\d{2}$/.test(t.date))
    .map((t) => ({
      agency_id: v.agency.id, client_id: clientId, title: t.title, note: t.note?.trim().slice(0, 4000) || null,
      due_at: dateAtHour(t.date, 17, v.agency.timezone).toISOString(), assignee_id: t.assignee_id || null,
      source: "manual", auto: true, created_by: v.userId,
    }));
  if (!rows.length) return { error: "Add at least one task." };
  // Admin client: an account manager can start a project with tasks for teammates on the account.
  const admin = createAdminClient();
  const { error } = await admin.from("tasks").insert(rows);
  if (error) return { error: "Those tasks couldn't be saved." };
  const { data: client } = await supabase.from("clients").select("name, services").eq("id", clientId).maybeSingle();
  // The client now gets this service too. (Clients with no services set yet are treated as social, so leave them be.)
  if (client?.services?.length && !client.services.includes(project)) {
    const services = SERVICES.map((x) => x.id).filter((x) => x === project || (client.services ?? []).includes(x));
    await admin.from("clients").update({ services }).eq("id", clientId);
    revalidatePath("/team/clients");
  }
  const label = projectLabel(project).toLowerCase();
  for (const who of new Set(rows.map((r) => r.assignee_id).filter(Boolean) as string[])) {
    const mine = rows.filter((r) => r.assignee_id === who);
    await notifyUser(v.agency.id, clientId, who, {
      kind: "task",
      title: `${client?.name ?? "A client"}'s ${label} project: ${mine.length} task${mine.length === 1 ? "" : "s"} for you`,
      body: `${v.member.display_name} started the ${label} project. First up: ${mine[0].title}.`,
      link: `/team/clients/${clientId}`,
    }, v.userId);
  }
  revalidatePath(`/team/clients/${clientId}`);
  revalidatePath("/team");
  return { ok: `${rows.length} ${label} task${rows.length === 1 ? "" : "s"} added.` };
}

/** Admins: the Google Drive folder new clients' folders are made in. */
export async function setClientsFolder(_: Result, form: FormData): Promise<Result> {
  const v = await requireAdmin().catch(() => null);
  if (!v) return { error: "Only admins can change this." };
  const link = String(form.get("folder") ?? "").trim();
  const id = link ? driveFolderId(link) : null;
  if (link && !id) return { error: "That doesn't look like a Google Drive folder link. It should have /folders/ in it." };
  const { error } = await createAdminClient().from("agencies").update({ drive_clients_folder_id: id }).eq("id", v.agency.id);
  if (error) return { error: "That couldn't be saved." };
  revalidatePath("/team/settings");
  return { ok: id ? "Saved. New clients get their folder in here." : "Removed." };
}

/** Admins: the one Google Drive folder the SOPs tab shows. */
export async function setSopFolder(_: Result, form: FormData): Promise<Result> {
  const v = await requireAdmin().catch(() => null);
  if (!v) return { error: "Only admins can change this." };
  const link = String(form.get("folder") ?? "").trim();
  if (link && !driveFolderId(link)) return { error: "That doesn't look like a Google Drive folder link. It should have /folders/ in it." };
  const { error } = await (await createClient()).from("agencies").update({ sop_folder_url: link || null }).eq("id", v.agency.id);
  if (error) return { error: "That couldn't be saved." };
  revalidatePath("/team/templates");
  return { ok: link ? "Saved." : "Removed." };
}

/** Send someone who hasn't joined their portal a fresh invite link. */
export async function resendClientInvite(clientId: string, userId: string): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role !== "admin") return { error: ADMIN_ONLY };
  const { data: canEdit } = await (await createClient()).rpc("can_edit_client", { c: clientId });
  if (!canEdit) return { error: "You don't have access to this client." };
  const { sendPortalInvite } = await import("@/lib/invites.server");
  const ok = await sendPortalInvite({ client_id: clientId, user_id: userId }, { manual: true });
  revalidatePath(`/team/clients/${clientId}`);
  return ok ? { ok: "New invite sent. It works for a week." } : { error: "That invite couldn't be sent." };
}

/** Email a client contact who's already joined their sign-in page and a set-a-new-password link. */
export async function sendClientLoginLink(clientId: string, userId: string): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role !== "admin") return { error: ADMIN_ONLY };
  const supabase = await createClient();
  const { data: canEdit } = await supabase.rpc("can_edit_client", { c: clientId });
  if (!canEdit) return { error: "You don't have access to this client." };
  const { data: cu } = await supabase.from("client_users").select("email, display_name").eq("client_id", clientId).eq("user_id", userId).maybeSingle();
  if (!cu) return { error: "That person isn't on this portal." };
  const { sendLoginLink } = await import("@/lib/invites.server");
  const ok = await sendLoginLink({ email: cu.email, name: cu.display_name }, { what: "portal", short: v.agency.brand?.shortName ?? v.agency.name });
  return ok ? { ok: `Login link sent to ${cu.email}.` } : { error: "That email couldn't be sent." };
}

/** Admins: email a teammate their sign-in page and a set-a-new-password link (or a fresh invite if they never joined). */
export async function sendTeammateLoginLink(userId: string): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role !== "admin") return { error: "Only admins can send teammates login links." };
  const { data: m } = await createAdminClient().from("agency_members").select("email, display_name").eq("agency_id", v.agency.id).eq("user_id", userId).maybeSingle();
  if (!m) return { error: "That teammate wasn't found." };
  const { sendLoginLink } = await import("@/lib/invites.server");
  const ok = await sendLoginLink({ email: m.email, name: m.display_name }, { what: "team workspace", short: v.agency.brand?.shortName ?? v.agency.name });
  return ok ? { ok: `Login link sent to ${m.email}.` } : { error: "That email couldn't be sent." };
}

/** Share a client's Google Drive folder with the people on their portal (or stop sharing). */
export async function setDriveShared(clientId: string, on: boolean): Promise<Result> {
  const v = await requireTeam();
  if (v.member.role !== "admin") return { error: ADMIN_ONLY };
  const { data: canEdit } = await (await createClient()).rpc("can_edit_client", { c: clientId });
  if (!canEdit) return { error: "You don't have access to this client." };
  const { setClientDriveAccess } = await import("@/lib/drive");
  const r = await setClientDriveAccess(clientId, on);
  revalidatePath(`/team/clients/${clientId}`);
  revalidatePath("/portal", "layout");
  return r;
}
