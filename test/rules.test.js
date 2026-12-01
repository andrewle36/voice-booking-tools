import { test } from "node:test";
import assert from "node:assert/strict";
import { slotsFor, shopToUtc, to24, speakableRanges, heardVin, heardEmail, freeSlots, inWindow, hoursOn } from "../src/rules.js";
import { SHOP } from "../src/shop.js";
import { NOW } from "./helpers.js";

test("weekday: every 5 minutes, last time 15 minutes before close", () => {
  const s = slotsFor(SHOP, "2026-12-08"); // Tuesday 8:00 to 18:00
  assert.equal(s[0], "08:00");
  assert.equal(s.at(-1), "17:45");
  assert.equal(s.length, (17 * 60 + 45 - 8 * 60) / 5 + 1);
});

test("Saturday has its own hours, Sunday is closed", () => {
  assert.equal(slotsFor(SHOP, "2026-12-12").at(-1), "15:45");
  assert.deepEqual(slotsFor(SHOP, "2026-12-13"), []);
});

test("holidays: a closed date has no times, a special-hours date overrides the weekday", () => {
  assert.equal(hoursOn(SHOP, "2026-12-25"), null);
  assert.deepEqual(slotsFor(SHOP, "2026-12-25"), []);
  assert.equal(slotsFor(SHOP, "2026-12-24").at(-1), "11:45"); // Christmas Eve closes at noon
});

test("not-a-date input gives no times instead of throwing", () => {
  for (const d of ["tomorrow", "2026-02-30", "", null]) assert.deepEqual(slotsFor(SHOP, d), []);
});

test("shop time to UTC is right on both daylight saving switch days", () => {
  assert.equal(shopToUtc("2026-12-08", "09:00", SHOP.tz).toISOString(), "2026-12-08T17:00:00.000Z"); // PST
  assert.equal(shopToUtc("2026-07-08", "09:00", SHOP.tz).toISOString(), "2026-07-08T16:00:00.000Z"); // PDT
  assert.equal(shopToUtc("2026-03-08", "09:00", SHOP.tz).toISOString(), "2026-03-08T16:00:00.000Z"); // spring forward day
  assert.equal(shopToUtc("2026-11-01", "09:00", SHOP.tz).toISOString(), "2026-11-01T17:00:00.000Z"); // fall back day
});

test("booking window: today through 60 days out", () => {
  assert.equal(inWindow(SHOP, "2026-12-07", NOW), true);
  assert.equal(inWindow(SHOP, "2026-12-06", NOW), false);
  assert.equal(inWindow(SHOP, "2027-02-05", NOW), true);
  assert.equal(inWindow(SHOP, "2027-02-06", NOW), false);
});

test("spoken times become HH:MM", () => {
  const cases = { "9:30 AM": "09:30", "930pm": "21:30", "2 p.m.": "14:00", "12 pm": "12:00", "12:15 am": "00:15", "14:05": "14:05", "13 pm": "", "nine": "", "": "" };
  for (const [said, want] of Object.entries(cases)) assert.equal(to24(said), want, said);
});

test("5-minute times are read as short ranges", () => {
  assert.equal(speakableRanges(["09:00", "09:05", "09:10", "11:15", "14:00", "14:05"]), "9:00 AM to 9:10 AM, 11:15 AM, 2:00 PM to 2:05 PM");
  assert.equal(speakableRanges(["09:00", "10:00", "11:00", "12:00", "13:00"], 2), "9:00 AM, 10:00 AM");
});

test("VIN heard on a call: I/O/Q fixed, wrong length rejected but kept", () => {
  assert.equal(heardVin("1hgcm 82633 a004352").vin, "1HGCM82633A004352");
  assert.equal(heardVin("IHGCM82633AOO4352").vin, "1HGCM82633A004352");
  assert.deepEqual(heardVin("1HGCM826"), { vin: "", heard: "1HGCM826" });
});

test("email heard on a call", () => {
  assert.equal(heardEmail("jane at example dot com"), "jane@example.com");
  assert.equal(heardEmail("Jane.Doe@Example.com"), "jane.doe@example.com");
  assert.equal(heardEmail("jane at example"), "");
});

test("capacity: 2 normal jobs per time, long jobs alone and 30 minutes apart", () => {
  const day = "2026-12-08", at = (t) => shopToUtc(day, t, SHOP.tz).getTime(), slots = ["09:00", "09:15", "09:30", "10:00"];
  const taken = [{ at: at("09:00"), long: false }, { at: at("09:00"), long: false }, { at: at("10:00"), long: true }];
  assert.deepEqual(freeSlots(SHOP, day, slots, taken, NOW, false), ["09:15", "09:30"]); // 9:00 full, 10:00 has a long job
  assert.deepEqual(freeSlots(SHOP, day, slots, taken, NOW, true), ["09:15", "09:30"]); // 9:30 is exactly 30 min away: allowed
  assert.deepEqual(freeSlots(SHOP, day, ["09:35", "09:45"], taken, NOW, true), []); // closer than 30 min to the 10:00 long job
});

test("nothing inside the next 30 minutes", () => {
  assert.deepEqual(freeSlots(SHOP, "2026-12-07", ["07:15", "07:30", "07:35"], [], NOW, false), ["07:30", "07:35"]);
});
