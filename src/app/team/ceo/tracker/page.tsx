import Link from "next/link";
import { redirect } from "next/navigation";
import { isOwner } from "@/lib/ceo";
import { monthName } from "@/lib/ceoTracker";
import { loadMonth } from "@/lib/ceoTracker.server";
import { requireTeam } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { ExportPdf } from "./ExportPdf";
import { MonthView } from "./MonthView";
import { loadMoney, shiftMonth } from "../money.server";
import { MoneyIn } from "../MoneyIn";

export const dynamic = "force-dynamic";

/** The owner's monthly close-out: one month at a time, everything that gets typed in or changed. Never shared. */
export default async function MonthlyCloseOut({ searchParams }: { searchParams: Promise<{ view?: string; month?: string; year?: string }> }) {
  const { agency, userId } = await requireTeam();
  // Only the owner, even when the CEO dashboard is shared with admins.
  if (!isOwner(agency, userId)) redirect("/team");
  const sp = await searchParams;
  // Old links: the year lives on the CEO dashboard now, and the North Star has its own page.
  if (sp.view === "year") redirect("/team/ceo");
  if (sp.view === "vision") redirect("/team/ceo/north-star");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: agency.timezone }).format(new Date());
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : today.slice(0, 7);
  const thisYear = today.slice(0, 4);
  const years = [...new Set([String(Number(thisYear) - 1), thisYear, String(Number(thisYear) + 1), month.slice(0, 4)])].sort();

  const supabase = await createClient();
  const [m, money, { data: members }, { data: clients }] = await Promise.all([
    loadMonth(agency.id, month),
    loadMoney(agency, month, today),
    supabase.from("agency_members").select("user_id, display_name").eq("agency_id", agency.id).neq("user_id", agency.owner_id ?? "").order("display_name"),
    supabase.from("clients").select("account_manager_id").is("archived_at", null),
  ]);
  const managed = Object.fromEntries((members ?? []).map((x) => [x.user_id, (clients ?? []).filter((c) => c.account_manager_id === x.user_id).length]));

  return (
    <section style={{ display: "grid", gap: 18 }}>
      <div className="top">
        <div>
          <p className="eyebrow">Only you · {monthName(month)}</p>
          <h1 style={{ marginTop: 6 }}>Monthly close-out</h1>
        </div>
        <div className="row" style={{ alignItems: "center" }}>
          <Link className="btn sm line" href={`/team/ceo/tracker?month=${shiftMonth(month, -1)}`} aria-label="Previous month" scroll={false}>←</Link>
          {month !== today.slice(0, 7) && <Link className="btn sm line" href="/team/ceo/tracker" scroll={false}>This month</Link>}
          <Link className="btn sm line" href={`/team/ceo/tracker?month=${shiftMonth(month, 1)}`} aria-label="Next month" scroll={false}>→</Link>
          <ExportPdf current={month} years={years} />
        </div>
      </div>
      <MonthView key={month} month={month} initial={m.data} initialDaily={m.daily} days={m.days} income={m.income} today={today}
        members={members ?? []} managed={managed}
        moneyIn={<MoneyIn agency={agency} userId={userId} month={month} today={today} m={money} />} />
    </section>
  );
}
