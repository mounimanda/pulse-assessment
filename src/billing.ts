export interface CallRow {
  id: string;
  status: 'connected' | 'ended';
  started_at: number;
  billed_minutes: number;
  end_reason: string | null;
}

export interface BillingResult {
  chargedRupees: number;
  balance: number;
  elapsedSeconds: number;
  billedMinutes: number;
  ended: boolean;
  endReason: string | null;
}

const RUPEE_PER_STARTED_MINUTE = 1;

export function applyBilling(
  call: CallRow,
  balanceRupees: number,
  nowMs: number,
): BillingResult {
  if (call.status === 'ended') {
    return {
      chargedRupees: 0,
      balance: balanceRupees,
      elapsedSeconds: Math.floor((nowMs - call.started_at) / 1000),
      billedMinutes: call.billed_minutes,
      ended: true,
      endReason: call.end_reason,
    };
  }

  const elapsedMs = Math.max(0, nowMs - call.started_at);
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  const minutesOwed = Math.max(1, Math.ceil(elapsedMs / 60000));
  const minutesToCharge = Math.max(0, minutesOwed - call.billed_minutes);

  const affordable = Math.min(
    minutesToCharge,
    Math.floor(balanceRupees / RUPEE_PER_STARTED_MINUTE),
  );
  const charged = affordable * RUPEE_PER_STARTED_MINUTE;
  const newBalance = balanceRupees - charged;
  const newBilled = call.billed_minutes + affordable;

  const ended = newBalance === 0;
  const endReason = ended ? 'zero_balance' : null;

  return {
    chargedRupees: charged,
    balance: newBalance,
    elapsedSeconds,
    billedMinutes: newBilled,
    ended,
    endReason,
  };
}