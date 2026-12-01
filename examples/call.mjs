// Plays one phone call against a running Worker, the way a voice agent would call the tools.
//   cp .dev.vars.example .dev.vars && npm run db:local && npx wrangler dev   (terminal 1)
//   node examples/call.mjs                                                  (terminal 2)
const BASE = process.env.HQ ?? "http://localhost:8787";
const TOKEN = process.env.TOOLS_TOKEN ?? "change-me-to-a-long-random-string-40-chars";
const tool = async (fn, args, call = { call_id: "demo-call", from_number: "+15550101234" }) => {
  const r = await fetch(`${BASE}/tools/${TOKEN}/${fn}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ args, call }) });
  return r.status === 200 ? (await r.json()).result : `HTTP ${r.status}`;
};
// Next Tuesday, in the shop's calendar.
const d = new Date(); d.setUTCDate(d.getUTCDate() + ((9 - d.getUTCDay()) % 7 || 7));
const day = d.toISOString().slice(0, 10);
let failed = 0;
const step = (who, text, ok = true) => { console.log(`${ok ? "  " : "✗ "}${who}: ${text}`); if (!ok) failed++; };

step("Caller", "Hi, can I come in Tuesday for an oil change?");
const times = await tool("times", { day, service: "oil_change" });
step("Tool  ", times, /Open on/.test(times));
step("Caller", "9:30 works. I'm Jamie.");
const booked = await tool("book", { name: "Jamie", service: "oil_change", day, time: "9:30 AM", vin: "1hgcm 82633 a004352" });
step("Tool  ", booked, /^Booked/.test(booked));
const again = await tool("book", { name: "Jamie", service: "oil_change", day, time: "9:30 AM" });
step("Tool  ", `(model repeats the call) ${again}`, /^Already booked/.test(again));
const bad = await tool("times", {}, undefined).then(() => fetch(`${BASE}/tools/${"x".repeat(42)}/times`, { method: "POST", body: "{}" }));
step("Check ", `wrong secret answers ${bad.status}`, bad.status === 404);
const msg = await tool("message", { name: "Jamie", reason: "Also wants a brake quote" });
step("Tool  ", msg, /Message saved/.test(msg));
console.log(failed ? `\n${failed} step(s) failed` : "\nwhole call worked end to end");
process.exit(failed ? 1 : 0);
