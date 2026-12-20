import { describe, expect, it } from "vitest";
import { calculateBalances, suggestRepayments } from "./domain.js";

describe("independent settlement and repayment correctness scenarios", () => {
  it("applies multiple expenses and a partial repayment with exact zero-sum balances", () => {
    const members = ["a", "b", "c", "d"];
    const expenses = [
      {
        paidBy: "a",
        amount: 10_000,
        shares: [
          { userId: "a", amount: 2_500 },
          { userId: "b", amount: 2_500 },
          { userId: "c", amount: 2_500 },
          { userId: "d", amount: 2_500 },
        ],
      },
      {
        paidBy: "b",
        amount: 3_000,
        shares: [
          { userId: "b", amount: 1_000 },
          { userId: "c", amount: 1_000 },
          { userId: "d", amount: 1_000 },
        ],
      },
    ];

    expect(calculateBalances(members, expenses)).toEqual({ a: 7_500, b: -500, c: -3_500, d: -3_500 });
    expect(calculateBalances(members, expenses, [{ from: "b", to: "a", amount: 200 }])).toEqual({
      a: 7_300, b: -300, c: -3_500, d: -3_500,
    });
  });

  it("returns deterministic integer-paise suggestions without mutating balances and clears all balances when applied", () => {
    const members = ["a", "b", "c", "d"];
    const expenses = [
      {
        paidBy: "a",
        amount: 10_000,
        shares: [
          { userId: "a", amount: 2_500 },
          { userId: "b", amount: 2_500 },
          { userId: "c", amount: 2_500 },
          { userId: "d", amount: 2_500 },
        ],
      },
      {
        paidBy: "b",
        amount: 3_000,
        shares: [
          { userId: "b", amount: 1_000 },
          { userId: "c", amount: 1_000 },
          { userId: "d", amount: 1_000 },
        ],
      },
    ];
    const recordedSettlements = [{ from: "b", to: "a", amount: 200 }];
    const balances = calculateBalances(members, expenses, recordedSettlements);
    const balancesBeforeSuggestions = { ...balances };
    const suggestions = suggestRepayments(members, balances);

    expect(suggestions).toEqual([
      { from: "b", to: "a", amount: 300 },
      { from: "c", to: "a", amount: 3_500 },
      { from: "d", to: "a", amount: 3_500 },
    ]);
    expect(suggestions.every(item => Number.isSafeInteger(item.amount) && item.amount > 0)).toBe(true);
    expect(balances).toEqual(balancesBeforeSuggestions);
    expect(recordedSettlements).toEqual([{ from: "b", to: "a", amount: 200 }]);

    const clearedBalances = { ...balances };
    for (const suggestion of suggestions) {
      clearedBalances[suggestion.from] += suggestion.amount;
      clearedBalances[suggestion.to] -= suggestion.amount;
    }
    expect(clearedBalances).toEqual({ a: 0, b: 0, c: 0, d: 0 });
    expect(Object.values(clearedBalances).reduce((sum, balance) => sum + balance, 0)).toBe(0);
  });

  it("produces no suggestions after a complete settlement", () => {
    const members = ["debtor", "creditor"];
    const expenses = [{
      paidBy: "creditor",
      amount: 10_001,
      shares: [{ userId: "debtor", amount: 5_000 }, { userId: "creditor", amount: 5_001 }],
    }];
    const settlements = [{ from: "debtor", to: "creditor", amount: 5_000 }];
    const balances = calculateBalances(members, expenses, settlements);

    expect(balances).toEqual({ debtor: 0, creditor: 0 });
    expect(suggestRepayments(members, balances)).toEqual([]);
  });
});
