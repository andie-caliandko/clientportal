"use server";

import { revalidatePath } from "next/cache";
import { getViewer } from "@/lib/session";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { cleanBigIdeas } from "@/lib/planning";

type Result = { error?: string; ok?: string };

const KINDS = ["campaign", "content", "launch", "shoot", "other"];
const STATUSES = ["idea", "planning", "confirmed"];
const VIEW_ONLY = "Creators have view-only access. Ask an admin or the account manager to make this change.";

/** Someone on the team for this client, who isn't view-only. */
async function teamEditor(clientId: string) {
  const v = await getViewer();
  if (!v || v.kind !== "team") return { error: "Only your team can change plans." } as const;
  if (v.member.role === "creator") return { error: VIEW_ONLY } as const;
  const { data: ok } = await (await createClient()).rpc("is_client_staff", { c: clientId });
  if (!ok) return { error: "You're not on this client's team." } as const;
  return { v } as const;
}

const refresh = (clientId: string) => {
  revalidatePath("/portal", "layout");
  revalidatePath(`/team/clients/${clientId}`);
};

const isMonth = (s: string) => /^\d{4}-\d{2}-01$/.test(s);
const text = (form: FormData, key: string, max: number) => String(form.get(key) ?? "").trim().slice(0, max) || null;

/** Add a plan, or change one. */
export async function savePlan(_: Result, form: FormData): Promise<Result> {
  const clientId = String(form.get("client") ?? "");
  const who = await teamEditor(clientId);
  if ("error" in who) return { error: who.error };
  const { v } = who;
  const id = String(form.get("id") ?? "");
  const title = text(form, "title", 160);
  const month = String(form.get("month") ?? "");
  if (!title) return { error: "Give the plan a name." };
  if (!isMonth(month)) return { error: "Pick the month it's for." };
  const kind = KINDS.includes(String(form.get("kind"))) ? String(form.get("kind")) : "campaign";
  const status = STATUSES.includes(String(form.get("status"))) ? String(form.get("status")) : "idea";
  const owner = String(form.get("owner") ?? "") || null;
  const fields = {
    title, month, kind, status, owner_id: owner,
    shared: form.get("shared") === "on",
    big_idea: form.get("big_idea") === "on",
    dates: text(form, "dates", 80),
    note: text(form, "note", 2000),
    result: text(form, "result", 300),
    updated_at: new Date().toISOString(),
  };
  const admin = createAdminClient();
  if (owner) {
    const { data: m } = await admin.from("agency_members").select("user_id").eq("agency_id", v.agency.id).eq("user_id", owner).maybeSingle();
    if (!m) return { error: "Pick someone on your team as the owner." };
  }
  if (id) {
    const { error } = await admin.from("client_plans").update(fields).eq("id", id).eq("client_id", clientId);
    if (error) return { error: "That plan couldn't be saved." };
  } else {
    const { error } = await admin.from("client_plans").insert({ ...fields, agency_id: v.agency.id, client_id: clientId, created_by: v.userId });
    if (error) return { error: "That plan couldn't be saved. Has the planning update (migration 0067) been run?" };
  }
  refresh(clientId);
  return { ok: id ? "Saved." : "Plan added." };
}

/** One-click changes on a plan's card: confirm it, or move it a month. */
export async function quickPlan(form: FormData) {
  const clientId = String(form.get("client") ?? "");
  const who = await teamEditor(clientId);
  if ("error" in who) return;
  const id = String(form.get("id") ?? "");
  const admin = createAdminClient();
  const status = String(form.get("status") ?? "");
  const month = String(form.get("month") ?? "");
  const change: Record<string, string> = { updated_at: new Date().toISOString() };
  if (STATUSES.includes(status)) change.status = status;
  if (isMonth(month)) change.month = month;
  await admin.from("client_plans").update(change).eq("id", id).eq("client_id", clientId);
  refresh(clientId);
}

/** Remove a plan. Its tasks stay, without the plan tag. */
export async function deletePlan(form: FormData) {
  const clientId = String(form.get("client") ?? "");
  const who = await teamEditor(clientId);
  if ("error" in who) return;
  await createAdminClient().from("client_plans").delete().eq("id", String(form.get("id") ?? "")).eq("client_id", clientId);
  refresh(clientId);
}

/** A quarter's theme and big ideas. Big ideas come one per line: "Valentine's pre-orders | February". */
export async function saveQuarter(_: Result, form: FormData): Promise<Result> {
  const clientId = String(form.get("client") ?? "");
  const who = await teamEditor(clientId);
  if ("error" in who) return { error: who.error };
  const quarter = String(form.get("quarter") ?? "");
  if (!/^\d{4}-Q[1-4]$/.test(quarter)) return { error: "That quarter isn't right." };
  const ideas = cleanBigIdeas(
    String(form.get("big_ideas") ?? "").split("\n").map((line) => {
      const [title, when] = line.split("|");
      return { title, when: when ?? "" };
    }),
  );
  const { error } = await createAdminClient().from("client_quarters").upsert({
    client_id: clientId, agency_id: who.v.agency.id, quarter,
    theme: text(form, "theme", 80), summary: text(form, "summary", 300), big_ideas: ideas, updated_at: new Date().toISOString(),
  });
  if (error) return { error: "The quarter couldn't be saved." };
  refresh(clientId);
  return { ok: "Saved." };
}
