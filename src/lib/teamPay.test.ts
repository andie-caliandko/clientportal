import { describe, expect, it } from "vitest";
import { changeNote, cleanTeam, monthlyCost, payText } from "./teamPay";

describe("team pay", () => {
  it("works out the monthly cost by how someone is paid", () => {
    expect(monthlyCost({ id: "a", label: "Lauren", amount: 0, paidBy: "salary", rate: 3200 })).toBe(3200);
    expect(monthlyCost({ id: "b", label: "Kelsey", amount: 0, paidBy: "account", rate: 450, units: 12 })).toBe(5400);
    expect(monthlyCost({ id: "c", label: "Sam", amount: 0, paidBy: "hour", rate: 25, units: 40 })).toBe(1000);
    // Lines from before pay types keep their amount.
    expect(monthlyCost({ id: "d", label: "Old", amount: 900 })).toBe(900);
  });
  it("writes a log note when pay changes, and none when it doesn't", () => {
    const before = { id: "b", label: "Kelsey", amount: 5400, paidBy: "account" as const, rate: 450, units: 12 };
    expect(changeNote(before, { ...before, units: 13 })).toBe("Pay changed from $450 × 12 accounts to $450 × 13 accounts ($5,400 → $5,850 a month)");
    expect(changeNote(before, { ...before, position: "Lead" })).toBeNull();
    expect(payText({ id: "a", label: "L", amount: 0, paidBy: "salary", rate: 3200 })).toBe("$3,200 a month");
  });
  it("keeps the saved amount in step with the pay and drops junk", () => {
    const t = cleanTeam([{ id: "b", label: "Kelsey", amount: 1, paidBy: "account", rate: 450, units: 12, notes: [{ id: "n", date: "2026-12-01", text: "Took over Syli" }, { date: "bad", text: "x" }], extra: 1 }]);
    expect(t?.[0].amount).toBe(5400);
    expect(t?.[0].notes).toEqual([{ id: "n", date: "2026-12-01", text: "Took over Syli" }]);
    expect(t?.[0]).not.toHaveProperty("extra");
    expect(cleanTeam("nope")).toBeNull();
  });
});
