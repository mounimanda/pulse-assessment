import Database from 'better-sqlite3';

export const db = new Database(process.env.DB_PATH ?? ':memory:');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    phone TEXT UNIQUE,
    name TEXT,
    role TEXT,
    balance INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS otps (
    phone TEXT PRIMARY KEY,
    code TEXT,
    expires_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT,
    created_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS calls (
    id TEXT PRIMARY KEY,
    caller_id TEXT,
    listener_id TEXT,
    status TEXT NOT NULL,
    started_at INTEGER,
    ended_at INTEGER,
    billed_minutes INTEGER NOT NULL DEFAULT 0,
    end_reason TEXT
  );
`);

const seed = db.transaction(() => {
  db.prepare(`INSERT OR IGNORE INTO users VALUES (?,?,?,?,?)`).run(
    'u_caller', '+910000000001', 'Caller', 'caller', 0,
  );
  db.prepare(`INSERT OR IGNORE INTO users VALUES (?,?,?,?,?)`).run(
    'u_asha', '+910000000002', 'Asha', 'listener', 0,
  );
});
seed();

console.log('[db] seeded caller +910000000001 and listener Asha');