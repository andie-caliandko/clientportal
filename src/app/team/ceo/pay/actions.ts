"use server";

import { revalidatePath } from "next/cache";
import { canManagePay, canSeePay, isOwner } from "@/lib/ceo";
import { cleanSettings, PAYOUT_KINDS } from "@/lib/pay";
import { requireTeam } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/server";

type Result = { error?: string; ok?: string };

const refresh = () => revalidatePath("/team/ceo/pay");
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`));

async function viewer() {
  const v = await requireTeam();
  if (!canSeePay(v.agency, v.userId)) throw new Error("You don't have access to Pay & commission.");
  return { ...v, manager: canManagePay(v.agency, v.userId), owner: isOwner(v.agency, v.userId) };
}

/** The owner changes one part: rates, rules, the calculator's numbers or shoot packages. */
export async function savePaySettings(part: "rates" | "rules" | "calculator" | "shoot", value: unknown): Promise<Result> {
  const v = await viewer();
  if (!v.owner) return { error: "Only the owner can change rates and rules." };
  const clean = cleanSettings({ [part]: value })[part];
  const { error } = await createAdminClient().from("pay_settings").upsert(
    { agency_id: v.agency.id, [part]: clean, updated_by: v.userId, updated_at: new Date().toISOString() },
    { onConflict: "agency_id" },
  );
  if (error) return { error: "That couldn't be saved." };
  refresh();
  return { ok: "Saved." };
}

/**
 * Add or change a payout. Managers log for anyone and mark them paid; everyone
 * else logs their own, and can change or remove them until they're paid.
 */
export async function savePayout(_: Result, form: FormData): Promise<Result> {
  const v = await viewer();
  const admin = createAdminClient();
  const id = String(form.get("id") ?? "");
  const day = String(form.get("day") ?? "");
  const kind = String(form.get("kind") ?? "");
  const amount = Number(String(form.get("amount") ?? "").replace(/[$,\s]/g, ""));
  const note = String(form.get("note") ?? "").trim().slice(0, 1000) || null;
  const clientId = String(form.get("client") ?? "");
  const clientText = String(form.get("client_name") ?? "").trim().slice(0, 200);
  if (!isDate(day)) return { error: "Pick the date." };
  if (!(PAYOUT_KINDS as readonly string[]).includes(kind)) return { error: "Pick the type." };
  if (!Number.isFinite(amount) || amount < 0) return { error: "The amount needs to be a number." };

  // Who it's for: managers pick anyone on the team; everyone else, themselves.
  let memberId = v.userId;
  if (v.manager) memberId = String(form.get("member") ?? "") || v.userId;
  const { data: person } = await admin.from("agency_members").select("user_id, display_name").eq("agency_id", v.agency.id).eq("user_id", memberId).maybeSingle();
  if (!person) return { error: "Pick who it's for." };

  let clientName: string | null = clientText || null;
  let client: string | null = null;
  if (clientId) {
    const { data: c } = await admin.from("clients").select("id, name").eq("agency_id", v.agency.id).eq("id", clientId).maybeSingle();
    if (c) { client = c.id; clientName = c.name; }
  }

  const paid = v.manager && form.get("paid") === "on";
  const paidOn = String(form.get("paid_on") ?? "");
  const fields = {
    day, kind, amount, note, member_id: person.user_id, member_name: person.display_name, client_id: client, client_name: clientName,
    updated_at: new Date().toISOString(),
    ...(v.manager ? { paid, paid_on: paid ? (isDate(paidOn) ? paidOn : day) : null } : {}),
  };

  const reminder = v.manager ? String(form.get("reminder") ?? "").slice(0, 200) : "";
  if (id) {
    const { data: row } = await admin.from("payouts").select("member_id, paid").eq("id", id).eq("agency_id", v.agency.id).maybeSingle();
    if (!row) return { error: "That payout wasn't found." };
    if (!v.manager && (row.member_id !== v.userId || row.paid)) return { error: "Only the owner can change a payout once it's paid." };
    const { error } = await admin.from("payouts").update(fields).eq("id", id);
    if (error) return { error: "That couldn't be saved." };
  } else {
    const { data: created, error } = await admin.from("payouts").insert({ ...fields, agency_id: v.agency.id, created_by: v.userId }).select("id").single();
    if (error) return { error: "That couldn't be saved." };
    // Logged from a reminder: that reminder is done.
    if (reminder) await admin.from("pay_reminder_marks").upsert({ agency_id: v.agency.id, key: reminder, status: "logged", payout_id: created.id, updated_at: new Date().toISOString() });
  }
  refresh();
  return { ok: id ? "Saved." : "Payout added." };
}

/** Managers mark a payout paid (on a date) or unpaid. */
export async function setPayoutPaid(id: string, paid: boolean, paidOn?: string): Promise<Result> {
  const v = await viewer();
  if (!v.manager) return { error: "Only the owner can mark payouts paid." };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: v.agency.timezone }).format(new Date());
  const { error } = await createAdminClient().from("payouts")
    .update({ paid, paid_on: paid ? (paidOn && isDate(paidOn) ? paidOn : today) : null, updated_at: new Date().toISOString() })
    .eq("id", id).eq("agency_id", v.agency.id);
  if (error) return { error: "That couldn't be saved." };
  refresh();
  return { ok: paid ? "Marked paid." : "Marked unpaid." };
}

export async function deletePayout(id: string): Promise<Result> {
  const v = await viewer();
  const admin = createAdminClient();
  const { data: row } = await admin.from("payouts").select("member_id, paid").eq("id", id).eq("agency_id", v.agency.id).maybeSingle();
  if (!row) return { ok: "Removed." };
  if (!v.manager && (row.member_id !== v.userId || row.paid)) return { error: "Only the owner can remove a paid payout." };
  await admin.from("payouts").delete().eq("id", id);
  refresh();
  return { ok: "Removed." };
}

/** The owner picks who can open Pay & commission, and who of them sees everyone's payouts. */
export async function savePaySharing(_: Result, form: FormData): Promise<Result> {
  const v = await requireTeam();
  if (!isOwner(v.agency, v.userId)) return { error: "Only the owner can change who sees this." };
  const admin = createAdminClient();
  const { data: members } = await admin.from("agency_members").select("user_id").eq("agency_id", v.agency.id);
  const allowed = new Set((members ?? []).map((m) => m.user_id));
  const share = form.getAll("share").map(String).filter((id) => allowed.has(id) && id !== v.userId);
  const manage = form.getAll("manage").map(String).filter((id) => share.includes(id));
  const { error } = await admin.from("agencies").update({ pay_shared_with: share, pay_managers: manage }).eq("id", v.agency.id);
  if (error) return { error: "That couldn't be saved." };
  revalidatePath("/team", "layout");
  return { ok: share.length ? `${share.length} ${share.length === 1 ? "person" : "people"} can open this.` : "Only you can open this." };
}

/** A reminder the owner doesn't need (paid some other way, or not owed). */
export async function dismissReminder(key: string): Promise<Result> {
  const v = await viewer();
  if (!v.manager) return { error: "Only the owner can dismiss reminders." };
  await createAdminClient().from("pay_reminder_marks").upsert({ agency_id: v.agency.id, key: key.slice(0, 200), status: "dismissed", updated_at: new Date().toISOString() });
  refresh();
  return { ok: "Dismissed." };
}

/** Who earns on a client, and as what. Reminders come from these. */
export async function saveCommission(_: Result, form: FormData): Promise<Result> {
  const v = await viewer();
  if (!v.manager) return { error: "Only the owner can set this up." };
  const admin = createAdminClient();
  const clientId = String(form.get("client") ?? "");
  const memberId = String(form.get("member") ?? "");
  const role = String(form.get("role") ?? "");
  const signed = String(form.get("signed_on") ?? "");
  if (!["setter", "closer", "setter_closer", "referral", "renewal", "upsell"].includes(role)) return { error: "Pick what they earn as." };
  if (!isDate(signed)) return { error: role === "renewal" ? "Pick the date the client renewed." : role === "upsell" ? "Pick the date the upsell starts." : "Pick the date the client signed." };
  const added = Math.round(Number(String(form.get("amount") ?? "").replace(/[$,\s]/g, "")) * 100) / 100;
  if (role === "upsell" && !(added > 0 && added < 1_000_000)) return { error: "Enter how much the upsell adds each month." };
  const [{ data: c }, { data: person }] = await Promise.all([
    admin.from("clients").select("id").eq("agency_id", v.agency.id).eq("id", clientId).maybeSingle(),
    admin.from("agency_members").select("user_id, display_name").eq("agency_id", v.agency.id).eq("user_id", memberId).maybeSingle(),
  ]);
  if (!c) return { error: "Pick the client." };
  if (!person) return { error: "Pick the team member." };
  const { error } = await admin.from("pay_commissions").insert({
    agency_id: v.agency.id, client_id: c.id, member_id: person.user_id, member_name: person.display_name, role, signed_on: signed, amount: role === "upsell" ? added : null, created_by: v.userId,
  });
  if (error) return { error: "That couldn't be saved." };
  refresh();
  return { ok: "Added." };
}

export async function deleteCommission(id: string): Promise<Result> {
  const v = await viewer();
  if (!v.manager) return { error: "Only the owner can change this." };
  await createAdminClient().from("pay_commissions").delete().eq("id", id).eq("agency_id", v.agency.id);
  refresh();
  return { ok: "Removed." };
}
