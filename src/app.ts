import express from 'express';
import { randomUUID, randomInt } from 'crypto';
import { db } from './db';
import { applyBilling, CallRow } from './billing';

export const app = express();
app.use(express.json());

// Injectable clock (tests can override). In production this returns real time.
export let now = () => Date.now();
export function setNow(fn: () => number) { now = fn; }

// ---------- auth middleware ----------
function auth(req: any, res: any, next: any) {
  const header = (req.headers.authorization ?? '') as string;
  const token = header.replace('Bearer ', '');
  const session = db.prepare(`SELECT user_id FROM sessions WHERE token=?`).get(token) as any;
  if (!session) return res.status(401).json({ error: 'unauthorized' });
  req.userId = session.user_id;
  next();
}

// ---------- OTP ----------
app.post('/auth/otp/request', (req, res) => {
  const { phone } = req.body;
  const user = db.prepare(`SELECT id FROM users WHERE phone=?`).get(phone) as any;
  if (!user) return res.status(404).json({ error: 'unknown_phone' });

  const code = String(randomInt(100000, 999999));
  db.prepare(
    `INSERT INTO otps(phone,code,expires_at) VALUES(?,?,?)
     ON CONFLICT(phone) DO UPDATE SET code=excluded.code, expires_at=excluded.expires_at`,
  ).run(phone, code, now() + 60_000);

  console.log(`[OTP] ${phone} -> ${code}`);
  res.json({ dev_code: code, expires_in: 60 });
});

app.post('/auth/otp/verify', (req, res) => {
  const { phone, code } = req.body;
  const row = db.prepare(`SELECT * FROM otps WHERE phone=?`).get(phone) as any;
  if (!row || row.code !== code || row.expires_at < now()) {
    return res.status(400).json({ error: 'bad_code' });
  }
  const user = db.prepare(`SELECT id, name FROM users WHERE phone=?`).get(phone) as any;
  const token = randomUUID();
  db.prepare(`INSERT INTO sessions VALUES(?,?,?)`).run(token, user.id, now());
  db.prepare(`DELETE FROM otps WHERE phone=?`).run(phone);
  res.json({ token, user: { id: user.id, name: user.name } });
});

// ---------- wallet ----------
app.get('/wallet', auth, (req: any, res) => {
  const u = db.prepare(`SELECT balance FROM users WHERE id=?`).get(req.userId) as any;
  res.json({ balance: u.balance });
});

app.post('/wallet/topups', auth, (req: any, res) => {
  const amount = Number(req.body.amount);
  if (!Number.isInteger(amount) || amount <= 0) {
    return res.status(400).json({ error: 'bad_amount' });
  }
  db.prepare(`UPDATE users SET balance = balance + ? WHERE id=?`).run(amount, req.userId);
  const u = db.prepare(`SELECT balance FROM users WHERE id=?`).get(req.userId) as any;
  res.json({ balance: u.balance });
});

// ---------- calls ----------
app.post('/calls', auth, (req: any, res) => {
  const callerId = req.userId;

  // Idempotent: if an active call already exists, return it (double-tap safe)
  const existing = db.prepare(
    `SELECT * FROM calls WHERE caller_id=? AND status='connected'`,
  ).get(callerId) as any;
  if (existing) return res.json(serializeCall(existing));

  const listener = db.prepare(`SELECT id FROM users WHERE name='Asha'`).get() as any;
  if (!listener) return res.status(500).json({ error: 'listener_missing' });

  const id = randomUUID();
  db.prepare(
    `INSERT INTO calls(id,caller_id,listener_id,status,started_at,billed_minutes)
     VALUES(?,?,?,?,?,0)`,
  ).run(id, callerId, listener.id, 'connected', now());

  const created = db.prepare(`SELECT * FROM calls WHERE id=?`).get(id) as any;
  res.status(201).json(serializeCall(created));
});

app.post('/calls/:id/heartbeat', auth, (req: any, res) => {
  const call = db.prepare(
    `SELECT * FROM calls WHERE id=? AND caller_id=?`,
  ).get(req.params.id, req.userId) as CallRow | undefined;
  if (!call) return res.status(404).json({ error: 'no_call' });

  const wallet = db.prepare(`SELECT balance FROM users WHERE id=?`).get((call as any).caller_id) as any;
  const result = applyBilling(call, wallet.balance, now());

  db.prepare(`UPDATE users SET balance=? WHERE id=?`).run(result.balance, (call as any).caller_id);

  if (result.ended) {
    db.prepare(
      `UPDATE calls SET status='ended', ended_at=?, billed_minutes=?, end_reason=? WHERE id=?`,
    ).run(now(), result.billedMinutes, result.endReason, call.id);
  } else {
    db.prepare(`UPDATE calls SET billed_minutes=? WHERE id=?`).run(result.billedMinutes, call.id);
  }

  res.json({
    elapsed_seconds: result.elapsedSeconds,
    billed_minutes: result.billedMinutes,
    balance: result.balance,
    status: result.ended ? 'ended' : 'connected',
    end_reason: result.endReason,
  });
});

app.post('/calls/:id/end', auth, (req: any, res) => {
  const call = db.prepare(
    `SELECT * FROM calls WHERE id=? AND caller_id=?`,
  ).get(req.params.id, req.userId) as any;
  if (!call) return res.status(404).json({ error: 'no_call' });
  if (call.status === 'ended') return res.json(serializeCall(call));

  const wallet = db.prepare(`SELECT balance FROM users WHERE id=?`).get(call.caller_id) as any;
  const result = applyBilling(call, wallet.balance, now());
  db.prepare(`UPDATE users SET balance=? WHERE id=?`).run(result.balance, call.caller_id);
  db.prepare(
    `UPDATE calls SET status='ended', ended_at=?, billed_minutes=?, end_reason=? WHERE id=?`,
  ).run(now(), result.billedMinutes, result.endReason ?? 'user_hangup', call.id);

  res.json({
    status: 'ended',
    billed_minutes: result.billedMinutes,
    balance: result.balance,
    end_reason: result.endReason ?? 'user_hangup',
  });
});

// ---------- helper ----------
function serializeCall(c: any) {
  const wallet = db.prepare(`SELECT balance FROM users WHERE id=?`).get(c.caller_id) as any;
  return {
    id: c.id,
    status: c.status,
    elapsed_seconds: c.started_at ? Math.floor((now() - c.started_at) / 1000) : 0,
    billed_minutes: c.billed_minutes,
    balance: wallet?.balance ?? 0,
    end_reason: c.end_reason,
  };
}