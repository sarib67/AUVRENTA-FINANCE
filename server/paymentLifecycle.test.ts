import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import {
  canTransitionPaymentStatus,
  computeNextRecurringDate,
  computePaymentFeeCents,
  generatePaymentReference,
  generatePaymentRequestToken,
  looksLikeRawCardNumber,
  maskPaymentIdentifier,
  requiresPaymentApproval,
  validateRefundAmountCents,
  verifyWebhookSignature,
} from './paymentLifecycle.ts';

test('payment status transition matrix protects terminal states', () => {
  assert.equal(canTransitionPaymentStatus('initiated', 'awaiting_approval'), true);
  assert.equal(canTransitionPaymentStatus('awaiting_approval', 'completed'), true);
  assert.equal(canTransitionPaymentStatus('scheduled', 'paused'), true);
  assert.equal(canTransitionPaymentStatus('paused', 'scheduled'), true);
  assert.equal(canTransitionPaymentStatus('completed', 'partially_refunded'), true);
  assert.equal(canTransitionPaymentStatus('completed', 'refunded'), true);
  assert.equal(canTransitionPaymentStatus('completed', 'reversed'), true);

  // Disallowed backward or tampering transitions
  assert.equal(canTransitionPaymentStatus('completed', 'pending'), false);
  assert.equal(canTransitionPaymentStatus('completed', 'cancelled'), false);
  assert.equal(canTransitionPaymentStatus('failed', 'completed'), false);
  assert.equal(canTransitionPaymentStatus('cancelled', 'completed'), false);
  assert.equal(canTransitionPaymentStatus('refunded', 'partially_refunded'), false);
});

test('validateRefundAmountCents enforces remaining cap and blocks double refunds', () => {
  const partial = validateRefundAmountCents({
    originalAmountCents: 10000,
    alreadyRefundedCents: 0,
    requestedRefundCents: 4000,
    paymentStatus: 'completed',
  });
  assert.deepEqual(partial, {
    ok: true,
    remainingAfterCents: 6000,
    nextPaymentStatus: 'partially_refunded',
  });

  const final = validateRefundAmountCents({
    originalAmountCents: 10000,
    alreadyRefundedCents: 4000,
    requestedRefundCents: 6000,
    paymentStatus: 'partially_refunded',
  });
  assert.deepEqual(final, {
    ok: true,
    remainingAfterCents: 0,
    nextPaymentStatus: 'refunded',
  });

  const over = validateRefundAmountCents({
    originalAmountCents: 10000,
    alreadyRefundedCents: 4000,
    requestedRefundCents: 6001,
    paymentStatus: 'partially_refunded',
  });
  assert.equal(over.ok, false);

  const pending = validateRefundAmountCents({
    originalAmountCents: 10000,
    alreadyRefundedCents: 0,
    requestedRefundCents: 1000,
    paymentStatus: 'pending',
  });
  assert.equal(pending.ok, false);
});

test('masking, card PAN detection, and token unpredictability work correctly', () => {
  assert.equal(maskPaymentIdentifier('123456789012'), '•••• 9012');
  assert.equal(maskPaymentIdentifier('treasury@okicici'), 'tr••••@okicici');

  assert.equal(looksLikeRawCardNumber('4111 1111 1111 1111'), true);
  assert.equal(looksLikeRawCardNumber('4111-1111-1111-1111'), true);
  assert.equal(looksLikeRawCardNumber('WIRE-US-88412'), false);
  assert.equal(looksLikeRawCardNumber('•••• 4242'), false);

  const ref1 = generatePaymentReference('PAY');
  const ref2 = generatePaymentReference('PAY');
  assert.notEqual(ref1, ref2);
  assert.ok(ref1.startsWith('PAY-'));

  const tok1 = generatePaymentRequestToken();
  const tok2 = generatePaymentRequestToken();
  assert.notEqual(tok1, tok2);
  assert.ok(tok1.startsWith('req_') && tok1.length >= 24);
});

test('verifyWebhookSignature validates HMAC-SHA256 and enforces replay window', () => {
  const secret = 'test_webhook_secret_key_for_unit_tests';
  const rawBody = JSON.stringify({ event_id: 'evt_1', status: 'completed' });
  const nowMs = Date.UTC(2026, 11, 23, 12, 0, 0);
  const ts = String(Math.floor(nowMs / 1000));
  const sig = createHmac('sha256', secret).update(`${ts}.${rawBody}`, 'utf8').digest('hex');

  assert.equal(
    verifyWebhookSignature({ rawBody, signatureHeader: `sha256=${sig}`, secret, timestampHeader: ts, nowMs }).ok,
    true
  );

  // Tampered body fails
  assert.equal(
    verifyWebhookSignature({ rawBody: rawBody + ' ', signatureHeader: sig, secret, timestampHeader: ts, nowMs }).ok,
    false
  );

  // Expired timestamp fails replay window
  const staleTs = String(Math.floor(nowMs / 1000) - 900);
  const staleSig = createHmac('sha256', secret).update(`${staleTs}.${rawBody}`, 'utf8').digest('hex');
  assert.equal(
    verifyWebhookSignature({ rawBody, signatureHeader: staleSig, secret, timestampHeader: staleTs, nowMs }).ok,
    false
  );
});

test('fee calculation, approval thresholds, and recurring UTC rollover work accurately', () => {
  assert.equal(computePaymentFeeCents(100000, 'receive', 'Wire Transfer'), 0);
  assert.equal(computePaymentFeeCents(100000, 'internal_transfer', 'Internal Ledger'), 0);
  assert.equal(computePaymentFeeCents(100000, 'send', 'Wire Transfer'), 250);
  assert.equal(computePaymentFeeCents(50000000, 'send', 'Wire Transfer'), 2500);

  assert.equal(
    requiresPaymentApproval({
      paymentType: 'send',
      amountCents: 250000,
      approvalThresholdCents: 200000,
      requireApprovalAboveThreshold: true,
    }),
    true
  );
  assert.equal(
    requiresPaymentApproval({
      paymentType: 'receive',
      amountCents: 500000,
      approvalThresholdCents: 200000,
      requireApprovalAboveThreshold: true,
    }),
    false
  );

  assert.equal(computeNextRecurringDate('2026-12-01', 'weekly'), '2026-12-08');
  assert.equal(computeNextRecurringDate('2026-12-01', 'monthly'), '2027-01-01');
  assert.equal(computeNextRecurringDate('2026-12-01', 'quarterly'), '2027-03-01');
});
