import { applyBilling, CallRow } from '../src/billing';

const call = (startedAt: number, billed = 0): CallRow => ({
  id: 'c1',
  status: 'connected',
  started_at: startedAt,
  billed_minutes: billed,
  end_reason: null,
});

test('double heartbeat in same minute charges once', () => {
  const t0 = 1_000_000;

  const r1 = applyBilling(call(t0), 5, t0 + 10_000);
  expect(r1.chargedRupees).toBe(1);
  expect(r1.balance).toBe(4);
  expect(r1.billedMinutes).toBe(1);

  const r2 = applyBilling(call(t0, 1), r1.balance, t0 + 20_000);
  expect(r2.chargedRupees).toBe(0);
  expect(r2.balance).toBe(4);
  expect(r2.billedMinutes).toBe(1);
});

test('61s bills 2, auto-ends at zero with no extra debit', () => {
  const t0 = 2_000_000;

  const r = applyBilling(call(t0), 1, t0 + 61_000);
  expect(r.chargedRupees).toBe(1);
  expect(r.balance).toBe(0);
  expect(r.ended).toBe(true);
  expect(r.endReason).toBe('zero_balance');

  const r2 = applyBilling(
    { ...call(t0, 1), status: 'ended', end_reason: 'zero_balance' },
    0,
    t0 + 120_000,
  );
  expect(r2.chargedRupees).toBe(0);
  expect(r2.balance).toBe(0);
});