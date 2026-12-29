import "server-only";
import { dateAtHour } from "./approval";
import { sendEmail } from "./notify";
import { notifyUser } from "./notifications";
import { createAdminClient } from "./supabase/server";

/**
 * On January 1 and July 1: which review it is, and when it's due (the 15th). The whole first week counts,
 * so a missed day still catches up.
 */
export function strategyReviewDue(today: string): { label: string; start: string; dueDate: string } | null {
  const [y, m, day] = today.split("-");
  if ((m !== "01" && m !== "07") || Number(day) > 7) return null;
  return { label: `${m === "01" ? "January" : "July"} ${y}`, start: `${y}-${m}-01`, dueDate: `${y}-${m}-15` };
}

/**
 * Twice a year: a task for each active client's account manager to review and update that client's strategy,
 * with one notification and one email per account manager listing them all. Made once per client per review.
 */
export async function strategyReviewTasks(now = new Date()) {
  const admin = createAdminClient();
  const { data: agencies } = await admin.from("agencies").select("id, timezone, owner_id");
  let created = 0;
  for (const a of agencies ?? []) {
    const due = strategyReviewDue(new Intl.DateTimeFormat("en-CA", { timeZone: a.timezone }).format(now));
    if (!due) continue;
    const [{ data: clients }, { data: members }] = await Promise.all([
      // Clients who joined after the 1st are just getting their first strategy.
      admin.from("clients").select("id, name, account_manager_id").eq("agency_id", a.id).is("archived_at", null)
        .lt("created_at", dateAtHour(due.start, 0, a.timezone).toISOString()).order("name"),
      admin.from("agency_members").select("user_id, email, display_name").eq("agency_id", a.id),
    ]);
    const made = new Map<string, string[]>();
    for (const c of clients ?? []) {
      // A client without an account manager goes to the owner.
      const who = c.account_manager_id ?? a.owner_id;
      if (!who) continue;
      const title = `Review and update strategy: ${c.name.trim()} (${due.label})`;
      const { count, error: failed } = await admin.from("tasks").select("id", { count: "exact", head: true }).eq("client_id", c.id).eq("title", title);
      if (count || failed) continue;
      // `auto` keeps it off the client's portal.
      const { error } = await admin.from("tasks").insert({
        agency_id: a.id, client_id: c.id, assignee_id: who, title, auto: true, source: "manual", created_by: a.owner_id,
        note: `Look at what's working and what isn't, then make any changes to their strategy for the next six months. If it changes, add the new version under Strategy & reports on their page:\n${process.env.NEXT_PUBLIC_SITE_URL}/team/clients/${c.id}`,
        due_at: dateAtHour(due.dueDate, 17, a.timezone).toISOString(),
      });
      if (error) { console.error("Strategy review task failed", c.id, error); continue; }
      created++;
      made.set(who, [...(made.get(who) ?? []), c.name.trim()]);
    }
    const by = `${due.label.split(" ")[0]} 15`;
    for (const [who, names] of made) {
      const title = `Time to review your clients' strategies`;
      await notifyUser(a.id, null, who, { kind: "task", title, body: `Due ${by}: ${names.join(", ")}`, link: "/team/home" });
      const m = members?.find((x) => x.user_id === who);
      if (m?.email) await sendEmail([m.email], title,
        `Hi ${m.display_name.trim().split(" ")[0]}, it's time for the ${due.label} strategy review. Please go over each client's strategy and make any changes by ${by}:\n\n${names.map((n) => `- ${n}`).join("\n")}\n\nEach one is on your task list.\n${process.env.NEXT_PUBLIC_SITE_URL}/team/home`);
    }
  }
  return created;
}
