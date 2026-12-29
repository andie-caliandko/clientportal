import { describe, expect, it } from "vitest";
import { changedSince, cleanTopics, emptyReview, lastMonthOf, postContent, quarterKey, reviewQuarter, shiftQuarter } from "./teamReviews";

describe("quarterly reviews", () => {
  it("moves between quarters", () => {
    expect(quarterKey("2026-12")).toBe("2026-Q4");
    expect(shiftQuarter("2026-Q4", 1)).toBe("2027-Q1");
    expect(shiftQuarter("2027-Q1", -1)).toBe("2026-Q4");
    expect(lastMonthOf("2027-Q1")).toBe("2027-03");
  });
  it("opens on last quarter's review in a new quarter's first month, until it's held", () => {
    expect(reviewQuarter("2027-01", "2027-01-05", () => false)).toBe("2026-Q4");
    expect(reviewQuarter("2027-01", "2027-01-05", () => true)).toBe("2027-Q1");
    expect(reviewQuarter("2027-02", "2027-02-05", () => false)).toBe("2027-Q1");
    expect(reviewQuarter("2026-12", "2027-01-05", () => false)).toBe("2026-Q4");
  });
  it("cleans topics", () => {
    expect(cleanTopics([{ id: "a", text: " Hi ", done: true }, { text: "" }, null])).toEqual([{ id: "a", text: "Hi", done: true }]);
  });
  it("knows when a posted review has unposted changes", () => {
    const r = { ...emptyReview("2026-Q4"), private_note: "Great quarter", topics: [{ id: "a", text: "Hi", done: false }] };
    const posted = { quarter: "2026-Q4", posted_at: "", content: postContent(r) };
    expect(posted.content.note).toBe("Great quarter");
    expect(changedSince(r, posted)).toBe(false);
    expect(changedSince({ ...r, private_note: "Draft" }, posted)).toBe(true);
    expect(changedSince({ ...r, topics: [{ id: "a", text: "Hi", done: true }] }, posted)).toBe(true);
  });
});
