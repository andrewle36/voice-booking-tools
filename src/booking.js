// Reading open times and booking, on any D1-style database (prepare().bind().all()/first()/run()).
// The booking is ONE conditional INSERT, so two callers can't both take the last spot, even at the same millisecond.
import { slotsFor, freeSlots, inWindow, shopToUtc, addDays, normPhone } from "./rules.js";

export const SCHEMA = `CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  starts_at INTEGER NOT NULL,            -- UTC ms
  long INTEGER NOT NULL DEFAULT 0,       -- 1 = needs a time to itself
  service TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  vehicle TEXT,
  vin TEXT,
  notes TEXT,
  source TEXT NOT NULL,                  -- 'phone' | 'web'
  status TEXT NOT NULL DEFAULT 'booked', -- 'booked' | 'cancelled'
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS appts_by_time ON appointments (starts_at);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, phone TEXT NOT NULL, reason TEXT, call_id TEXT, created_at INTEGER NOT NULL
);`;

const HOLDS = "status = 'booked'"; // a cancelled booking frees its time

export class BookingError extends Error {}

export async function openTimes(db, shop, day, now, long = false) {
  if (!inWindow(shop, day, now)) return [];
  const slots = slotsFor(shop, day);
  if (!slots.length) return [];
  const from = shopToUtc(day, "00:00", shop.tz).getTime(), to = shopToUtc(addDays(day, 1), "00:00", shop.tz).getTime();
  const { results } = await db.prepare(`SELECT starts_at, long FROM appointments WHERE starts_at >= ? AND starts_at < ? AND ${HOLDS}`).bind(from, to).all();
  return freeSlots(shop, day, slots, results.map((r) => ({ at: r.starts_at, long: Boolean(r.long) })), now, long);
}

/** Validate, then book with one atomic statement. Throws BookingError with a sentence the agent can say. */
export async function book(db, shop, b, now) {
  const service = shop.services[b.service];
  const missing = [];
  if (!b.name?.trim()) missing.push("name");
  const phone = normPhone(b.phone);
  if (!phone) missing.push("a 10-digit phone number");
  if (!service) missing.push(`service (one of: ${Object.keys(shop.services).join(", ")})`);
  if (!b.day || !b.time) missing.push("day and time");
  if (missing.length) throw new BookingError(`Missing: ${missing.join(", ")}.`);

  if (!inWindow(shop, b.day, now) || !slotsFor(shop, b.day).includes(b.time)) throw new BookingError("That time isn't one the shop offers.");
  const at = shopToUtc(b.day, b.time, shop.tz).getTime();
  if (at < now.getTime() + 30 * 60e3) throw new BookingError("That time is too soon.");

  const long = service.long ? 1 : 0, gap = shop.longGapMs;
  // The same rules as freeSlots(), checked again inside the INSERT so a race can't break them.
  const rule = long
    ? `NOT EXISTS (SELECT 1 FROM appointments WHERE starts_at = ? AND ${HOLDS})
       AND NOT EXISTS (SELECT 1 FROM appointments WHERE long = 1 AND starts_at > ? AND starts_at < ? AND ${HOLDS})`
    : `(SELECT COUNT(*) FROM appointments WHERE starts_at = ? AND ${HOLDS}) < ${Number(shop.perSlot)}
       AND NOT EXISTS (SELECT 1 FROM appointments WHERE long = 1 AND starts_at = ? AND ${HOLDS})`;
  const ruleArgs = long ? [at, at - gap, at + gap] : [at, at];
  // One caller can't hold the same time twice (a retried tool call must not double-book).
  const notDup = `NOT EXISTS (SELECT 1 FROM appointments WHERE starts_at = ? AND phone = ? AND ${HOLDS})`;

  const row = await db.prepare(
    `INSERT INTO appointments (starts_at, long, service, name, phone, email, vehicle, vin, notes, source, created_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${rule} AND ${notDup} RETURNING id`,
  ).bind(at, long, b.service, b.name.trim().slice(0, 80), phone, b.email || null, b.vehicle || null, b.vin || null, b.notes || null, b.source ?? "phone", now.getTime(), ...ruleArgs, at, phone).first();

  if (!row) {
    // A retried tool call (the model or network repeated it): hand back the booking the caller already has.
    const mine = await db.prepare(`SELECT id FROM appointments WHERE starts_at = ? AND phone = ? AND ${HOLDS}`).bind(at, phone).first();
    if (mine) return { id: mine.id, at, already: true };
  }
  if (!row) throw new BookingError(long ? "That time is taken or too close to another long job." : "Someone just took that time.");
  return { id: row.id, at };
}
