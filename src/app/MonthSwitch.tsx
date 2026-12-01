import Link from "next/link";

const shift = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

/** ‹ November 2026 › with "This month" when looking at another month. `href` builds the link for a month. */
export function MonthSwitch({ month, current, href }: { month: string; current: string; href: (month: string | null) => string }) {
  const label = new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
  return (
    <nav className="month-switch" aria-label="Month">
      <Link href={href(shift(month, -1))} aria-label="Previous month" scroll={false}>‹</Link>
      <span aria-current="date">{label}</span>
      <Link href={href(shift(month, 1))} aria-label="Next month" scroll={false}>›</Link>
      {month !== current && <Link href={href(null)} className="today" scroll={false}>This month</Link>}
    </nav>
  );
}
