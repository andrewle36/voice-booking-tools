// Tool endpoints a voice agent calls mid-call (Retell, Vapi or any function-calling voice platform):
//   POST /tools/<TOOLS_TOKEN>/times    { args: { day?, service? } }
//   POST /tools/<TOOLS_TOKEN>/book     { args: { name, phone?, service, day, time, vehicle?, vin?, email? }, call: { call_id, from_number } }
//   POST /tools/<TOOLS_TOKEN>/message  { args: { name, phone?, reason }, call }
// Every reply is { result: "<sentence>" }: plain words the model can say or act on. A bad input never throws at the
// model; it gets told what to ask for next.
import { openTimes, book, BookingError } from "./booking.js";
import { isDay, addDays, shopDay, sayDay, speakableRanges, to24, t12, heardVin, heardEmail, normPhone } from "./rules.js";

const say = (result) => Response.json({ result });
const notFound = () => new Response("Not found", { status: 404 });

// Constant-time compare so the secret can't be guessed one character at a time.
function sameSecret(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** @param {{db, shop, token: string, now?: () => Date}} ctx */
export async function handleTool(request, path, ctx) {
  const [, , token, fn] = path.split("/");
  if (request.method !== "POST" || !sameSecret(token ?? "", ctx.token ?? "")) return notFound();
  const raw = await request.text();
  if (raw.length > 64 * 1024) return new Response("Too large", { status: 413 });
  let body;
  try { body = JSON.parse(raw); } catch { return new Response("Send JSON", { status: 400 }); }
  const a = body.args ?? body, call = body.call ?? {}, now = ctx.now?.() ?? new Date(), { db, shop } = ctx;
  const today = shopDay(now, shop.tz);

  if (fn === "times") {
    const long = Boolean(shop.services[a.service]?.long);
    const head = `Today is ${sayDay(today)}. `;
    const note = long ? " This job needs a time to itself." : "";
    if (isDay(a.day)) {
      const open = await openTimes(db, shop, a.day, now, long);
      if (open.length) return say(`${head}Open on ${sayDay(a.day)}: ${speakableRanges(open, 4)}.${note} Offer two or three specific times.`);
    }
    const out = [];
    for (let d = isDay(a.day) && a.day > today ? a.day : today, i = 0; i < 14 && out.length < 3; i++, d = addDays(d, 1)) {
      const open = await openTimes(db, shop, d, now, long);
      if (open.length) out.push(`${sayDay(d)}: ${speakableRanges(open, 2)}`);
    }
    return say(head + (a.day ? "Nothing open that day (closed or full). " : "") +
      (out.length ? `Next open times. ${out.join(". ")}.${note}` : "Nothing open in the next two weeks. Offer to take a message."));
  }

  if (fn === "book") {
    // Speech garbles VINs and emails. A bad one is kept in the notes for a person to check; it never blocks the booking.
    const v = heardVin(a.vin), email = heardEmail(a.email);
    const notes = [v.heard && !v.vin ? `VIN heard on the call, please check: ${v.heard}` : "", a.email && !email ? `Email heard on the call, please check: ${String(a.email).slice(0, 120)}` : ""].filter(Boolean).join(" ");
    const time = to24(a.time);
    try {
      const r = await book(db, shop, { name: a.name, phone: a.phone || call.from_number, service: a.service, day: a.day, time, vehicle: a.vehicle, vin: v.vin, email, notes, source: "phone" }, now);
      return say(`${r.already ? "Already booked" : "Booked"} for ${sayDay(a.day)} at ${t12(time)}. Tell the caller the day, time and address: ${shop.address}.`);
    } catch (e) {
      if (e instanceof BookingError) return say(`Not booked. ${e.message} Ask for what's missing, or call times again and offer others.`);
      throw e;
    }
  }

  if (fn === "message") {
    const phone = normPhone(a.phone) ?? normPhone(call.from_number);
    if (!phone) return say("Not saved: ask for a 10-digit callback number.");
    await db.prepare("INSERT INTO messages (name, phone, reason, call_id, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(String(a.name ?? "").slice(0, 80), phone, String(a.reason ?? "").slice(0, 500), String(call.call_id ?? "").slice(0, 80) || null, now.getTime()).run();
    return say("Message saved. Tell the caller the team will call them back.");
  }
  return notFound();
}
