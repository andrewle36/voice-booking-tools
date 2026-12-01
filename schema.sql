CREATE TABLE IF NOT EXISTS appointments (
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
);
