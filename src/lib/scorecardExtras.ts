import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export type ScorecardNote = { id: string; author: string; by_admin: boolean; private: boolean; mine: boolean; body: string; created_at: string };
export type PersonTask = { id: string; title: string; client: string | null; due: string | null; done: boolean; late: boolean };

/** A scorecard's notes for a month, newest first. RLS leaves out private ones for anyone who shouldn't see them. */
export async function loadNotes(supabase: SupabaseClient, agencyId: string, userId: string, month: string, viewerId: string): Promise<{ notes: ScorecardNote[]; missing: boolean }> {
  const [{ data, error }, { data: members }] = await Promise.all([
    supabase.from("team_scorecard_notes").select("id, author_id, by_admin, private, body, created_at").eq("agency_id", agencyId).eq("user_id", userId).eq("month", month).order("created_at", { ascending: false }),
    supabase.from("agency_members").select("user_id, display_name").eq("agency_id", agencyId),
  ]);
  const names = new Map((members ?? []).map((m) => [m.user_id, m.display_name.split(" ")[0] as string]));
  return {
    missing: !!error,
    notes: (data ?? []).map((n) => ({ id: n.id, author: names.get(n.author_id) ?? "Someone", by_admin: n.by_admin, private: n.private, mine: n.author_id === viewerId, body: n.body, created_at: n.created_at })),
  };
}

/** Everything open for one person (whenever it's due), and what they finished in the month. */
export async function loadPersonTasks(supabase: SupabaseClient, agencyId: string, userId: string, month: string, today: string): Promise<PersonTask[]> {
  const [y, m] = month.split("-").map(Number);
  const end = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const base = () => supabase.from("tasks").select("id, title, due_at, completed_at, status, show_from, client:clients(name)").eq("agency_id", agencyId).eq("assignee_id", userId);
  const [{ data: open }, { data: done }] = await Promise.all([
    base().neq("status", "done").or(`show_from.is.null,show_from.lte.${new Date().toISOString()}`).order("due_at", { nullsFirst: false }).limit(200),
    base().eq("status", "done").gte("completed_at", `${month}-01`).lt("completed_at", end).order("completed_at", { ascending: false }).limit(200),
  ]);
  return [...(open ?? []), ...(done ?? [])].map((t) => {
    const due = t.due_at?.slice(0, 10) ?? null, isDone = t.status === "done";
    return { id: t.id, title: t.title, client: (t.client as unknown as { name: string } | null)?.name ?? null, due, done: isDone, late: !!due && (isDone ? !!t.completed_at && t.completed_at.slice(0, 10) > due : due < today) };
  });
}
