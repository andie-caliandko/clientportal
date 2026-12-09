import { NextResponse, type NextRequest } from "next/server";
import { isOwner } from "@/lib/ceo";
import { loadMonths } from "@/lib/ceoTracker.server";
import { profitLossXlsx } from "@/lib/plXlsx";
import { requireTeam } from "@/lib/session";
import { attachment } from "@/lib/titleCase";

/** The year's profit and loss statement as an Excel file (owner only): January to now, or the whole of a past year. */
export async function GET(request: NextRequest) {
  const { agency, userId } = await requireTeam();
  if (!isOwner(agency, userId)) return new NextResponse("Not found", { status: 404 });
  const thisMonth = new Intl.DateTimeFormat("en-CA", { timeZone: agency.timezone }).format(new Date()).slice(0, 7);
  const asked = request.nextUrl.searchParams.get("year") ?? "";
  const year = /^\d{4}$/.test(asked) && asked <= thisMonth.slice(0, 4) ? asked : thisMonth.slice(0, 4);
  const to = year === thisMonth.slice(0, 4) ? thisMonth : `${year}-12`;
  const months = await loadMonths(agency.id, `${year}-01`, to);
  const file = await profitLossXlsx({
    agency: agency.name, primary: agency.brand?.colors?.primary, year, months,
    inProgress: to === thisMonth ? thisMonth : null,
  });
  return new NextResponse(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": attachment(`Profit & Loss ${year}.xlsx`),
      "Cache-Control": "private, no-store",
    },
  });
}
