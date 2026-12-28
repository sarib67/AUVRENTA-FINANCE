import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateLoginForm,
  validateRegisterForm,
  validateSupportTicketForm,
} from './validation.ts';
import { AURELIS_WCAG_PAIRS, getContrastRatio } from './contrast.ts';
import { resolveRouteMeta, ROUTE_META_MAP } from './seo.ts';
import {
  isLoopbackHost,
  shouldForceHttps,
  validateBotShield,
} from '../../server/middleware/security.ts';

describe('Aurelis form validation (#17)', () => {
  it('rejects malformed login inputs with clear field messages', () => {
    const res = validateLoginForm({ email: 'not-an-email', password: '' });
    assert.equal(res.valid, false);
    assert.ok(res.errors.email);
    assert.ok(res.errors.password);
  });

  it('accepts valid login credentials', () => {
    const res = validateLoginForm({ email: 'alex.mercer@aurelisfinancial.com', password: 'Secret123' });
    assert.equal(res.valid, true);
  });

  it('requires strong password and legal acknowledgment on registration', () => {
    const weak = validateRegisterForm({
      fullName: 'A',
      companyName: 'B',
      email: 'bad',
      password: 'short',
      acceptLegal: false,
    });
    assert.equal(weak.valid, false);
    assert.ok(weak.errors.fullName);
    assert.ok(weak.errors.companyName);
    assert.ok(weak.errors.email);
    assert.ok(weak.errors.password);
    assert.ok(weak.errors.acceptLegal);

    const valid = validateRegisterForm({
      fullName: 'Jordan Blake',
      companyName: 'Blake Treasury',
      email: 'jordan@blaketreasury.com',
      password: 'Password123',
      acceptLegal: true,
    });
    assert.equal(valid.valid, true);
  });

  it('validates support ticket fields', () => {
    const bad = validateSupportTicketForm({ category: '', subject: 'Hi', description: 'Short' });
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.category);
    assert.ok(bad.errors.subject);
    assert.ok(bad.errors.description);
  });
});

describe('Aurelis bot & spam protection (#18)', () => {
  it('blocks submissions with filled honeypot fields', () => {
    const r1 = validateBotShield({ _gotcha: 'http://spam.example' });
    assert.equal(r1.ok, false);
    const r2 = validateBotShield({ website_url: 'buy-now' });
    assert.equal(r2.ok, false);
  });

  it('blocks impossibly fast automated submissions', () => {
    const r = validateBotShield({ form_started_at: Date.now() - 20 }, { minElapsedMs: 250 });
    assert.equal(r.ok, false);
  });

  it('allows legitimate submissions with empty honeypot', () => {
    const r = validateBotShield({ _gotcha: '', form_started_at: Date.now() - 2000 });
    assert.equal(r.ok, true);
  });
});

describe('HTTPS enforcement & proxy rules (#4)', () => {
  it('skips loopback and health checks while enforcing HTTPS on public http proxy traffic', () => {
    assert.equal(isLoopbackHost('localhost:3000'), true);
    assert.equal(isLoopbackHost('127.0.0.1:3000'), true);
    assert.equal(isLoopbackHost('ais-dev-demo.run.app'), false);

    assert.equal(
      shouldForceHttps({
        forwardedProto: 'http',
        host: 'localhost:3000',
        originalUrl: '/login',
      }),
      false
    );
    assert.equal(
      shouldForceHttps({
        forwardedProto: 'http',
        host: 'aurelis.example.com',
        originalUrl: '/api/v1/health',
      }),
      false
    );
    assert.equal(
      shouldForceHttps({
        forwardedProto: 'http',
        host: 'aurelis.example.com',
        originalUrl: '/analytics',
      }),
      true
    );
    assert.equal(
      shouldForceHttps({
        forwardedProto: 'https',
        host: 'aurelis.example.com',
        originalUrl: '/analytics',
      }),
      false
    );
  });
});

describe('WCAG 2.1 AA color contrast ratios (#13)', () => {
  it('ensures every light and dark UI color pair achieves >= 4.5:1 contrast', () => {
    for (const pair of AURELIS_WCAG_PAIRS) {
      const ratio = getContrastRatio(pair.fg, pair.bg);
      assert.ok(
        ratio >= pair.minRatio,
        `Expected ${pair.name} (${pair.fg} on ${pair.bg}) >= ${pair.minRatio}:1, got ${ratio}:1`
      );
    }
  });
});

describe('SEO route metadata coverage (#6)', () => {
  it('provides unique titles and descriptions for core, legal, and dynamic routes', () => {
    for (const [route, meta] of Object.entries(ROUTE_META_MAP)) {
      assert.ok(meta.title.length >= 15, `Title too short for ${route}`);
      assert.ok(meta.description.length >= 40, `Description too short for ${route}`);
    }
    const privacy = resolveRouteMeta('/privacy');
    const terms = resolveRouteMeta('/terms');
    const acct = resolveRouteMeta('/accounts/42');
    assert.match(privacy.title, /Privacy Policy/);
    assert.match(terms.title, /Terms/);
    assert.match(acct.title, /Account Statement/);
  });
});
