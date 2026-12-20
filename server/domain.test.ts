import { describe, expect, it } from "vitest";
import { calculateBalances, splitEvenly } from "./domain.js";

describe("integer paise splitting", () => {
  it("conserves remainder deterministically", () => {
    expect(splitEvenly(10_000, ["a", "b", "c"])).toEqual([
      { userId: "a", amount: 3334 }, { userId: "b", amount: 3333 }, { userId: "c", amount: 3333 },
    ]);
  });
  it("calculates zero-sum balances over multiple expenses", () => {
    const expenses = [
      { paidBy: "a", amount: 10_000, shares: splitEvenly(10_000, ["a", "b", "c"]) },
      { paidBy: "b", amount: 500, shares: splitEvenly(500, ["a", "b", "c"]) },
    ];
    expect(calculateBalances(["a", "b", "c"], expenses)).toEqual({ a: 6499, b: -3000, c: -3499 });
  });
  it("rejects fractional paise and duplicate members", () => {
    expect(() => splitEvenly(1.5, ["a", "b"])).toThrow();
    expect(() => splitEvenly(100, ["a", "a"])).toThrow();
  });
});
