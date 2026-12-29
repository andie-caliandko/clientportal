import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "./supabase/server";

export type TeamDoc = { id: string; title: string; file_name: string; created_at: string; url: string | null };

/** One teammate's documents, with links that work for an hour. RLS: their own, or anyone's for scorecard viewers. */
export async function loadTeamDocs(agencyId: string, userId: string, client?: SupabaseClient): Promise<{ docs: TeamDoc[]; missing: boolean }> {
  const supabase = client ?? (await createClient());
  const { data, error } = await supabase.from("team_documents").select("id, title, file_name, file_path, created_at")
    .eq("agency_id", agencyId).eq("user_id", userId).order("created_at", { ascending: false });
  if (error) return { docs: [], missing: true };
  if (!data.length) return { docs: [], missing: false };
  const { data: signed } = await supabase.storage.from("team-docs").createSignedUrls(data.map((d) => d.file_path), 60 * 60);
  const urls = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  return { docs: data.map(({ file_path, ...d }) => ({ ...d, url: urls.get(file_path) || null })), missing: false };
}
