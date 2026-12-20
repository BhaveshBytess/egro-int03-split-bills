import { afterEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { app } from "./index.js";

describe("Split Bills API", () => {
  afterEach(() => vi.useRealTimers());
  it("enforces auth, membership, input rules and conserves paise", async () => {
    const fail = await request(app).post("/api/auth/login").send({ userId: "user-ava", password: "wrong" });
    expect(fail.status).toBe(401);
    const login = await request(app).post("/api/auth/login").send({ userId: "user-ava", password: "ava-demo-2026" });
    expect(login.status).toBe(200);
    const token = login.body.token as string;
    const benLogin = await request(app).post("/api/auth/login").send({ userId: "user-ben", password: "ben-demo-2026" });
    const benToken = benLogin.body.token as string;
    const chloeLogin = await request(app).post("/api/auth/login").send({ userId: "user-chloe", password: "chloe-demo-2026" });
    const chloeToken = chloeLogin.body.token as string;

    expect((await request(app).get("/api/users")).status).toBe(401);
    const malformed = await request(app).post("/api/auth/login").set("Content-Type", "application/json").send('{"userId":');
    expect(malformed.status).toBe(400);
    expect(malformed.body.message).toBe("Request body must contain valid JSON.");
    expect((await request(app).get("/api/groups").set("Authorization", "Bearer invalid")).status).toBe(401);
    for (const authorization of ["bearer", "Basic abc", `Bearer ${token} trailing`, `Bearer  ${token}  extra`]) {
      expect((await request(app).get("/api/users").set("Authorization", authorization)).status).toBe(401);
    }
    expect((await request(app).get("/api/users").set("Authorization", `Bearer ${token}`)).body).toHaveLength(3);
    expect((await request(app).post("/api/groups").set("Authorization", `Bearer ${token}`).send({ name: "x", memberIds: ["user-ava"] })).status).toBe(400);
    expect((await request(app).post("/api/groups").set("Authorization", `Bearer ${token}`).send({ name: "x", memberIds: ["user-ben", "user-ben"] })).status).toBe(400);
    expect((await request(app).post("/api/groups").set("Authorization", `Bearer ${token}`).send({ name: "x", memberIds: ["missing"] })).status).toBe(400);

    const created = await request(app).post("/api/groups").set("Authorization", `Bearer ${token}`).send({ name: "API test group", memberIds: ["user-ben"] });
    expect(created.status).toBe(201);
    const groupId = created.body.id as string;
    expect(created.body.members.map((m: { id: string }) => m.id)).toEqual(["user-ava", "user-ben"]);
    expect((await request(app).get("/api/groups").set("Authorization", `Bearer ${chloeToken}`)).body.some((g: { id: string }) => g.id === groupId)).toBe(false);
    expect((await request(app).get(`/api/groups/${groupId}`).set("Authorization", `Bearer ${chloeToken}`)).status).toBe(403);
    expect((await request(app).post(`/api/groups/${groupId}/expenses`).set("Authorization", `Bearer ${chloeToken}`).send({ description: "No", amount: 100, paidBy: "user-ava" })).status).toBe(403);

    const expenseUrl = `/api/groups/${groupId}/expenses`;
    const auth = `Bearer ${token}`;
    for (const amount of [1, 99, 0, -1, 1.5, "100", null]) {
      expect((await request(app).post(expenseUrl).set("Authorization", auth).send({ description: "bad", amount, paidBy: "user-ava" })).status).toBe(400);
    }
    for (const body of [{ description: "missing", paidBy: "user-ava" }, { description: "null", amount: null, paidBy: "user-ava" }]) {
      expect((await request(app).post(expenseUrl).set("Authorization", auth).send(body)).status).toBe(400);
    }
    expect((await request(app).post(expenseUrl).set("Authorization", auth).send({ description: "bad payer", amount: 100, paidBy: "user-chloe" })).status).toBe(400);
    const boundaryStatuses: Array<[number, number]> = [];
    for (const amount of [100, 10_000_001, 100_001, 10_000_000]) {
      const response = await request(app).post(expenseUrl).set("Authorization", auth).send({ description: `Boundary ${amount}`, amount, paidBy: "user-ava" });
      boundaryStatuses.push([amount, response.status]);
    }
    expect(boundaryStatuses).toEqual([[100, 201], [10_000_001, 400], [100_001, 201], [10_000_000, 201]]);
    const first = await request(app).post(expenseUrl).set("Authorization", auth).send({ description: "Dinner", amount: 10_000, paidBy: "user-ava" });
    const second = await request(app).post(expenseUrl).set("Authorization", `Bearer ${benToken}`).send({ description: "Taxi", amount: 501, paidBy: "user-ben" });
    expect(first.body.shares.map((s: { amount: number }) => s.amount)).toEqual([5000, 5000]);
    expect(second.body.shares.map((s: { amount: number }) => s.amount)).toEqual([251, 250]);
    for (const e of [first.body, second.body]) expect(e.shares.reduce((n: number, s: { amount: number }) => n + s.amount, 0)).toBe(e.amount);

    const details = await request(app).get(`/api/groups/${groupId}`).set("Authorization", auth);
    expect(details.status).toBe(200);
    expect(details.body.expenses[0].id).toBe(second.body.id);
    expect(details.body.members.reduce((sum: number, m: { balance: number }) => sum + m.balance, 0)).toBe(0);
    expect(details.body.members.map((m: { balance: number }) => m.balance)).toEqual([5_054_799, -5_054_799]);
  });

  it("orders same-millisecond expenses newest first", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-02T03:04:05.000Z"));
    const login = await request(app).post("/api/auth/login").send({ userId: "user-ava", password: "ava-demo-2026" });
    const token = login.body.token as string;
    const group = await request(app).post("/api/groups").set("Authorization", `Bearer ${token}`).send({ name: "Frozen clock", memberIds: ["user-ben"] });
    const expenseUrl = `/api/groups/${group.body.id}/expenses`;
    const first = await request(app).post(expenseUrl).set("Authorization", `Bearer ${token}`).send({ description: "First", amount: 100, paidBy: "user-ava" });
    const second = await request(app).post(expenseUrl).set("Authorization", `Bearer ${token}`).send({ description: "Second", amount: 101, paidBy: "user-ava" });
    expect(first.body.createdAt).toBe(second.body.createdAt);
    const details = await request(app).get(`/api/groups/${group.body.id}`).set("Authorization", `Bearer ${token}`);
    expect(details.body.expenses.map((expense: { id: string }) => expense.id)).toEqual([second.body.id, first.body.id]);
  });

  it("records only valid partial settlements and closes the outstanding balance", async () => {
    const login = await request(app).post("/api/auth/login").send({ userId: "user-ava", password: "ava-demo-2026" });
    const token = login.body.token as string;
    const benLogin = await request(app).post("/api/auth/login").send({ userId: "user-ben", password: "ben-demo-2026" });
    const benToken = benLogin.body.token as string;
    const chloeLogin = await request(app).post("/api/auth/login").send({ userId: "user-chloe", password: "chloe-demo-2026" });
    const chloeToken = chloeLogin.body.token as string;
    const group = await request(app).post("/api/groups").set("Authorization", `Bearer ${token}`).send({ name: "Settlement test", memberIds: ["user-ben"] });
    const groupId = group.body.id as string;
    const url = `/api/groups/${groupId}/settlements`;
    const body = { from: "user-ben", to: "user-ava", amount: 3000 };
    expect((await request(app).post(url).send(body)).status).toBe(401);
    expect((await request(app).post(url).set("Authorization", `Bearer ${chloeToken}`).send(body)).status).toBe(403);
    const expense = await request(app).post(`/api/groups/${groupId}/expenses`).set("Authorization", `Bearer ${token}`).send({ description: "Meal", amount: 10000, paidBy: "user-ava" });
    expect(expense.status).toBe(201);
    const auth = `Bearer ${token}`;
    for (const invalid of [0, -1, 1.5, "100", null, Number.MAX_SAFE_INTEGER + 1]) {
      expect((await request(app).post(url).set("Authorization", auth).send({ ...body, amount: invalid })).status).toBe(400);
    }
    expect((await request(app).post(url).set("Authorization", auth).send({ from: body.from, to: body.to })).status).toBe(400);
    for (const parties of [{ from: "user-ava", to: "user-ava" }, { from: "user-chloe", to: "user-ava" }, { from: "user-ben", to: "user-chloe" }]) {
      expect((await request(app).post(url).set("Authorization", auth).send({ ...body, ...parties })).status).toBe(400);
    }
    expect((await request(app).post(url).set("Authorization", auth).send({ ...body, amount: 5001 })).status).toBe(400);
    const partial = await request(app).post(url).set("Authorization", auth).send(body);
    expect(partial.status).toBe(201);
    let details = await request(app).get(`/api/groups/${groupId}`).set("Authorization", auth);
    expect(details.body.members.map((m: { balance: number }) => m.balance)).toEqual([2000, -2000]);
    expect(details.body.suggestions).toEqual([{ from: "user-ben", to: "user-ava", amount: 2000 }]);
    expect((await request(app).post(url).set("Authorization", `Bearer ${benToken}`).send({ ...body, amount: 2001 })).status).toBe(400);
    const complete = await request(app).post(url).set("Authorization", `Bearer ${benToken}`).send({ ...body, amount: 2000 });
    expect(complete.status).toBe(201);
    details = await request(app).get(`/api/groups/${groupId}`).set("Authorization", auth);
    expect(details.body.members.map((m: { balance: number }) => m.balance)).toEqual([0, 0]);
    expect(details.body.suggestions).toEqual([]);
    expect(details.body.settlements).toHaveLength(2);
    expect(details.body.settlements[0].id).toBe(complete.body.id);
    expect(details.body.expenses).toHaveLength(1);
  });
});
