import { redirect } from "next/navigation";
import { isOwner } from "@/lib/ceo";
import { yearSummary } from "@/lib/ceoTracker";
import { loadMonths, loadVision } from "@/lib/ceoTracker.server";
import { requireTeam } from "@/lib/session";
import { VisionView } from "../tracker/VisionView";

export const dynamic = "force-dynamic";

/** The owner's North Star: their why, 1, 5 and 10-year targets and the plan to get there. Never shared. */
export default async function NorthStar() {
  const { agency, userId } = await requireTeam();
  if (!isOwner(agency, userId)) redirect("/team");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: agency.timezone }).format(new Date());
  const thisYear = today.slice(0, 4);
  const [vision, months] = await Promise.all([loadVision(agency.id), loadMonths(agency.id, `${thisYear}-01`, today.slice(0, 7))]);
  const y = yearSummary(months);
  const retainers = (months.at(-1)?.income ?? []).filter((r) => r.clientId);
  return (
    <section style={{ display: "grid", gap: 18 }}>
      <div>
        <p className="eyebrow">Only you</p>
        <h1 style={{ marginTop: 6 }}>North Star</h1>
      </div>
      <VisionView initial={vision} rates={{
        year: thisYear, closeRate: y.closeRate, showRate: y.showRate, touchPerCall: y.touchPerCall,
        retainer: retainers.length ? retainers.reduce((n, r) => n + r.amount, 0) / retainers.length : null,
      }} />
    </section>
  );
}
