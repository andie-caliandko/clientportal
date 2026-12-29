import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

describe("twice-yearly strategy reviews", () => {
  it("start on January 1 and July 1, due the 15th", async () => {
    const { strategyReviewDue } = await import("./strategyReviews");
    expect(strategyReviewDue("2027-01-01")).toEqual({ label: "January 2027", start: "2027-01-01", dueDate: "2027-01-15" });
    expect(strategyReviewDue("2027-07-01")).toEqual({ label: "July 2027", start: "2027-07-01", dueDate: "2027-07-15" });
    expect(strategyReviewDue("2027-01-07")?.label).toBe("January 2027");
    for (const d of ["2026-12-31", "2027-01-08", "2027-04-01", "2027-06-30"]) expect(strategyReviewDue(d)).toBeNull();
  });
});
