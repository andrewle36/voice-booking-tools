import { test } from "node:test";
import assert from "node:assert/strict";
import { handleTool } from "../src/tools.js";
import { SHOP } from "../src/shop.js";
import { testDb, NOW } from "./helpers.js";

const TOKEN = "t".repeat(40);
const call = async (ctx, fn, body, token = TOKEN) => {
  const res = await handleTool(new Request(`https://x/tools/${token}/${fn}`, { method: "POST", body: JSON.stringify(body) }), `/tools/${token}/${fn}`, ctx);
  return { status: res.status, result: res.status === 200 ? (await res.json()).result : await res.text() };
};
const ctx = () => ({ db: testDb(), shop: SHOP, token: TOKEN, now: () => NOW });

test("wrong or missing secret looks like a page that doesn't exist", async () => {
  const c = ctx();
  assert.equal((await call(c, "times", {}, "x".repeat(40))).status, 404);
  assert.equal((await call(c, "nope", {})).status, 404);
});

test("times: says today's date and readable ranges", async () => {
  const r = await call(ctx(), "times", { args: { day: "2026-12-08" } });
  assert.match(r.result, /^Today is Monday, December 7\. Open on Tuesday, December 8: 8:00 AM to 5:45 PM\./);
});

test("times on a closed day suggests the next open days", async () => {
  const r = await call(ctx(), "times", { args: { day: "2026-12-13" } });
  assert.match(r.result, /Nothing open that day/);
  assert.match(r.result, /Monday, December 14/);
});

test("book: understands a spoken time and uses the caller's number", async () => {
  const c = ctx();
  const r = await call(c, "book", { args: { name: "Jamie", service: "oil_change", day: "2026-12-08", time: "9:30 AM" }, call: { from_number: "+15550101234" } });
  assert.match(r.result, /^Booked for Tuesday, December 8 at 9:30 AM/);
  assert.equal(c.db.raw.prepare("SELECT phone FROM appointments").get().phone, "5550101234");
});

test("book: a garbled VIN or email is kept for a person to check, never blocks the booking", async () => {
  const c = ctx();
  const r = await call(c, "book", { args: { name: "Jamie", phone: "5550101234", service: "inspection", day: "2026-12-08", time: "10:00", vin: "1HG CM8", email: "jamie at gmail" } });
  assert.match(r.result, /^Booked/);
  const row = c.db.raw.prepare("SELECT vin, email, notes FROM appointments").get();
  assert.equal(row.vin, null);
  assert.equal(row.email, null);
  assert.match(row.notes, /VIN heard on the call, please check: 1HGCM8/);
  assert.match(row.notes, /Email heard on the call/);
});

test("book: missing info comes back as what to ask for", async () => {
  const r = await call(ctx(), "book", { args: { service: "inspection", day: "2026-12-08", time: "10:00" } });
  assert.match(r.result, /^Not booked\. Missing: name, a 10-digit phone number\./);
});

test("message: saved with the caller's number, or asks for one", async () => {
  const c = ctx();
  assert.match((await call(c, "message", { args: { name: "Sam", reason: "Price for a truck" }, call: { from_number: "5550109999", call_id: "c1" } })).result, /Message saved/);
  assert.match((await call(c, "message", { args: { name: "Sam" } })).result, /ask for a 10-digit/);
  assert.equal(c.db.raw.prepare("SELECT COUNT(*) n FROM messages").get().n, 1);
});

test("bad JSON is a clean 400", async () => {
  const c = ctx();
  const res = await handleTool(new Request(`https://x/tools/${TOKEN}/times`, { method: "POST", body: "{nope" }), `/tools/${TOKEN}/times`, c);
  assert.equal(res.status, 400);
});
