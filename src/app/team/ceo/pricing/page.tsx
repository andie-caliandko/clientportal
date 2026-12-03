import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { isOwner } from "@/lib/ceo";
import { DEFAULT_HOURLY, rates, WEEKS } from "@/lib/pricing";
import { loadPricing } from "@/lib/pricing.server";
import { requireTeam } from "@/lib/session";
import { QuoteEditor } from "./QuotesView";
import { QuoteBuilder } from "./QuoteBuilder";
import { SavedQuotes } from "./SavedQuotes";
import { ProductionFee } from "./ProductionFee";
import { createClient } from "@/lib/supabase/server";
import { RatesView } from "./RatesView";

export const dynamic = "force-dynamic";

const VIEWS = [
  { id: "build", label: "Build A Quote" },
  { id: "quotes", label: "Saved Quotes" },
  { id: "production", label: "Production Fees" },
  { id: "numbers", label: "Behind The Numbers" },
] as const;
type View = (typeof VIEWS)[number]["id"];

/** The owner's pricing: build a quote by clicking, saved quotes, and the rates and hours behind the prices. Never shared. */
export default async function Pricing({ searchParams }: { searchParams: Promise<{ view?: string; quote?: string }> }) {
  const { agency, userId } = await requireTeam();
  if (!isOwner(agency, userId)) redirect("/team");
  const sp = await searchParams;
  const view: View = VIEWS.some((v) => v.id === sp.view) ? (sp.view as View) : "build";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: agency.timezone }).format(new Date());
  const [p, { data: clientRows }] = await Promise.all([
    loadPricing(agency.id, today.slice(0, 7)),
    (await createClient()).from("clients").select("id, name, account_manager_id").is("archived_at", null).order("name"),
  ]);
  const clients = clientRows ?? [];
  const r = rates(p.settings, p.team.lines, p.expenses.lines);

  let body: React.ReactNode;
  if (view === "numbers") {
    // Accounts each person manages: you, plus everyone on team pay (matched to their login by first name).
    const { data: members } = await (await createClient()).from("agency_members").select("user_id, display_name").eq("agency_id", agency.id);
    const first = (n: string) => n.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
    const count = (uid?: string) => (uid ? clients.filter((c) => c.account_manager_id === uid).length : 0);
    // Tracked time over the last 4 weeks (finished entries), as hours a week: all of it, and the part on client work.
    const since = new Date(Date.now() - 28 * 86_400_000).toISOString();
    const { data: entries } = await (await createClient()).from("time_entries").select("user_id, client_id, started_at, ended_at")
      .eq("agency_id", agency.id).gte("started_at", since).not("ended_at", "is", null);
    const tracked = (uid?: string) => {
      const mine = (entries ?? []).filter((e) => uid && e.user_id === uid);
      const hrs = (list: typeof mine) => list.reduce((n, e) => n + (Date.parse(e.ended_at!) - Date.parse(e.started_at)) / 3_600_000, 0) / 4;
      return { tracked: hrs(mine), trackedClient: hrs(mine.filter((e) => e.client_id)) };
    };
    const idFor = (label: string) => (members ?? []).find((m) => first(m.display_name) === first(label))?.user_id;
    const workload = [
      { name: "You", accounts: count(userId), isYou: true, ...tracked(userId) },
      ...p.team.lines.map((t) => { const uid = idFor(t.label); return { name: t.label, accounts: count(uid), ...tracked(uid) }; }),
    ];
    const base = p.offers.find((o) => o.group === "package" && o.price !== null && (o.items?.length ?? 0) > 0);
    const perAccount = base ? Math.round((base.items.reduce((n, i) => n + i.hours, 0) / WEEKS) * 10) / 10 : 5;
    body = <RatesView initial={p.settings} team={p.team} expenses={p.expenses} workload={workload} defaultPerAccount={perAccount} />;
  }
  else if (view === "production") body = <ProductionFee quotes={p.quotes.filter((q) => q.picks).map((q) => ({ id: q.id, name: q.name }))}
    members={p.team.lines.map((t) => t.label).filter(Boolean)} hourlyRate={p.settings.hourlyRate ?? DEFAULT_HOURLY} />;
  else if (sp.quote) {
    const q = p.quotes.find((x) => x.id === sp.quote);
    if (!q) notFound();
    // Quotes from before the builder keep their own editor.
    body = q.picks ? <QuoteBuilder key={q.id} catalog={p.offers} clients={clients} initial={q} settings={p.settings} fromSaved={view === "quotes"} /> : <QuoteEditor key={q.id} initial={q} offers={p.offers} r={r} />;
  } else if (view === "quotes") body = <SavedQuotes quotes={p.quotes} clients={clients} r={r} />;
  else body = <QuoteBuilder key="new" catalog={p.offers} clients={clients} settings={p.settings} />;
  const current: View = view;

  return (
    <section style={{ display: "grid", gap: 18 }}>
      <div className="top">
        <div>
          <p className="eyebrow">Only you</p>
          <h1 style={{ marginTop: 6 }}>Pricing</h1>
        </div>
      </div>
      <nav className="tabs ceo-tabs trk-views" aria-label="Pricing">
        {VIEWS.map((v) => <Link key={v.id} href={v.id === "build" ? "/team/ceo/pricing" : `/team/ceo/pricing?view=${v.id}`} aria-selected={v.id === current} aria-current={v.id === current ? "page" : undefined}>{v.label}</Link>)}
      </nav>
      {body}
    </section>
  );
}
