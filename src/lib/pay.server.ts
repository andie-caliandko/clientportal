import "server-only";
import { createAdminClient } from "./supabase/server";
import { cleanSettings, referralBonus, ROLE_LABEL, type Assignment, type Calculator, type CommissionRole, type PayReminder } from "./pay";

const monthName = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
const addMonths = (d: string, n: number) => {
  const [y, m, day] = d.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(day, last))).toISOString().slice(0, 10);
};
const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
const KIND: Record<CommissionRole, string> = {
  setter: "Setter commission", closer: "Closer commission", setter_closer: "Setter + closer commission",
  renewal: "Renewal commission", upsell: "Upsell commission", referral: "Team referral",
};

function rateFor(role: CommissionRole, c: Calculator) {
  return role === "setter" ? c.setterRate : role === "closer" ? c.closerRate : role === "setter_closer" ? c.setterRate + c.closerRate
    : role === "renewal" ? c.renewalRate : role === "upsell" ? c.upsellRate : 0;
}

/**
 * Every payment due from the commissions set up, oldest first, minus the ones already
 * logged or dismissed:
 * - setter / closer: each month the client has paid, from the month they signed
 * - renewal: each month the client has paid since they renewed, on what they paid
 * - upsell: each month the client has paid since the upsell started, on the amount it added
 * - team referral: the bonus once their first invoice is paid, and the retention bonus at month 7
 */
export async function payReminders(agencyId: string, today: string, opts: { includeHandled?: boolean } = {}) {
  const admin = createAdminClient();
  const { data: rows } = await admin.from("pay_commissions").select("id, client_id, member_id, member_name, role, signed_on, amount").eq("agency_id", agencyId);
  const assignments = (rows ?? []) as Assignment[];
  if (!assignments.length) return { reminders: [] as PayReminder[], marks: new Map<string, string>() };
  const clientIds = [...new Set(assignments.map((a) => a.client_id))];
  const [{ data: settings }, { data: invoices }, { data: billing }, { data: clients }, { data: marks }] = await Promise.all([
    admin.from("pay_settings").select("rates, rules, calculator, shoot").eq("agency_id", agencyId).maybeSingle(),
    admin.from("client_invoices").select("client_id, month, amount, status, paid_at").in("client_id", clientIds).eq("status", "paid").order("month"),
    admin.from("client_billing").select("client_id, monthly_fee").in("client_id", clientIds),
    admin.from("clients").select("id, name, archived_at").in("id", clientIds),
    admin.from("pay_reminder_marks").select("key, status").eq("agency_id", agencyId),
  ]);
  const calc = cleanSettings(settings).calculator;
  const fee = new Map((billing ?? []).map((b) => [b.client_id, Number(b.monthly_fee) || 0]));
  const client = new Map((clients ?? []).map((c) => [c.id, c as { id: string; name: string; archived_at: string | null }]));
  const markMap = new Map((marks ?? []).map((m) => [m.key, m.status as string]));
  const out: PayReminder[] = [];

  for (const a of assignments) {
    const c = client.get(a.client_id);
    if (!c) continue;
    const paid = (invoices ?? []).filter((i) => i.client_id === a.client_id && String(i.month).slice(0, 7) >= a.signed_on.slice(0, 7));
    const base = { memberId: a.member_id, memberName: a.member_name, clientId: c.id, clientName: c.name };

    if (a.role !== "referral") {
      const rate = rateFor(a.role, calc);
      for (const i of paid) {
        const month = String(i.month).slice(0, 7);
        // A covered month (paid in full earlier) is $0 and earns nothing on its own.
        const paidAmount = i.amount === null ? fee.get(a.client_id) ?? 0 : Number(i.amount);
        // An upsell earns on what it added, not the whole fee.
        const billed = a.role === "upsell" ? (paidAmount ? Number(a.amount) || 0 : 0) : paidAmount;
        if (!billed || !rate) continue;
        out.push({
          ...base, key: `c:${a.id}:${month}`, kind: KIND[a.role],
          amount: Math.round(billed * rate * 100) / 100, due: String(i.paid_at ?? `${month}-01`).slice(0, 10),
          label: `${monthName(month)} ${a.role === "renewal" ? "renewal " : a.role === "upsell" ? "upsell " : ""}commission`, note: `${ROLE_LABEL[a.role]} ${pct(rate)} of ${billed.toLocaleString("en-US", { style: "currency", currency: "USD" })}${a.role === "upsell" ? " added" : ""} for ${monthName(month)}`,
        });
      }
    } else {
      const first = paid[0];
      if (first) {
        const billed = first.amount === null ? fee.get(a.client_id) ?? 0 : Number(first.amount) || fee.get(a.client_id) || 0;
        const bonus = referralBonus(fee.get(a.client_id) || billed, calc.tiers);
        if (bonus) out.push({
          ...base, key: `r:${a.id}`, kind: "Team referral", amount: bonus, due: String(first.paid_at ?? `${String(first.month).slice(0, 7)}-01`).slice(0, 10),
          label: "Referral bonus", note: `First invoice paid. Referral bonus for a ${(fee.get(a.client_id) || billed).toLocaleString("en-US", { style: "currency", currency: "USD" })}/mo package`,
        });
      }
      // Month 7: six months after they signed, if they're still a client.
      const month7 = addMonths(a.signed_on, 6);
      if (today >= month7 && !c.archived_at && calc.retentionBonus) out.push({
        ...base, key: `t:${a.id}`, kind: "Retention bonus", amount: calc.retentionBonus, due: month7,
        label: "Month 7 retention bonus", note: `Still a client at month 7 (signed ${new Date(`${a.signed_on}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })})`,
      });
    }
  }

  const reminders = out
    .filter((r) => opts.includeHandled || !["logged", "dismissed"].includes(markMap.get(r.key) ?? ""))
    .sort((x, y) => x.due.localeCompare(y.due));
  return { reminders, marks: markMap };
}

/**
 * Daily: tell the owner about payments that just came due (once each): a bell
 * notification for each, and one email listing them. Returns how many were new.
 */
export async function announcePayReminders() {
  const admin = createAdminClient();
  const { data: rows } = await admin.from("pay_commissions").select("agency_id");
  const agencyIds = [...new Set((rows ?? []).map((r) => r.agency_id as string))];
  let total = 0;
  for (const agencyId of agencyIds) {
    const { data: agency } = await admin.from("agencies").select("id, owner_id, timezone").eq("id", agencyId).maybeSingle();
    if (!agency?.owner_id) continue;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: agency.timezone ?? "America/New_York" }).format(new Date());
    const { reminders, marks } = await payReminders(agencyId, today);
    const fresh = reminders.filter((r) => !marks.has(r.key));
    if (!fresh.length) continue;
    total += fresh.length;
    const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
    const { notifyUser } = await import("./notifications");
    for (const r of fresh) {
      await notifyUser(agencyId, r.clientId, agency.owner_id, { kind: "task", title: `Time to pay ${r.memberName.split(" ")[0]}: ${r.label}, ${r.clientName} (${money(r.amount)})`, body: r.note, link: "/team/ceo/pay" });
    }
    const { data: me } = await admin.from("agency_members").select("email").eq("agency_id", agencyId).eq("user_id", agency.owner_id).maybeSingle();
    if (me?.email) {
      const { sendEmail } = await import("./notify");
      const lines = fresh.map((r) => `- ${r.memberName}: ${r.label}, ${r.clientName}: ${money(r.amount)}\n  ${r.note}`).join("\n");
      await sendEmail([me.email], fresh.length === 1 ? `Time to pay ${fresh[0].memberName.split(" ")[0]}` : `${fresh.length} team payments are due`,
        `These are due from the commissions you set up:\n\n${lines}\n\nLog them or dismiss them in Pay & commission:\n${process.env.NEXT_PUBLIC_SITE_URL}/team/ceo/pay`);
    }
    await admin.from("pay_reminder_marks").upsert(fresh.map((r) => ({ agency_id: agencyId, key: r.key, status: "notified", updated_at: new Date().toISOString() })), { ignoreDuplicates: true });
  }
  return total;
}
