import { test } from "node:test";
import assert from "node:assert/strict";
import { openTimes, book, BookingError } from "../src/booking.js";
import { SHOP } from "../src/shop.js";
import { testDb, NOW } from "./helpers.js";

const base = { name: "Jamie Rivera", phone: "(555) 010-1234", service: "inspection", day: "2026-12-08", time: "09:00" };

test("two normal jobs fit at one time; the third is refused with a sentence the agent can say", async () => {
  const db = testDb();
  await book(db, SHOP, base, NOW);
  await book(db, SHOP, { ...base, phone: "5550101235" }, NOW);
  await assert.rejects(book(db, SHOP, { ...base, phone: "5550101236" }, NOW), (e) => e instanceof BookingError && /just took/.test(e.message));
  assert.ok(!(await openTimes(db, SHOP, "2026-12-08", NOW)).includes("09:00"));
});

test("a long job needs the time to itself and 30 minutes from other long jobs", async () => {
  const db = testDb();
  await book(db, SHOP, { ...base, service: "diagnostic", time: "10:00" }, NOW);
  await assert.rejects(book(db, SHOP, { ...base, phone: "5550101235", service: "diagnostic", time: "10:20" }, NOW), /too close/);
  await book(db, SHOP, { ...base, phone: "5550101235", service: "diagnostic", time: "10:30" }, NOW);
  await assert.rejects(book(db, SHOP, { ...base, phone: "5550101236", time: "10:00" }, NOW), BookingError); // normal job can't share
  await assert.rejects(book(db, SHOP, { ...base, phone: "5550101237", service: "diagnostic", time: "09:00" }, NOW).then(() => book(db, SHOP, { ...base, phone: "5550101238", service: "diagnostic", time: "09:00" }, NOW)), BookingError);
});

test("a retried tool call returns the same booking instead of double-booking", async () => {
  const db = testDb();
  const a = await book(db, SHOP, base, NOW);
  const b = await book(db, SHOP, base, NOW);
  assert.equal(b.id, a.id);
  assert.equal(b.already, true);
  assert.equal(db.raw.prepare("SELECT COUNT(*) n FROM appointments").get().n, 1);
});

test("a cancelled booking frees its time", async () => {
  const db = testDb();
  await book(db, SHOP, base, NOW);
  await book(db, SHOP, { ...base, phone: "5550101235" }, NOW);
  db.raw.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = 1").run();
  assert.ok((await openTimes(db, SHOP, "2026-12-08", NOW)).includes("09:00"));
});

test("closed days, off-grid times and missing fields are refused before touching the table", async () => {
  const db = testDb();
  await assert.rejects(book(db, SHOP, { ...base, day: "2026-12-25" }, NOW), /isn't one the shop offers/);
  await assert.rejects(book(db, SHOP, { ...base, time: "09:03" }, NOW), /isn't one the shop offers/);
  await assert.rejects(book(db, SHOP, { ...base, time: "17:50" }, NOW), /isn't one the shop offers/);
  await assert.rejects(book(db, SHOP, { ...base, day: "2026-12-07", time: "08:00" }, new Date("2026-12-07T15:45:00Z")), /too soon/); // 7:45 AM now
  await assert.rejects(book(db, SHOP, { ...base, name: " ", phone: "123", service: "tune_up" }, NOW), (e) => /name/.test(e.message) && /phone/.test(e.message) && /service/.test(e.message));
  assert.equal(db.raw.prepare("SELECT COUNT(*) n FROM appointments").get().n, 0);
});

test("open times on a closed day or past the window are empty", async () => {
  const db = testDb();
  assert.deepEqual(await openTimes(db, SHOP, "2026-12-13", NOW), []);
  assert.deepEqual(await openTimes(db, SHOP, "2027-03-01", NOW), []);
});
