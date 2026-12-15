import { redirect } from "next/navigation";
import { canManagePay, canSeePay, isOwner } from "@/lib/ceo";
import { cleanSettings, type Assignment, type Payout } from "@/lib/pay";
import { payReminders } from "@/lib/pay.server";
import { requireTeam } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/server";
import { CeoTabs } from "../CeoTabs";
import { CommissionCalculator, CommissionSetup, EditTable, PaySharing, PayoutLog, ReferralTiers, ShootPackages } from "./PayViews";
import { fmtMoney } from "@/lib/ceoTracker";

export const dynamic = "force-dynamic";

/** Pay rates, commission rules, a calculator, shoot margins and a payout log. The owner's, shared with whoever they add. */
export default async function PayPage() {
  const { agency, userId } = await requireTeam();
  if (!canSeePay(agency, userId)) redirect("/team");
  const owner = isOwner(agency, userId);
  const manager = canManagePay(agency, userId);
  const admin = createAdminClient();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: agency.timezone }).format(new Date());

  let payoutQuery = admin.from("payouts").select("id, day, member_id, member_name, kind, client_id, client_name, amount, paid, paid_on, note").eq("agency_id", agency.id);
  if (!manager) payoutQuery = payoutQuery.eq("member_id", userId);
  const [{ data: settingsRow }, { data: payoutRows }, { data: members }, { data: clientRows }] = await Promise.all([
    admin.from("pay_settings").select("rates, rules, calculator, shoot").eq("agency_id", agency.id).maybeSingle(),
    payoutQuery.order("day", { ascending: false }).order("created_at", { ascending: false }).limit(1000),
    admin.from("agency_members").select("user_id, display_name").eq("agency_id", agency.id).order("display_name"),
    admin.from("clients").select("id, name, start_date").eq("agency_id", agency.id).is("archived_at", null).order("name"),
  ]);
  const s = cleanSettings(settingsRow);
  // Payments due, who earns on which client, and when each client signed (managers only).
  const [due, assignRows, contracts] = manager ? await Promise.all([
    payReminders(agency.id, today),
    admin.from("pay_commissions").select("id, client_id, member_id, member_name, role, signed_on, amount").eq("agency_id", agency.id).order("created_at"),
    admin.from("client_contracts").select("client_id, start_date").eq("agency_id", agency.id),
  ]) : [null, null, null];
  const firstContract = new Map<string, string>();
  for (const k of contracts?.data ?? []) if (k.start_date && (!firstContract.has(k.client_id) || k.start_date < firstContract.get(k.client_id)!)) firstContract.set(k.client_id, k.start_date);
  const people = (members ?? []) as { user_id: string; display_name: string }[];
  const payouts = ((payoutRows ?? []) as Payout[]).map((p) => ({ ...p, amount: Number(p.amount) }));

  const tabs = [
    { id: "log", label: "Payout log", count: (manager ? due?.reminders.length : payouts.filter((p) => !p.paid).length) || undefined,
      content: <PayoutLog payouts={payouts} people={people} clients={(clientRows ?? []) as { id: string; name: string }[]} me={userId} manager={manager} today={today} reminders={due?.reminders ?? []} /> },
    ...(manager ? [{ id: "who", label: "Who earns on each client", content: (
      <CommissionSetup assignments={(assignRows?.data ?? []) as Assignment[]} people={people} today={today}
        clients={((clientRows ?? []) as { id: string; name: string; start_date: string | null }[]).map((c) => ({ id: c.id, name: c.name, signed: firstContract.get(c.id) ?? c.start_date }))} />
    ) }] : []),
    { id: "rates", label: "Pay rates & rules", content: (
      <div style={{ display: "grid", gap: 26 }}>
      <div style={{ display: "grid", gap: 10 }}>
      <h3 className="pay-h3">Pay rates</h3>
      <EditTable part="rates" canEdit={owner} addLabel="Add a rate" rows={s.rates}
        blank={{ category: "", when: "", who: "", pay: "", how: "", paidWhen: "", note: "" }}
        cols={[
          { key: "category", label: "Category", width: "11em" },
          { key: "when", label: "When it happens", kind: "long" },
          { key: "who", label: "Who earns it" },
          { key: "pay", label: "Pay", width: "7em" },
          { key: "how", label: "How it's figured", kind: "long" },
          { key: "paidWhen", label: "When it's paid", kind: "long" },
          { key: "note", label: "Source", kind: "long" },
        ]} />
      </div>
      <div style={{ display: "grid", gap: 10 }}>
      <h3 className="pay-h3">Commission rules</h3>
      <EditTable part="rules" canEdit={owner} addLabel="Add a rule" rows={s.rules} blank={{ rule: "", detail: "" }}
        cols={[{ key: "rule", label: "Rule", width: "14em" }, { key: "detail", label: "How it works", kind: "long" }]} />
      </div>
      </div>
    ) },
    { id: "calc", label: "Calculator", content: (
      <div style={{ display: "grid", gap: 22 }}>
        <CommissionCalculator calc={s.calculator} canEdit={owner} />
        <div style={{ display: "grid", gap: 10 }}>
          <h3 className="pay-h3">Team referral bonus by package</h3>
          <ReferralTiers calc={s.calculator} canEdit={owner} />
        </div>
      </div>
    ) },
    ...(owner ? [
      { id: "shoot", label: "Shoot packages", content: <ShootPackages shoot={s.shoot} /> },
      { id: "share", label: "Who can see this", content: <PaySharing people={people.filter((p) => p.user_id !== userId)} shared={agency.pay_shared_with ?? []} managers={agency.pay_managers ?? []} /> },
    ] : []),
  ];

  const owed = payouts.filter((p) => !p.paid).reduce((t, p) => t + p.amount, 0);
  return (
    <section style={{ display: "grid", gap: 18 }}>
      <div>
        <p className="eyebrow">{owner ? (agency.pay_shared_with?.length ? `Shared with ${agency.pay_shared_with.length}` : "Only you") : "Shared with you"}</p>
        <h1 style={{ marginTop: 6 }}>Pay &amp; commission</h1>
        <p className="note" style={{ marginTop: 6 }}>
          {manager ? `${fmtMoney(owed)} owed to the team right now.` : `${fmtMoney(owed)} owed to you right now.`} Rates, rules and the payout log in one place.
        </p>
      </div>
      <CeoTabs tabs={tabs} label="Pay & commission" />
    </section>
  );
}
