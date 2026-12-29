"use server";

import { revalidatePath } from "next/cache";
import { canSeeScorecards, isOwner } from "@/lib/ceo";
import { requireTeam } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { notifyUser } from "@/lib/notifications";
import { cleanTopics, lastMonthOf, postContent, QUARTER, quarterText, type PostedReview, type Review, type ReviewScores } from "@/lib/teamReviews";
import { cleanCard, cleanValues, quarterMonths } from "@/lib/teamScorecard";
import { loadScorecards, quarterScores } from "@/lib/teamScorecard.server";

type Result = { error?: string; ok?: string };

async function requireViewer() {
  const v = await requireTeam();
  if (!canSeeScorecards(v.agency, v.userId, v.member.role)) throw new Error("Only the owner (and admins they share with) can do that.");
  return v;
}

/** Put someone in a position (or back to the automatic match), dropping any scorecard of their own. */
export async function setPosition(userId: string, templateId: string | null): Promise<Result> {
  const v = await requireViewer();
  const { error } = await (await createClient()).from("team_scorecards")
    .upsert({ agency_id: v.agency.id, user_id: userId, template_id: templateId, custom: false, updated_at: new Date().toISOString() });
  if (error) return { error: "That couldn't be saved. Try again." };
  revalidatePath("/team/ceo/scorecards");
  return { ok: "Saved." };
}

/** A position's scorecard: new, or changed for everyone in it. */
export async function saveTemplate(id: string | null, input: { card: unknown; auto_role?: string | null; auto_title?: string | null }): Promise<Result & { id?: string }> {
  const v = await requireViewer();
  const clean = cleanCard(input.card);
  if (!clean || !clean.role_title.trim()) return { error: "Give the position a name." };
  const row = {
    agency_id: v.agency.id, title: clean.role_title.trim(), mission: clean.mission, kpis: clean.kpis,
    auto_role: ["account_manager", "admin", "creator"].includes(input.auto_role ?? "") ? input.auto_role : null,
    auto_title: input.auto_title?.trim().slice(0, 80) || null,
    updated_at: new Date().toISOString(),
  };
  const supabase = await createClient();
  const res = id
    ? await supabase.from("team_scorecard_templates").update(row).eq("id", id).eq("agency_id", v.agency.id).select("id").single()
    : await supabase.from("team_scorecard_templates").insert(row).select("id").single();
  if (res.error) return { error: "That couldn't be saved. Try again." };
  revalidatePath("/team/ceo/scorecards");
  return { ok: "Saved.", id: res.data.id };
}

export async function deleteTemplate(id: string): Promise<Result> {
  const v = await requireViewer();
  const { error } = await (await createClient()).from("team_scorecard_templates").delete().eq("id", id).eq("agency_id", v.agency.id);
  if (error) return { error: "That position couldn't be removed." };
  revalidatePath("/team/ceo/scorecards");
  return { ok: "Removed." };
}

/** Numbers entered for a month (merged with what's there) and the month's notes. */
export async function saveMonth(userId: string, month: string, patch: { values?: Record<string, unknown>; note?: string }): Promise<Result> {
  const v = await requireViewer();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { error: "That couldn't be saved." };
  const supabase = await createClient();
  const { data: row } = await supabase.from("team_scorecard_months").select("values, note").eq("agency_id", v.agency.id).eq("user_id", userId).eq("month", month).maybeSingle();
  const values = { ...((row?.values ?? {}) as Record<string, number | null>), ...(cleanValues(patch.values ?? {}) ?? {}) };
  const { error } = await supabase.from("team_scorecard_months").upsert({
    agency_id: v.agency.id, user_id: userId, month, values,
    note: patch.note !== undefined ? String(patch.note).slice(0, 8000) : row?.note ?? "",
    updated_at: new Date().toISOString(),
  });
  return error ? { error: "That couldn't be saved. Try again." } : { ok: "Saved." };
}

/** The owner chooses which admins can open team scorecards. */
export async function saveScorecardSharing(_: Result, form: FormData): Promise<Result> {
  const v = await requireTeam();
  if (!isOwner(v.agency, v.userId)) return { error: "Only the owner can share team scorecards." };
  const supabase = await createClient();
  const { data: admins } = await supabase.from("agency_members").select("user_id").eq("agency_id", v.agency.id).eq("role", "admin");
  const allowed = new Set((admins ?? []).map((a) => a.user_id));
  const ids = form.getAll("share").map(String).filter((id) => allowed.has(id) && id !== v.userId);
  const { error } = await supabase.from("agencies").update({ scorecards_shared_with: ids }).eq("id", v.agency.id);
  if (error) return { error: "That couldn't be saved." };
  revalidatePath("/team", "layout");
  return { ok: ids.length ? `Shared with ${ids.length} admin${ids.length === 1 ? "" : "s"}.` : "Only you can see team scorecards." };
}

/** A document for one or more teammates (already uploaded to team-docs). They see it on their dashboard. */
export async function addTeamDocument(input: { title: string; filePath: string; fileName: string; people: string[] }): Promise<Result> {
  const v = await requireViewer();
  const title = input.title.trim().slice(0, 160);
  if (!title) return { error: "Give the document a name." };
  if (!input.filePath.startsWith(`${v.agency.id}/`)) return { error: "That file couldn't be saved." };
  const supabase = await createClient();
  const { data: members } = await supabase.from("agency_members").select("user_id").eq("agency_id", v.agency.id).in("user_id", input.people);
  if (!members?.length) return { error: "Pick who it's for." };
  const { error } = await supabase.from("team_documents").insert(members.map((m) => ({
    agency_id: v.agency.id, user_id: m.user_id, title, file_path: input.filePath, file_name: input.fileName.slice(0, 200), created_by: v.userId,
  })));
  if (error) return { error: "That document couldn't be saved." };
  revalidatePath("/team/ceo/scorecards");
  revalidatePath("/team/home");
  return { ok: "Added." };
}

/** Takes a document off one person's page. The file goes too, once no one else has it. */
export async function removeTeamDocument(form: FormData) {
  const v = await requireViewer();
  const supabase = await createClient();
  const { data: doc } = await supabase.from("team_documents").delete().eq("id", String(form.get("id"))).eq("agency_id", v.agency.id).select("file_path").maybeSingle();
  if (doc) {
    const { count, error } = await supabase.from("team_documents").select("id", { count: "exact", head: true }).eq("file_path", doc.file_path);
    if (!error && count === 0) await supabase.storage.from("team-docs").remove([doc.file_path]);
  }
  revalidatePath("/team/ceo/scorecards");
  revalidatePath("/team/home");
}

/** The owner picks who can view one person's scorecard: that person, or admins. */
export async function saveOneShare(userId: string, viewers: string[]): Promise<Result> {
  const v = await requireTeam();
  if (!isOwner(v.agency, v.userId)) return { error: "Only the owner can share scorecards." };
  const supabase = await createClient();
  const { data: members } = await supabase.from("agency_members").select("user_id, role").eq("agency_id", v.agency.id);
  if (!members?.some((m) => m.user_id === userId)) return { error: "That couldn't be saved." };
  const picked = members.filter((m) => viewers.includes(m.user_id) && m.user_id !== v.userId && (m.user_id === userId || m.role === "admin")).map((m) => m.user_id);
  let remove = supabase.from("team_scorecard_shares").delete().eq("agency_id", v.agency.id).eq("user_id", userId);
  if (picked.length) remove = remove.not("viewer_id", "in", `(${picked.join(",")})`);
  const { error } = await remove;
  if (error) return { error: "That couldn't be saved. Try again." };
  if (picked.length) {
    const { error: failed } = await supabase.from("team_scorecard_shares").upsert(picked.map((viewer_id) => ({ agency_id: v.agency.id, user_id: userId, viewer_id })), { ignoreDuplicates: true });
    if (failed) return { error: "That couldn't be saved. Try again." };
  }
  revalidatePath("/team", "layout");
  return { ok: "Saved." };
}

const REVIEW_TEXT = ["wins", "improve", "next_steps", "private_note"] as const;

/** Saves part of someone's quarterly review. Setting the date also keeps the quarter's scores as they stand then. */
export async function saveReview(userId: string, quarter: string, patch: { topics?: unknown; held_on?: string | null } & Partial<Record<(typeof REVIEW_TEXT)[number], string>>): Promise<Result & { scores?: ReviewScores | null }> {
  const v = await requireViewer();
  if (!QUARTER.test(quarter)) return { error: "That couldn't be saved." };
  const supabase = await createClient();
  const { data: member } = await supabase.from("agency_members").select("user_id").eq("agency_id", v.agency.id).eq("user_id", userId).maybeSingle();
  if (!member) return { error: "That couldn't be saved." };
  const row: Record<string, unknown> = {};
  for (const k of REVIEW_TEXT) if (patch[k] !== undefined) row[k] = String(patch[k]).slice(0, 8000);
  if (patch.topics !== undefined) row.topics = cleanTopics(patch.topics);
  if (patch.held_on !== undefined) {
    if (patch.held_on !== null && !/^\d{4}-\d{2}-\d{2}$/.test(patch.held_on)) return { error: "Pick the date you met." };
    row.held_on = patch.held_on;
    row.scores = null;
    if (patch.held_on) {
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: v.agency.timezone }).format(new Date());
      const months = quarterMonths(lastMonthOf(quarter)).filter((m) => m <= today.slice(0, 7));
      const loaded = await Promise.all(months.map((m) => loadScorecards(v.agency.id, m)));
      const person = loaded[0]?.members.find((m) => m.user_id === userId);
      if (person) {
        const { scorecard, accountsHealth, overall } = quarterScores(loaded, months, person, today);
        row.scores = { scorecard, accountsHealth, overall };
      }
    }
  }
  const { error } = await supabase.from("team_reviews").upsert({ agency_id: v.agency.id, user_id: userId, quarter, ...row, updated_at: new Date().toISOString() });
  if (error) return { error: "That couldn't be saved. Try again." };
  revalidatePath("/team/ceo/scorecards");
  return { ok: "Saved.", ...("scores" in row ? { scores: row.scores as ReviewScores | null } : {}) };
}

/** Posts a review as it stands now, so the person can see it. Later edits stay hidden until it's posted again. */
export async function postReview(userId: string, quarter: string): Promise<Result & { posted?: PostedReview }> {
  const v = await requireViewer();
  if (!QUARTER.test(quarter)) return { error: "That couldn't be posted." };
  const supabase = await createClient();
  const [{ data: review }, { data: before }] = await Promise.all([
    supabase.from("team_reviews").select("*").eq("agency_id", v.agency.id).eq("user_id", userId).eq("quarter", quarter).maybeSingle(),
    supabase.from("team_review_posts").select("quarter").eq("agency_id", v.agency.id).eq("user_id", userId).eq("quarter", quarter).maybeSingle(),
  ]);
  if (!review) return { error: "Add something to the review first." };
  const posted: PostedReview = { quarter, posted_at: new Date().toISOString(), content: postContent(review as Review) };
  const { error } = await supabase.from("team_review_posts").upsert({ agency_id: v.agency.id, user_id: userId, ...posted });
  if (error) return { error: "That couldn't be posted. Try again." };
  if (!before) await notifyUser(v.agency.id, null, userId, { kind: "message", title: `Your ${quarterText(quarter)} review is posted`, link: `/team/scorecards?person=${userId}&tab=reviews` }, v.userId);
  revalidatePath("/team", "layout");
  return { ok: "Posted.", posted };
}

/** Takes a posted review down. The working copy stays. */
export async function unpostReview(userId: string, quarter: string): Promise<Result> {
  const v = await requireViewer();
  const { error } = await (await createClient()).from("team_review_posts").delete().eq("agency_id", v.agency.id).eq("user_id", userId).eq("quarter", quarter);
  if (error) return { error: "That couldn't be taken down. Try again." };
  revalidatePath("/team", "layout");
  return { ok: "Taken down." };
}

/** Adds a note to a month: from an admin (posted, or private), or from the person on their own shared scorecard. */
export async function addScorecardNote(userId: string, month: string, body: string, isPrivate: boolean): Promise<Result> {
  const v = await requireTeam();
  const text = body.trim().slice(0, 8000);
  if (!text) return { error: "Write a note first." };
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { error: "That couldn't be saved." };
  const byAdmin = canSeeScorecards(v.agency, v.userId, v.member.role);
  if (!byAdmin && userId !== v.userId) return { error: "You can only add notes to your own scorecard." };
  const supabase = await createClient();
  const { data: person } = await supabase.from("agency_members").select("display_name").eq("agency_id", v.agency.id).eq("user_id", userId).maybeSingle();
  if (!person) return { error: "That couldn't be saved." };
  // The database also checks this: their own name, and only once their scorecard is shared with them.
  const { error } = await supabase.from("team_scorecard_notes").insert({ agency_id: v.agency.id, user_id: userId, month, author_id: v.userId, by_admin: byAdmin, private: byAdmin && isPrivate, body: text });
  if (error) return { error: "That couldn't be saved. Try again." };
  const link = `person=${userId}&month=${month}`;
  if (!byAdmin) await notifyUser(v.agency.id, null, v.agency.owner_id ?? null, { kind: "message", title: `${person.display_name.split(" ")[0]} added a note to their scorecard`, body: text.slice(0, 140), link: `/team/ceo/scorecards?${link}` }, v.userId);
  else if (!isPrivate) {
    const { count } = await supabase.from("team_scorecard_shares").select("viewer_id", { count: "exact", head: true }).eq("agency_id", v.agency.id).eq("user_id", userId).eq("viewer_id", userId);
    if (count) await notifyUser(v.agency.id, null, userId, { kind: "message", title: "New note on your scorecard", body: text.slice(0, 140), link: `/team/scorecards?${link}` }, v.userId);
  }
  revalidatePath("/team/ceo/scorecards");
  revalidatePath("/team/scorecards");
  return { ok: "Saved." };
}

/** Deletes a note you wrote. */
export async function removeScorecardNote(id: string): Promise<Result> {
  const v = await requireTeam();
  const { error } = await (await createClient()).from("team_scorecard_notes").delete().eq("id", id).eq("agency_id", v.agency.id).eq("author_id", v.userId);
  if (error) return { error: "That couldn't be deleted. Try again." };
  revalidatePath("/team/ceo/scorecards");
  revalidatePath("/team/scorecards");
  return { ok: "Deleted." };
}
