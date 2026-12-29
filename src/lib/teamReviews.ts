import { quarterOf } from "./teamScorecard";

/** Quarterly scorecard reviews: one per person per quarter ("2026-Q4"). */
export type Topic = { id: string; text: string; done: boolean };
export type ReviewScores = { scorecard: number | null; accountsHealth: number | null; overall: number | null };
type Covered = { held_on: string | null; topics: Topic[]; wins: string; improve: string; next_steps: string; scores: ReviewScores | null };
/** The working copy, which the person never sees. `private_note` is "My notes". */
export type Review = Covered & { quarter: string; private_note: string };
/** What the person sees: the review as it stood when it was posted. */
export type PostedReview = { quarter: string; posted_at: string; content: Covered & { note: string } };

export const postContent = (r: Review): PostedReview["content"] => ({
  held_on: r.held_on, topics: cleanTopics(r.topics), wins: r.wins, improve: r.improve, next_steps: r.next_steps, note: r.private_note, scores: r.scores,
});
/** Whether the review was changed after it was posted. */
export function changedSince(r: Review, posted: PostedReview) {
  const text = (c: PostedReview["content"]) => JSON.stringify([c.held_on, c.topics.map((t) => [t.text, t.done]), c.wins, c.improve, c.next_steps, c.note]);
  return text(postContent(r)) !== text(posted.content);
}

export const QUARTER = /^\d{4}-Q[1-4]$/;

export const emptyReview = (quarter: string): Review => ({ quarter, held_on: null, topics: [], wins: "", improve: "", next_steps: "", scores: null, private_note: "" });
export const quarterKey = (month: string) => `${month.slice(0, 4)}-Q${quarterOf(month)}`;
export const quarterText = (q: string) => `${q.slice(5)} ${q.slice(0, 4)}`;
export const shiftQuarter = (q: string, by: number) => {
  const n = Number(q.slice(0, 4)) * 4 + Number(q.slice(6)) - 1 + by;
  return `${Math.floor(n / 4)}-Q${(n % 4) + 1}`;
};
export const lastMonthOf = (q: string) => `${q.slice(0, 4)}-${String(Number(q.slice(6)) * 3).padStart(2, "0")}`;

/**
 * The quarter whose review matters for a month: usually that month's quarter. In the first month of a new
 * quarter it's the one that just ended, until that review has been held.
 */
export function reviewQuarter(month: string, today: string, held: (q: string) => boolean) {
  const q = quarterKey(month), last = shiftQuarter(q, -1);
  return month === today.slice(0, 7) && Number(month.slice(5)) % 3 === 1 && !held(last) ? last : q;
}

export function cleanTopics(v: unknown): Topic[] {
  return (Array.isArray(v) ? v : []).slice(0, 60).flatMap((t) => {
    const x = (t ?? {}) as Record<string, unknown>;
    const text = String(x.text ?? "").trim().slice(0, 500);
    return text ? [{ id: /^[\w-]{1,40}$/.test(String(x.id)) ? String(x.id) : Math.random().toString(36).slice(2, 10), text, done: x.done === true }] : [];
  });
}
