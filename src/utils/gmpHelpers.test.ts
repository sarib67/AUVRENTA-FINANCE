import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base64UrlToStandardBase64,
  buildClientInvoiceEmail,
  buildReserveThresholdAlertEmail,
  decodeBase64UrlUtf8,
  encodeBase64UrlUtf8,
  encodeGmailRawMessage,
  extractEmailTransactionMetadata,
  extractGmailAttachments,
  extractPlainTextEmailBody,
  getGmailHeader,
  isMapsQuotaErrorMessage,
} from './gmpHelpers';

test('isMapsQuotaErrorMessage detects Maps quota and OverQuota signals without false positives', () => {
  assert.equal(isMapsQuotaErrorMessage('Google Maps JavaScript API error: OverQuotaMapError'), true);
  assert.equal(isMapsQuotaErrorMessage(new Error('QuotaExceededError: daily limit')), true);
  assert.equal(isMapsQuotaErrorMessage({ status: 429 }), true);
  assert.equal(isMapsQuotaErrorMessage({ error: { status: 'RESOURCE_EXHAUSTED' } }), true);
  assert.equal(isMapsQuotaErrorMessage('OVER_QUERY_LIMIT'), true);

  assert.equal(isMapsQuotaErrorMessage('ZERO_RESULTS'), false);
  assert.equal(isMapsQuotaErrorMessage('Network request failed (404)'), false);
  assert.equal(isMapsQuotaErrorMessage(null), false);
});

test('encodeGmailRawMessage produces valid base64url RFC 2822 payload with UTF-8 headers', () => {
  const raw = encodeGmailRawMessage({
    to: 'treasury@aurelis.example\r\nBcc: attacker@evil.example',
    subject: 'Q4 Liquidity Brief — €2.4M',
    body: 'Line 1\nLine 2 €',
  });

  assert.equal(/[+/=]/.test(raw), false, 'must be unpadded base64url');
  const decoded = decodeBase64UrlUtf8(raw);
  assert.ok(decoded.includes('To: treasury@aurelis.example Bcc: attacker@evil.example'));
  assert.ok(decoded.includes('Subject: Q4 Liquidity Brief — €2.4M'));
  assert.ok(decoded.includes('\r\n\r\nLine 1\r\nLine 2 €'));
});

test('extractPlainTextEmailBody extracts multipart text/plain or sanitizes fallback HTML', () => {
  const multipart = {
    mimeType: 'multipart/alternative',
    parts: [
      {
        mimeType: 'text/html',
        body: { data: encodeBase64UrlUtf8('<p>Ignored HTML</p>') },
      },
      {
        mimeType: 'text/plain',
        body: { data: encodeBase64UrlUtf8('Authorized treasury brief body') },
      },
    ],
  };
  assert.equal(extractPlainTextEmailBody(multipart), 'Authorized treasury brief body');

  const htmlOnly = {
    mimeType: 'multipart/alternative',
    parts: [
      {
        mimeType: 'text/html',
        body: {
          data: encodeBase64UrlUtf8('<div>Hello &amp; Welcome<br/><script>alert(1)</script><p>Second line</p></div>'),
        },
      },
    ],
  };
  assert.equal(extractPlainTextEmailBody(htmlOnly), 'Hello & Welcome\nSecond line');
});

test('getGmailHeader performs case-insensitive lookup safely', () => {
  const headers = [
    { name: 'From', value: 'Treasury Desk <desk@example.com>' },
    { name: 'Subject', value: 'Settlement Confirmation' },
  ];
  assert.equal(getGmailHeader(headers, 'from'), 'Treasury Desk <desk@example.com>');
  assert.equal(getGmailHeader(headers, 'SUBJECT'), 'Settlement Confirmation');
  assert.equal(getGmailHeader(headers, 'Date'), '');
  assert.equal(getGmailHeader(undefined, 'From'), '');
});

test('extractGmailAttachments locates nested PDF attachments and normalizes base64url', () => {
  const payload = {
    mimeType: 'multipart/mixed',
    parts: [
      { mimeType: 'text/plain', body: { data: encodeBase64UrlUtf8('Invoice attached') } },
      {
        mimeType: 'application/pdf',
        filename: 'AWS_Invoice_Dec2026.pdf',
        body: { attachmentId: 'ANGjdJ-test_pdf_1', size: 48210 },
      },
    ],
  };
  const atts = extractGmailAttachments(payload);
  assert.equal(atts.length, 1);
  assert.equal(atts[0].filename, 'AWS_Invoice_Dec2026.pdf');
  assert.equal(atts[0].isPdf, true);
  assert.equal(atts[0].attachmentId, 'ANGjdJ-test_pdf_1');
  assert.equal(base64UrlToStandardBase64('ab-_'), 'ab+/');
});

test('extractEmailTransactionMetadata categorizes invoices and incoming settlements accurately', () => {
  const cloudInvoice = extractEmailTransactionMetadata({
    from: 'Amazon Web Services <billing@aws.amazon.com>',
    subject: 'AWS Monthly Invoice Statement - INV-9942',
    bodyText: 'Total Amount Due: $1,842.50 due on Dec 31, 2026.',
    attachments: [{ attachmentId: 'a1', filename: 'aws-dec.pdf', mimeType: 'application/pdf', size: 12000, isPdf: true }],
  });
  assert.equal(cloudInvoice.isFinancialEmail, true);
  assert.equal(cloudInvoice.documentKind, 'invoice');
  assert.equal(cloudInvoice.flowType, 'outflow');
  assert.equal(cloudInvoice.amountCents, 184250);
  assert.equal(cloudInvoice.currency, 'USD');
  assert.equal(cloudInvoice.category, 'Cloud & Infrastructure');
  assert.equal(cloudInvoice.hasPdfAttachment, true);

  const inboundWire = extractEmailTransactionMetadata({
    from: 'Meridian Holdings <ap@meridian.example>',
    subject: 'Wire Payment Received Confirmation',
    bodyText: 'Funds settled cleanly: €14,500.00 for Q4 advisory retainer.',
  });
  assert.equal(inboundWire.flowType, 'inflow');
  assert.equal(inboundWire.amountCents, 1450000);
  assert.equal(inboundWire.currency, 'EUR');
  assert.equal(inboundWire.category, 'Client Retainer');
});

test('buildReserveThresholdAlertEmail produces clear guardrail notification copy', () => {
  const msg = buildReserveThresholdAlertEmail({
    recipientEmail: 'cfo@aurelis.example',
    workspaceName: 'Aurelis Holdings',
    currency: 'USD',
    safetyThreshold: 25000,
    dipMonthLabel: "Apr '27",
    projectedBalance: 18400,
    conservativeEndingBalance: 11200,
    optimisticEndingBalance: 54000,
    scenarioLabel: 'Conservative',
  });
  assert.equal(msg.to, 'cfo@aurelis.example');
  assert.match(msg.subject, /Apr '27/);
  assert.match(msg.body, /\$25,000/);
  assert.match(msg.body, /\$18,400/);
  assert.match(msg.body, /\$6,600/);
});

test('buildClientInvoiceEmail formats line items, tax, due date, and remittance notes cleanly', () => {
  const email = buildClientInvoiceEmail({
    recipientEmail: 'ap@meridian.example',
    clientName: 'Meridian Holdings',
    workspaceName: 'Aurelis Financial',
    invoiceNumber: 'INV-2026-0042',
    currency: 'USD',
    issueDate: '2026-12-01',
    dueDate: '2026-12-31',
    subtotalCents: 1000000,
    taxRateBps: 850,
    taxCents: 85000,
    totalCents: 1085000,
    lineItems: [
      { description: 'Q4 Treasury Advisory Retainer', quantity: 1, unit_price_cents: 800000 },
      { description: 'Liquidity Audit Workshop', quantity: 2, unit_price_cents: 100000 },
    ],
    notes: 'Wire to Aurelis Operating Account #9011.',
  });

  assert.equal(email.to, 'ap@meridian.example');
  assert.match(email.subject, /INV-2026-0042/);
  assert.match(email.subject, /\$10,850\.00/);
  assert.match(email.subject, /2026-12-31/);
  assert.match(email.body, /Q4 Treasury Advisory Retainer/);
  assert.match(email.body, /Tax \(8\.50%\): \$850\.00/);
  assert.match(email.body, /Total Due: \$10,850\.00/);
  assert.match(email.body, /Wire to Aurelis Operating Account #9011\./);
});
