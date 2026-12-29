"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/team/home", label: "Dashboard" },
  { href: "/team", label: "Tasks" },
  { href: "/team/clients", label: "Clients" },
  { href: "/team/calendar", label: "Calendar" },
  { href: "/team/shoots", label: "Content shoots" },
  { href: "/team/engagement", label: "Daily engagement", hideForCreators: true },
  { href: "/team/time", label: "Time tracker" },
  { href: "/team/goals", label: "Goals" },
  { href: "/team/scorecards", label: "Scorecards", sharedOnly: true },
  { href: "/team/templates", label: "Templates & SOPs" },
  { href: "/team/team", label: "Team", adminOnly: true },
  { href: "/team/settings", label: "Settings", adminOnly: true },
];

/** The owner's two views: the CEO side (their numbers) and the team side (the day-to-day work). */
const ceoView = (path: string) => path === "/team/ceo" || path.startsWith("/team/ceo/");

/** CEO view / Team view, for the owner only. Everyone else keeps one menu. */
export function ViewToggle() {
  const ceo = ceoView(usePathname());
  return (
    <nav className="view-toggle" aria-label="Switch view">
      <Link href="/team/ceo" aria-current={ceo ? "page" : undefined}>CEO view</Link>
      <Link href="/team" aria-current={!ceo ? "page" : undefined}>Team view</Link>
    </nav>
  );
}

export function TeamNav({ isAdmin, isCreator = false, showCeo = false, showTracker = false, showScorecards = false, showPay = false, sharedScorecards = false, ownerViews = false }: {
  isAdmin: boolean; isCreator?: boolean; showCeo?: boolean; showTracker?: boolean; showScorecards?: boolean; showPay?: boolean;
  /** Someone shared a scorecard with them (and they don't already see them all). */
  sharedScorecards?: boolean;
  /** The owner: the menu follows the CEO view / Team view toggle. */
  ownerViews?: boolean;
}) {
  const path = usePathname();
  const ceoLinks = [...(showCeo ? [{ href: "/team/ceo", label: "CEO dashboard" }] : []), ...(showTracker ? [{ href: "/team/ceo/tracker", label: "Monthly close-out" }, { href: "/team/ceo/pricing", label: "Pricing" }] : []), ...(showScorecards ? [{ href: "/team/ceo/scorecards", label: "Team scorecards" }] : []), ...(showPay ? [{ href: "/team/ceo/pay", label: "Pay & commission" }] : []), ...(showTracker ? [{ href: "/team/ceo/north-star", label: "North Star" }] : [])];
  const links = (ownerViews ? (ceoView(path) ? ceoLinks : LINKS) : [...ceoLinks, ...LINKS])
    .filter((l) => (sharedScorecards || !("sharedOnly" in l)) && (isAdmin || !("adminOnly" in l && l.adminOnly)) && !(isCreator && "hideForCreators" in l && l.hideForCreators));
  // The most specific link that matches is the current page (so the tracker doesn't also light up the dashboard).
  const current = links.map((l) => l.href).filter((h) => (h === "/team" ? path === "/team" : path === h || path.startsWith(`${h}/`))).sort((a, b) => b.length - a.length)[0];
  return (
    <nav className="nav" aria-label="Workspace">
      {links.map((l) => {
        const active = l.href === current;
        return (
          <Link key={l.href} href={l.href} aria-current={active ? "page" : undefined}>
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
