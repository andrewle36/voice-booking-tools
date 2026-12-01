// Booking rules with no storage: shop hours, holidays, slot math, time zones, and cleaning up what speech-to-text hears.
// All pure functions, so they are easy to test and reusable by a web booking page too.

export const STEP_MIN = 5; // a time every 5 minutes
export const LAST_BEFORE_CLOSE_MIN = 15; // last time is 15 minutes before closing
export const LEAD_MS = 30 * 60e3; // can't book less than 30 minutes ahead
export const DAYS_AHEAD = 60;

export const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;
export const addDays = (day, n) => { const [y, m, d] = day.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
export const minutes = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

// ---- time zones: the shop's wall clock <-> UTC, correct across daylight saving changes
function offsetMs(date, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(date).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(date.getTime() / 1000) * 1000;
}
export function shopToUtc(day, time, tz) {
  const [y, m, d] = day.split("-").map(Number), [h, i] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, i);
  // Two passes: the first offset can be wrong on the night the clocks change.
  return new Date(guess - offsetMs(new Date(guess - offsetMs(new Date(guess), tz)), tz));
}
export const shopDay = (now, tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

// ---- hours
/** Hours on a day: a date key (holiday or special hours) wins over the weekday. Null = closed. */
export function hoursOn(shop, day) {
  if (!isDay(day) || shop.closed.includes(day)) return null;
  return shop.hours[day] ?? shop.hours[new Date(`${day}T12:00:00Z`).getUTCDay()] ?? null;
}
export function slotsFor(shop, day) {
  const h = hoursOn(shop, day);
  if (!h) return [];
  const out = [];
  for (let t = h[0]; t <= h[1] - LAST_BEFORE_CLOSE_MIN; t += STEP_MIN) out.push(hhmm(t));
  return out;
}
export function inWindow(shop, day, now) {
  const today = shopDay(now, shop.tz);
  return isDay(day) && day >= today && day <= addDays(today, DAYS_AHEAD);
}

// ---- capacity
/**
 * Which slots are still free.
 * Normal jobs: up to `perSlot` at the same time, never sharing with a long job.
 * Long jobs: a time to themselves, and at least `longGapMs` from any other long job.
 * @param {{at: number, long: boolean}[]} taken  bookings that day (UTC ms)
 */
export function freeSlots(shop, day, slots, taken, now, long) {
  const count = new Map(), longAt = [];
  for (const b of taken) { count.set(b.at, (count.get(b.at) ?? 0) + 1); if (b.long) longAt.push(b.at); }
  return slots.filter((t) => {
    const at = shopToUtc(day, t, shop.tz).getTime();
    if (at < now.getTime() + LEAD_MS) return false;
    const n = count.get(at) ?? 0;
    if (long) return n === 0 && longAt.every((o) => Math.abs(o - at) >= shop.longGapMs);
    return n < shop.perSlot && !longAt.includes(at);
  });
}

// ---- what the voice model hears and says
/** "9:30 AM", "930pm", "2 p.m." or "14:05" -> "HH:MM". Returns "" when it can't tell. */
export function to24(spoken) {
  const s = String(spoken ?? "").trim();
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) return s;
  const m = /^(\d{1,2})(?::?(\d{2}))?\s*([ap])\.?\s*m?\.?$/i.exec(s);
  if (!m || +m[1] < 1 || +m[1] > 12 || (m[2] && +m[2] > 59)) return "";
  const h = (+m[1] % 12) + (/p/i.test(m[3]) ? 12 : 0);
  return `${String(h).padStart(2, "0")}:${m[2] ?? "00"}`;
}
export const t12 = (t) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
export const sayDay = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" });

/** 5-minute times read one by one are unbearable on a call. Group them: "9:00 AM to 9:40 AM, 11:15 AM". */
export function speakableRanges(times, max = 4) {
  const out = [];
  let a = null, b = null;
  for (const t of times) {
    if (b && minutes(t) - minutes(b) === STEP_MIN) { b = t; continue; }
    if (a) out.push([a, b]);
    a = b = t;
  }
  if (a) out.push([a, b]);
  return out.slice(0, max).map(([x, y]) => (x === y ? t12(x) : `${t12(x)} to ${t12(y)}`)).join(", ");
}

/** VINs never contain I, O or Q, so speech that heard them meant 1, 0, 0. Anything not 17 characters is not a VIN. */
export function heardVin(raw) {
  const heard = String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/I/g, "1").replace(/[OQ]/g, "0");
  return { vin: heard.length === 17 ? heard : "", heard };
}
/** Spoken emails come back as "jane at example dot com" or with spaces. Keep it only if it looks real. */
export function heardEmail(raw) {
  const e = String(raw ?? "").trim().toLowerCase().replace(/\s+at\s+/g, "@").replace(/\s+dot\s+/g, ".").replace(/\s+/g, "");
  return /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e) && e.length <= 120 ? e : "";
}
export const normPhone = (v) => { const d = String(v ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); return d.length === 10 ? d : null; };
