/** Pay & commission: what the owner sets, and the math the page shows. */

export type PayRate = { category: string; when: string; who: string; pay: string; how: string; paidWhen: string; note: string };
export type PayRule = { rule: string; detail: string };
export type ReferralTier = { min: number; bonus: number };
export type Calculator = { setterRate: number; closerRate: number; retentionBonus: number; renewalRate: number; upsellRate: number; tiers: ReferralTier[] };
export type ShootPackage = { name: string; photographer: "Lead" | "Content" | "None"; photoHours: number; videoHours: number; price: number };
export type Shoot = { leadRate: number; contentRate: number; videoRate: number; packages: ShootPackage[]; note: string };
export type PaySettings = { rates: PayRate[]; rules: PayRule[]; calculator: Calculator; shoot: Shoot };

export type Payout = {
  id: string; day: string; member_id: string | null; member_name: string; kind: string;
  client_id: string | null; client_name: string | null; amount: number; paid: boolean; paid_on: string | null; note: string | null;
};

/** Payout types, in the order they show. */
export const PAYOUT_KINDS = ["Team referral", "Retention bonus", "Setter commission", "Closer commission", "Setter + closer commission", "Renewal commission", "Upsell commission", "Photography", "Content shoot", "Videography", "Base pay", "Other"] as const;

const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : d);
const str = (v: unknown, max = 500) => (typeof v === "string" ? v.slice(0, max) : "");
const list = (v: unknown) => (Array.isArray(v) ? v : []);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Whatever is stored, made safe to show and save. */
export function cleanSettings(raw: { rates?: unknown; rules?: unknown; calculator?: unknown; shoot?: unknown } | null): PaySettings {
  const c = obj(raw?.calculator);
  const s = obj(raw?.shoot);
  return {
    rates: list(raw?.rates).slice(0, 100).map((r) => {
      const x = obj(r);
      return { category: str(x.category, 80), when: str(x.when), who: str(x.who, 120), pay: str(x.pay, 40), how: str(x.how), paidWhen: str(x.paidWhen), note: str(x.note) };
    }),
    rules: list(raw?.rules).slice(0, 100).map((r) => { const x = obj(r); return { rule: str(x.rule, 120), detail: str(x.detail, 1000) }; }),
    calculator: {
      setterRate: num(c.setterRate), closerRate: num(c.closerRate), retentionBonus: num(c.retentionBonus), renewalRate: num(c.renewalRate), upsellRate: num(c.upsellRate),
      tiers: list(c.tiers).slice(0, 10).map((t) => { const x = obj(t); return { min: num(x.min), bonus: num(x.bonus) }; }).sort((a, b) => a.min - b.min),
    },
    shoot: {
      leadRate: num(s.leadRate), contentRate: num(s.contentRate), videoRate: num(s.videoRate), note: str(s.note, 1000),
      packages: list(s.packages).slice(0, 50).map((p) => {
        const x = obj(p);
        const ph = x.photographer === "Lead" || x.photographer === "Content" ? x.photographer : "None";
        return { name: str(x.name, 120), photographer: ph, photoHours: num(x.photoHours), videoHours: num(x.videoHours), price: num(x.price) };
      }),
    },
  };
}

/** The referral bonus for a monthly package: the highest tier it reaches. */
export const referralBonus = (retainer: number, tiers: ReferralTier[]) =>
  [...tiers].sort((a, b) => b.min - a.min).find((t) => retainer >= t.min)?.bonus ?? 0;

/** What a shoot package pays out and what's left. */
export function packageMath(p: ShootPackage, s: Shoot) {
  const photo = p.photoHours * (p.photographer === "Lead" ? s.leadRate : p.photographer === "Content" ? s.contentRate : 0);
  const video = p.videoHours * s.videoRate;
  const keep = p.price - photo - video;
  return { photo, video, keep, margin: p.price ? keep / p.price : 0 };
}

export type CommissionRole = "setter" | "closer" | "setter_closer" | "referral" | "renewal" | "upsell";
export const ROLE_LABEL: Record<CommissionRole, string> = { setter: "Setter", closer: "Closer", setter_closer: "Setter + closer", referral: "Team referral", renewal: "Renewal", upsell: "Upsell" };
/** The date each kind counts from. */
export const ROLE_DATE: Record<CommissionRole, string> = { setter: "Date the client signed", closer: "Date the client signed", setter_closer: "Date the client signed", referral: "Date the client signed", renewal: "Date the client renewed", upsell: "Date the upsell starts" };

/** Who earns on a client, and as what. */
export type Assignment = { id: string; client_id: string; member_id: string; member_name: string; role: CommissionRole; signed_on: string; amount?: number | null };

/** A payment the owner should make, worked out from who earns on which client. */
export type PayReminder = {
  key: string;
  kind: string;
  memberId: string;
  memberName: string;
  clientId: string;
  clientName: string;
  amount: number;
  /** When it became due (yyyy-mm-dd). */
  due: string;
  /** "December 2026 commission" etc. */
  label: string;
  note: string;
};
