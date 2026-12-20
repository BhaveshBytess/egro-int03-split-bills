export type Member = { id: string; name: string };
export type Share = { userId: string; amount: number };

export function splitEvenly(amount: number, memberIds: string[]): Share[] {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("Amount must be a non-negative integer number of paise.");
  if (memberIds.length === 0 || new Set(memberIds).size !== memberIds.length) throw new Error("Members must be a non-empty unique list.");
  const base = Math.floor(amount / memberIds.length);
  const remainder = amount % memberIds.length;
  return memberIds.map((userId, index) => ({ userId, amount: base + (index < remainder ? 1 : 0) }));
}

export type Settlement = { from: string; to: string; amount: number };

export function calculateBalances(memberIds: string[], expenses: Array<{ paidBy: string; amount: number; shares: Share[] }>, settlements: Settlement[] = []): Record<string, number> {
  const balances = Object.fromEntries(memberIds.map(id => [id, 0])) as Record<string, number>;
  for (const expense of expenses) {
    if (!(expense.paidBy in balances)) throw new Error("Payer is not a group member.");
    balances[expense.paidBy] += expense.amount;
    for (const share of expense.shares) {
      if (!(share.userId in balances)) throw new Error("Share recipient is not a group member.");
      balances[share.userId] -= share.amount;
    }
  }
  for (const settlement of settlements) {
    if (!(settlement.from in balances) || !(settlement.to in balances) || settlement.from === settlement.to) throw new Error("Settlement parties must be distinct group members.");
    if (!Number.isSafeInteger(settlement.amount) || settlement.amount <= 0) throw new Error("Settlement amount must be a positive integer number of paise.");
    balances[settlement.from] += settlement.amount;
    balances[settlement.to] -= settlement.amount;
  }
  if (Object.values(balances).reduce((sum, value) => sum + value, 0) !== 0) throw new Error("Balance conservation invariant violated.");
  return balances;
}

export function suggestRepayments(memberIds: string[], balances: Record<string, number>): Settlement[] {
  const debtors = memberIds.filter(id => (balances[id] ?? 0) < 0).map(id => ({ id, remaining: -(balances[id] ?? 0) }));
  const creditors = memberIds.filter(id => (balances[id] ?? 0) > 0).map(id => ({ id, remaining: balances[id] ?? 0 }));
  const suggestions: Settlement[] = [];
  let debtor = 0;
  let creditor = 0;
  while (debtor < debtors.length && creditor < creditors.length) {
    const amount = Math.min(debtors[debtor].remaining, creditors[creditor].remaining);
    suggestions.push({ from: debtors[debtor].id, to: creditors[creditor].id, amount });
    debtors[debtor].remaining -= amount;
    creditors[creditor].remaining -= amount;
    if (debtors[debtor].remaining === 0) debtor++;
    if (creditors[creditor].remaining === 0) creditor++;
  }
  return suggestions;
}
