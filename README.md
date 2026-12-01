# Voice Booking Tools

The booking backend behind an **AI phone agent** that answers a business line, finds an open time and books the caller, live, mid-call.

It's the tool layer a voice platform (Retell, Vapi, or any function-calling voice agent) calls while the caller is still on the line. It runs on Cloudflare Workers + D1.

This is a cleaned-up, standalone version of the system that answers overflow and after-hours calls for the auto service shops I run. The shop, hours and data here are examples.

```mermaid
sequenceDiagram
  participant C as Caller
  participant V as Voice agent (LLM)
  participant T as Booking tools (Worker + D1)
  C->>V: "Can I come in Tuesday for an oil change?"
  V->>T: POST /tools/<secret>/times {day, service}
  T-->>V: "Open on Tuesday, Dec 8: 8:00 AM to 5:45 PM. Offer two or three times."
  C->>V: "9:30 works. I'm Jamie."
  V->>T: POST /tools/<secret>/book {name, service, day, time: "9:30 AM"}
  T-->>V: "Booked for Tuesday, Dec 8 at 9:30 AM. Tell the caller the address."
```

## The hard parts it handles

| Problem on a real phone line | What the code does |
|---|---|
| Two callers grab the last spot at the same moment | The booking is **one conditional `INSERT … WHERE`** that re-checks capacity inside the statement. There's no read-then-write gap to race through. |
| The model repeats a tool call (retry, network blip) | The same caller at the same time gets their existing booking back as "Already booked", never a duplicate. |
| Some jobs take longer | Long jobs get a time to themselves and stay 30 minutes from other long jobs. Normal jobs share a time, 2 at once. |
| Holidays and special hours | A date key overrides the weekday (Christmas Eve closes at noon). Closed dates take no bookings. |
| Daylight saving time | Shop wall-clock → UTC uses a two-pass offset, tested on both switch days. |
| 5-minute slots are unreadable out loud | Times are grouped into speakable ranges: "8:00 AM to 9:40 AM, 11:15 AM". |
| The model says "9:30 AM", "930pm" or "2 p.m." | Normalised to `HH:MM`; anything ambiguous is refused, not guessed. |
| Speech-to-text garbles VINs and emails | VINs never contain I, O or Q, so those become 1, 0, 0. A VIN or email that still looks wrong goes into the notes for a person to check and **never blocks the booking**. |
| A tool error mid-call | Every reply is a sentence telling the model what to say or ask next. Even a server error returns "offer to take a message". |
| Strangers finding the endpoint | The tool URLs carry a long secret compared in constant time. A wrong secret looks like a missing page (404). |

## Run it

Needs Node 22.13+.

```bash
npm install
npm test                         # 26 tests, real SQL on node:sqlite, no Cloudflare account needed
cp .dev.vars.example .dev.vars
npm run db:local                 # create the tables in local D1
npx wrangler dev                 # tools on :8787
node examples/call.mjs           # plays a whole phone call against it
```

## Tools

| Tool | Args | Says back |
|---|---|---|
| `times` | `day?` (YYYY-MM-DD), `service?` | Today's date, then open ranges that day, or the next 3 open days |
| `book` | `name`, `service`, `day`, `time`, `phone?` (defaults to caller ID), `vehicle?`, `vin?`, `email?` | "Booked for …", "Already booked for …", or "Not booked. Missing: …" |
| `message` | `name`, `reason`, `phone?` | "Message saved." or asks for a callback number |

Point your voice platform's custom functions at `https://<your-worker>/tools/<TOOLS_TOKEN>/<tool>`. The shop's hours, services and capacity live in `src/shop.js`.

## Design notes

- **Rules are pure functions** (`src/rules.js`): no storage, so they're unit-tested directly and reusable by a web booking page, which then shows exactly the same times as the phone.
- **Storage is D1-shaped**, so the tests wrap `node:sqlite` and run the production SQL as is.
- **The tool answers are prompts.** They're written for the model to say aloud ("Offer two or three specific times"), which keeps the agent's system prompt short and the behaviour in code, where it can be tested.

## Lessons from the production version

- Listing every 5-minute slot made the agent read out dozens of times. Grouping them into ranges fixed the calls.
- Early versions rejected a booking when speech-to-text mangled the VIN. Keeping the booking and flagging the VIN for staff lost no customers.
- The agent's prompt went through 12 tested versions. The biggest wins came from moving rules out of the prompt and into these tools.

## Layout

```
src/rules.js     hours, holidays, capacity, time zones, speech cleanup (pure)
src/booking.js   open times + atomic booking on D1
src/tools.js     the three tool endpoints
src/shop.js      example shop config
src/worker.js    Cloudflare Worker entry
test/            26 tests (node:test + node:sqlite)
examples/        a full phone call played against the Worker
```

MIT licensed.
