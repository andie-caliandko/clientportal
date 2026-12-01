import Link from "next/link";
import { redirect } from "next/navigation";
import { isOwner } from "@/lib/ceo";
import { monthName, yearSummary } from "@/lib/ceoTracker";
import { loadMonth, loadMonths, loadVision } from "@/lib/ceoTracker.server";
import { requireTeam } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { ExportPdf } from "./ExportPdf";
import { MonthView } from "./MonthView";
import { VisionView } from "./VisionView";
import { YearView } from "./YearView";

export const dynamic = "force-dynamic";

const VIEWS = [
  { id: "month", label: "Month" },
  { id: "year", label: "Year" },
  { id: "vision", label: "North Star" },
] as const;
type View = (typeof VIEWS)[number]["id"];

const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

/** The owner's monthly close-out: touch points, team pay, the monthly scorecard, the year and the North Star vision (their CEO spreadsheet, in the portal). Never shared. */
export default async function CeoTracker({ searchParams }: { searchParams: Promise<{ view?: string; month?: string; year?: string }> }) {
  const { agency, userId } = await requireTeam();
  // Only the owner, even when the CEO dashboard is shared with admins.
  if (!isOwner(agency, userId)) redirect("/team");
  const sp = await searchParams;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: agency.timezone }).format(new Date());
  const view: View = VIEWS.some((v) => v.id === sp.view) ? (sp.view as View) : "month";
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : today.slice(0, 7);
  const year = sp.year && /^\d{4}$/.test(sp.year) ? sp.year : month.slice(0, 4);
  const thisYear = today.slice(0, 4);
  const years = [...new Set([String(Number(thisYear) - 1), thisYear, String(Number(thisYear) + 1), year])].sort();

  let body: React.ReactNode;
  if (view === "month") {
    const supabase = await createClient();
    const [m, { data: members }, { data: clients }] = await Promise.all([
      loadMonth(agency.id, month),
      supabase.from("agency_members").select("user_id, display_name").eq("agency_id", agency.id).neq("user_id", agency.owner_id ?? "").order("display_name"),
      supabase.from("clients").select("account_manager_id").is("archived_at", null),
    ]);
    const managed = Object.fromEntries((members ?? []).map((x) => [x.user_id, (clients ?? []).filter((c) => c.account_manager_id === x.user_id).length]));
    body = <MonthView key={month} month={month} initial={m.data} initialDaily={m.daily} days={m.days} income={m.income} today={today} members={members ?? []} managed={managed} />;
  } else if (view === "year") {
    body = <YearView year={year} months={await loadMonths(agency.id, `${year}-01`, `${year}-12`)} today={today} />;
  } else {
    const [vision, months] = await Promise.all([loadVision(agency.id), loadMonths(agency.id, `${thisYear}-01`, today.slice(0, 7))]);
    const y = yearSummary(months);
    const retainers = (months.at(-1)?.income ?? []).filter((r) => r.clientId);
    body = <VisionView initial={vision} rates={{
      year: thisYear, closeRate: y.closeRate, showRate: y.showRate, touchPerCall: y.touchPerCall,
      retainer: retainers.length ? retainers.reduce((n, r) => n + r.amount, 0) / retainers.length : null,
    }} />;
  }

  const here = (v: View) => `/team/ceo/tracker?view=${v}${v === "month" ? `&month=${month}` : v === "year" ? `&year=${year}` : ""}`;
  return (
    <section style={{ display: "grid", gap: 18 }}>
      <div className="top">
        <div>
          <p className="eyebrow">Only you{view === "month" ? ` · ${monthName(month)}` : view === "year" ? ` · ${year}` : ""}</p>
          <h1 style={{ marginTop: 6 }}>Monthly close-out</h1>
        </div>
        <div className="row" style={{ alignItems: "center" }}>
          {view === "month" && (
            <>
              <Link className="btn sm line" href={`/team/ceo/tracker?month=${shiftMonth(month, -1)}`} aria-label="Previous month" scroll={false}>←</Link>
              {month !== today.slice(0, 7) && <Link className="btn sm line" href="/team/ceo/tracker" scroll={false}>This month</Link>}
              <Link className="btn sm line" href={`/team/ceo/tracker?month=${shiftMonth(month, 1)}`} aria-label="Next month" scroll={false}>→</Link>
            </>
          )}
          {view === "year" && (
            <>
              <Link className="btn sm line" href={`/team/ceo/tracker?view=year&year=${Number(year) - 1}`} aria-label="Previous year" scroll={false}>←</Link>
              <Link className="btn sm line" href={`/team/ceo/tracker?view=year&year=${Number(year) + 1}`} aria-label="Next year" scroll={false}>→</Link>
            </>
          )}
          <ExportPdf current={view === "year" ? `${year}-01` : month} years={years} />
        </div>
      </div>
      <nav className="tabs ceo-tabs trk-views" aria-label="Monthly close-out">
        {VIEWS.map((v) => <Link key={v.id} href={here(v.id)} aria-selected={v.id === view} aria-current={v.id === view ? "page" : undefined}>{v.label}</Link>)}
      </nav>
      {body}
    </section>
  );
}
