"use server";

import { revalidatePath } from "next/cache";
import { notifyUser } from "@/lib/notifications";
import { getViewer } from "@/lib/session";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { eventDay } from "@/lib/events";

type Result = { error?: string; ok?: string };

/** The client themselves, or someone on the team for that client. */
async function editorFor(clientId: string) {
  const v = await getViewer();
  if (!v) return null;
  if (v.kind === "client") return v.client.id === clientId ? v : null;
  const { data: ok } = await (await createClient()).rpc("is_client_staff", { c: clientId });
  return ok ? v : null;
}

const refresh = (clientId: string) => {
  revalidatePath("/portal", "layout");
  revalidatePath(`/team/clients/${clientId}`);
};

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`));
const isTime = (s: string) => /^\d{2}:\d{2}$/.test(s);

/** Tell the account manager when the client adds, moves or removes something. */
async function tellTeam(v: NonNullable<Awaited<ReturnType<typeof editorFor>>>, clientId: string, what: string) {
  if (v.kind !== "client" || !v.client.account_manager_id) return;
  await notifyUser(v.agency.id, clientId, v.client.account_manager_id, { kind: "task", title: `${v.client.name} ${what}`, body: null, link: `/team/clients/${clientId}#events` });
}

/** Add or update an event. */
export async function saveEvent(_: Result, form: FormData): Promise<Result> {
  const clientId = String(form.get("client") ?? "");
  const v = await editorFor(clientId);
  if (!v) return { error: "You can't change this calendar." };
  const id = String(form.get("id") ?? "");
  const title = String(form.get("title") ?? "").trim().slice(0, 120);
  const date = String(form.get("date") ?? "");
  const time = String(form.get("time") ?? "");
  const note = String(form.get("note") ?? "").trim().slice(0, 1000) || null;
  if (!title) return { error: "Give the event a name." };
  if (!isDate(date)) return { error: "Pick a date." };
  const fields = { title, event_date: date, event_time: isTime(time) ? time : null, note, updated_by: v.userId, updated_at: new Date().toISOString() };
  const admin = createAdminClient();
  if (id) {
    const { error } = await admin.from("client_events").update(fields).eq("id", id).eq("client_id", clientId);
    if (error) return { error: "That event couldn't be saved." };
  } else {
    const { error } = await admin.from("client_events").insert({ ...fields, agency_id: v.agency.id, client_id: clientId, created_by: v.userId });
    if (error) return { error: "That event couldn't be saved." };
  }
  await tellTeam(v, clientId, `${id ? "updated" : "added"} an event: ${title}, ${eventDay(date)}`);
  refresh(clientId);
  return { ok: id ? "Saved." : "Event added." };
}

/** Drag and drop: move an event to another day (the time stays). */
export async function moveEvent(clientId: string, id: string, date: string): Promise<Result> {
  const v = await editorFor(clientId);
  if (!v) return { error: "You can't change this calendar." };
  if (!isDate(date)) return { error: "That day isn't valid." };
  const { data, error } = await createAdminClient().from("client_events")
    .update({ event_date: date, updated_by: v.userId, updated_at: new Date().toISOString() })
    .eq("id", id).eq("client_id", clientId).select("title").maybeSingle();
  if (error || !data) return { error: "That event couldn't be moved." };
  await tellTeam(v, clientId, `moved ${data.title} to ${eventDay(date)}`);
  refresh(clientId);
  return { ok: "Moved." };
}

export async function deleteEvent(clientId: string, id: string): Promise<Result> {
  const v = await editorFor(clientId);
  if (!v) return { error: "You can't change this calendar." };
  const { data } = await createAdminClient().from("client_events").delete().eq("id", id).eq("client_id", clientId).select("title, event_date").maybeSingle();
  if (data) await tellTeam(v, clientId, `removed ${data.title} (${eventDay(data.event_date)}) from their calendar`);
  refresh(clientId);
  return { ok: "Removed." };
}
