import express, { type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import jwt from "jsonwebtoken";
import { randomBytes, randomUUID } from "node:crypto";
import { calculateBalances, splitEvenly, suggestRepayments, type Settlement, type Share } from "./domain.js";

const app = express();
app.use(cors());
app.use(express.json());
const configuredSecret = process.env.JWT_SECRET;
if (process.env.NODE_ENV === "production" && (!configuredSecret || Buffer.byteLength(configuredSecret) < 32)) {
  throw new Error("Production requires JWT_SECRET with at least 32 bytes.");
}
const JWT_SECRET = configuredSecret ?? randomBytes(32).toString("hex");
if (!configuredSecret && process.env.NODE_ENV !== "production") {
  console.warn("JWT_SECRET is unset; using a random process-local secret for development/test only.");
}
const users = [
  { id: "user-ava", name: "Ava Patel", password: "ava-demo-2026" },
  { id: "user-ben", name: "Ben Carter", password: "ben-demo-2026" },
  { id: "user-chloe", name: "Chloe Nguyen", password: "chloe-demo-2026" },
];
type Expense = { id: string; description: string; amount: number; paidBy: string; createdAt: string; shares: Share[]; sequence: number };
type RecordedSettlement = Settlement & { id: string; createdAt: string; sequence: number };
type Group = { id: string; name: string; memberIds: string[]; expenses: Expense[]; settlements: RecordedSettlement[]; nextExpenseSequence: number; nextSettlementSequence: number };
const groups: Group[] = [];
type AuthRequest = Request & { userId?: string };
const publicUser = ({ id, name }: (typeof users)[number]) => ({ id, name });
const auth = (req: AuthRequest, res: Response, next: NextFunction) => {
  const authorization = req.header("authorization");
  const match = authorization?.match(/^Bearer\s+(\S+)$/i);
  if (!match) return res.status(401).json({ message: "Authentication required." });
  try {
    const payload = jwt.verify(match[1], JWT_SECRET) as jwt.JwtPayload;
    if (typeof payload.sub !== "string" || !users.some(user => user.id === payload.sub)) {
      return res.status(401).json({ message: "Invalid or expired token." });
    }
    req.userId = payload.sub;
    next();
  }
  catch { return res.status(401).json({ message: "Invalid or expired token." }); }
};
const groupMembers = (group: Group) => group.memberIds.map(id => users.find(u => u.id === id)!).map(publicUser);
const groupSummary = (group: Group) => ({ id: group.id, name: group.name, members: groupMembers(group), createdAt: group.expenses[0]?.createdAt ?? null });
const belongs = (group: Group, id: string) => group.memberIds.includes(id);

app.post("/api/auth/login", (req, res) => {
  const { userId, password } = req.body ?? {};
  const user = users.find(item => item.id === userId && item.password === password);
  if (!user) return res.status(401).json({ message: "Invalid user ID or password." });
  const token = jwt.sign({}, JWT_SECRET, { subject: user.id, expiresIn: "8h" });
  return res.json({ token, user: publicUser(user) });
});
app.get("/api/users", auth, (_req, res) => res.json(users.map(publicUser)));

app.post("/api/groups", auth, (req: AuthRequest, res) => {
  const { name, memberIds } = req.body ?? {};
  if (typeof name !== "string" || !name.trim()) return res.status(400).json({ message: "Group name is required." });
  if (!Array.isArray(memberIds) || memberIds.some((id: unknown) => typeof id !== "string")) return res.status(400).json({ message: "memberIds must be an array of user IDs." });
  if (new Set(memberIds).size !== memberIds.length) return res.status(400).json({ message: "Duplicate member IDs are not allowed." });
  if (memberIds.some((id: string) => !users.some(u => u.id === id))) return res.status(400).json({ message: "One or more member IDs are invalid." });
  const allMembers = [...new Set([req.userId!, ...memberIds])];
  if (allMembers.length < 2) return res.status(400).json({ message: "A group must have at least two unique members, including you." });
  const group: Group = { id: randomUUID(), name: name.trim(), memberIds: allMembers, expenses: [], settlements: [], nextExpenseSequence: 0, nextSettlementSequence: 0 };
  groups.push(group);
  return res.status(201).json(groupSummary(group));
});
app.get("/api/groups", auth, (req: AuthRequest, res) => res.json(groups.filter(g => belongs(g, req.userId!)).map(groupSummary)));
app.get("/api/groups/:id", auth, (req: AuthRequest, res) => {
  const group = groups.find(g => g.id === req.params.id);
  if (!group) return res.status(404).json({ message: "Group not found." });
  if (!belongs(group, req.userId!)) return res.status(403).json({ message: "You are not a member of this group." });
  const balances = calculateBalances(group.memberIds, group.expenses, group.settlements);
  return res.json({ id: group.id, name: group.name, members: groupMembers(group).map(m => ({ ...m, balance: balances[m.id] })), expenses: [...group.expenses].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.sequence - a.sequence).map(({ sequence: _sequence, ...expense }) => expense), settlements: [...group.settlements].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.sequence - a.sequence).map(({ sequence: _sequence, ...settlement }) => settlement), suggestions: suggestRepayments(group.memberIds, balances) });
});
app.post("/api/groups/:id/settlements", auth, (req: AuthRequest, res) => {
  const group = groups.find(g => g.id === req.params.id);
  if (!group) return res.status(404).json({ message: "Group not found." });
  if (!belongs(group, req.userId!)) return res.status(403).json({ message: "You are not a member of this group." });
  const { from, to, amount } = req.body ?? {};
  if (typeof from !== "string" || typeof to !== "string" || !belongs(group, from) || !belongs(group, to) || from === to) return res.status(400).json({ message: "Settlement parties must be distinct group members." });
  if (!Number.isSafeInteger(amount) || amount <= 0) return res.status(400).json({ message: "Amount must be a positive integer number of paise." });
  const balances = calculateBalances(group.memberIds, group.expenses, group.settlements);
  if (balances[from] >= 0 || balances[to] <= 0 || amount > -balances[from] || amount > balances[to]) return res.status(400).json({ message: "Settlement cannot exceed the existing debt and credit between these members." });
  const settlement: RecordedSettlement = { id: randomUUID(), from, to, amount, createdAt: new Date().toISOString(), sequence: group.nextSettlementSequence++ };
  group.settlements.push(settlement);
  const { sequence: _sequence, ...response } = settlement;
  return res.status(201).json(response);
});
app.post("/api/groups/:id/expenses", auth, (req: AuthRequest, res) => {
  const group = groups.find(g => g.id === req.params.id);
  if (!group) return res.status(404).json({ message: "Group not found." });
  if (!belongs(group, req.userId!)) return res.status(403).json({ message: "You are not a member of this group." });
  const { description, amount, paidBy } = req.body ?? {};
  if (typeof description !== "string" || !description.trim()) return res.status(400).json({ message: "Expense description is required." });
  if (!Number.isSafeInteger(amount) || amount < 100 || amount > 10_000_000) return res.status(400).json({ message: "Amount must be an integer number of paise from 100 to 10000000." });
  if (typeof paidBy !== "string" || !belongs(group, paidBy)) return res.status(400).json({ message: "Payer must be a member of this group." });
  const expense: Expense = { id: randomUUID(), description: description.trim(), amount, paidBy, createdAt: new Date().toISOString(), shares: splitEvenly(amount, group.memberIds), sequence: group.nextExpenseSequence++ };
  if (expense.shares.reduce((sum, share) => sum + share.amount, 0) !== amount) return res.status(500).json({ message: "Expense split invariant failed." });
  group.expenses.push(expense);
  const { sequence: _sequence, ...response } = expense;
  return res.status(201).json(response);
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const parseError = err as { status?: number; type?: string; message?: string };
  if (parseError?.status === 400 && parseError.type === "entity.parse.failed") {
    return res.status(400).json({ message: "Request body must contain valid JSON." });
  }
  console.error(err);
  res.status(500).json({ message: "Unexpected server error." });
});
export { app };
if (process.env.NODE_ENV !== "test") {
  const port = Number(process.env.PORT ?? 3001);
  app.listen(port, () => console.log(`Split Bills API listening on http://localhost:${port}`));
}
