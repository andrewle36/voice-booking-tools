// A D1-shaped wrapper over node:sqlite, so tests run the exact SQL the Worker runs, with no Cloudflare account.
import { DatabaseSync } from "node:sqlite";
import { SCHEMA } from "../src/booking.js";

export function testDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA);
  return {
    raw: db,
    prepare(q) {
      let args = [];
      const st = db.prepare(q);
      const api = {
        bind: (...a) => { args = a; return api; },
        all: async () => ({ results: st.all(...args) }),
        first: async () => st.get(...args) ?? null,
        run: async () => st.run(...args),
      };
      return api;
    },
  };
}

// Monday 2026-12-07, 7:00 AM in Los Angeles.
export const NOW = new Date("2026-12-07T15:00:00Z");
