import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resolveDedicatedMapsApiKey } from '../src/lib/mapsSecurity.ts';
import { AURELIS_CSP_DIRECTIVES } from '../server/middleware/security.ts';

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

test('Google Maps API key resolution refuses reuse of the Firebase Web API key', () => {
  const mockFbKey = ['AIza', 'SyMockFirebaseWebKey123456'].join('');
  const mockMapsKey = ['AIza', 'SyMockDedicatedMapsKey654321'].join('');

  const shared = resolveDedicatedMapsApiKey(mockFbKey, mockFbKey);
  assert.equal(shared.isConfigured, false);
  assert.equal(shared.sharedKeyRejected, true);
  assert.equal(shared.apiKey, '');

  const validMaps = resolveDedicatedMapsApiKey(mockMapsKey, mockFbKey);
  assert.equal(validMaps.isConfigured, true);
  assert.equal(validMaps.sharedKeyRejected, false);
  assert.equal(validMaps.apiKey, mockMapsKey);

  const empty = resolveDedicatedMapsApiKey('');
  assert.equal(empty.isConfigured, false);
  assert.equal(empty.sharedKeyRejected, false);
});

test('CSP directives cover Google Maps, Firebase App Check, and reCAPTCHA without relaxing object-src', () => {
  assert.match(AURELIS_CSP_DIRECTIVES, /https:\/\/maps\.googleapis\.com/);
  assert.match(AURELIS_CSP_DIRECTIVES, /https:\/\/places\.googleapis\.com/);
  assert.match(AURELIS_CSP_DIRECTIVES, /https:\/\/content-firebaseappcheck\.googleapis\.com/);
  assert.match(AURELIS_CSP_DIRECTIVES, /https:\/\/www\.recaptcha\.net/);
  assert.match(AURELIS_CSP_DIRECTIVES, /object-src 'none'/);
  assert.match(AURELIS_CSP_DIRECTIVES, /base-uri 'self'/);
});

test('firebase-applet-config.json is removed and gitignored, and src/ holds zero AIza keys or server secrets', () => {
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), 'firebase-applet-config.json')),
    false,
    'firebase-applet-config.json must be removed from the tracked repository'
  );
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), 'firebase-applet-config.example.json')),
    true,
    'Sanitized firebase-applet-config.example.json should be present'
  );

  const gitignore = fs.readFileSync(path.resolve(process.cwd(), '.gitignore'), 'utf8');
  for (const requiredPattern of [
    '.env',
    '!.env.example',
    'firebase-applet-config.json',
    '*service-account*.json',
    '*firebase-adminsdk*.json',
    '*.pem',
    '*.key',
    'app.db',
  ]) {
    assert.ok(gitignore.includes(requiredPattern), `Expected .gitignore to contain ${requiredPattern}`);
  }

  const envExample = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf8');
  assert.ok(!/AIza[0-9A-Za-z\-_]{20,}/.test(envExample), '.env.example must not contain literal Google API keys');
  assert.ok(!/sk-[0-9A-Za-z\-_]{16,}/.test(envExample), '.env.example must not contain provider API keys');
  assert.match(envExample, /VITE_GOOGLE_MAPS_API_KEY=/);
  assert.match(envExample, /VITE_FIREBASE_API_KEY=/);
  assert.match(envExample, /VITE_FIREBASE_APP_CHECK_SITE_KEY=/);

  const srcFiles = collectSourceFiles(path.resolve(process.cwd(), 'src'));
  assert.ok(srcFiles.length > 0);
  const privateEnvAccessRe =
    /(?:import\.meta\.env|process\.env)\s*(?:\.\s*|\[\s*['"`])(JWT_SECRET_KEY|OTP_HMAC_SECRET|PAYMENT_WEBHOOK_SECRET|GEMINI_API_KEY|EMAIL_API_KEY|STRIPE_SECRET_KEY|RAZORPAY_KEY_SECRET)\b/;
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf8');
    assert.ok(!content.includes('firebase-admin'), `Client source must not import firebase-admin: ${file}`);
    assert.ok(
      !privateEnvAccessRe.test(content),
      `Client source must not read server-only env secrets: ${file}`
    );
    assert.ok(!/AIza[0-9A-Za-z\-_]{20,}/.test(content), `Client source must not hardcode AIza keys: ${file}`);
    assert.ok(!/sk_live_[0-9A-Za-z]{16,}/.test(content), `Client source must not hardcode live secret keys: ${file}`);
  }
});

test('SECURITY.md and GitHub security workflows are present and correctly structured', () => {
  const securityMd = fs.readFileSync(path.resolve(process.cwd(), 'SECURITY.md'), 'utf8');
  assert.match(securityMd, /AUVRENTA FINANCIAL/);
  assert.match(securityMd, /Google Firebase & Google Maps Key Architecture/);
  assert.match(securityMd, /Vulnerability Reporting & Responsible Disclosure/);

  assert.ok(fs.existsSync(path.resolve(process.cwd(), '.github/dependabot.yml')));
  assert.ok(fs.existsSync(path.resolve(process.cwd(), '.github/workflows/ci-security.yml')));
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), '.github/workflows/codeql.yml')),
    false,
    'Remove advanced codeql.yml to avoid SARIF conflicts with GitHub default CodeQL setup'
  );
});
