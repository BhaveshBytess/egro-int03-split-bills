export type Member = { id: string; name: string };
export type Share = { userId: string; amount: number };

export function splitEvenly(amount: number, memberIds: string[]): Share[] {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("Amount must be a non-negative integer number of paise.");
  if (memberIds.length === 0 || new Set(memberIds).size !== memberIds.length) throw new Error("Members must be a non-empty unique list.");
  const base = Math.floor(amount / memberIds.length);
  const remainder = amount % memberIds.length;
  return memberIds.map((userId, index) => ({ userId, amount: base + (index < remainder ? 1 : 0) }));
}

export function calculateBalances(memberIds: string[], expenses: Array<{ paidBy: string; amount: number; shares: Share[] }>): Record<string, number> {
  const balances = Object.fromEntries(memberIds.map(id => [id, 0])) as Record<string, number>;
  for (const expense of expenses) {
    if (!(expense.paidBy in balances)) throw new Error("Payer is not a group member.");
    balances[expense.paidBy] += expense.amount;
    for (const share of expense.shares) {
      if (!(share.userId in balances)) throw new Error("Share recipient is not a group member.");
      balances[share.userId] -= share.amount;
    }
  }
  if (Object.values(balances).reduce((sum, value) => sum + value, 0) !== 0) throw new Error("Balance conservation invariant violated.");
  return balances;
}
