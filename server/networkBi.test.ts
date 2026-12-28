import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import { initSchema, db } from './db.ts';
import { ensureDemoSeed } from './seed.ts';
import { apiRouter } from './routes/api.ts';
import {
  buildGeoBiDashboard,
  getGeoAccessPolicy,
  isAuthorizedGeoRole,
} from './networkBi.ts';

function startTestServer() {
  const app = express();
  app.use(express.json());
  app.use('/api/v1', apiRouter);
  const server = http.createServer(app);
  return new Promise<{ baseUrl: string; close: () => Promise<void> }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Failed to bind');
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}/api/v1`,
        close: () => new Promise<void>((res) => server.close(() => res())),
      });
    });
  });
}

async function registerVerifiedUser(baseUrl: string, email: string, password: string) {
  const regRes = await fetch(`${baseUrl}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      full_name: 'Nadia Patel',
      company_name: 'Patel Global Treasury',
      email,
      password,
    }),
  });
  assert.equal(regRes.status, 200);
  const regBody = (await regRes.json()) as { challenge_token: string };

  const outboxRes = await fetch(`${baseUrl}/auth/dev-outbox?email=${encodeURIComponent(email)}`);
  const outbox = (await outboxRes.json()) as {
    messages: Array<{ to?: string; otpCode?: string }>;
  };
  const msg = outbox.messages.find((m) => m.otpCode);
  assert.ok(msg?.otpCode);

  const verRes = await fetch(`${baseUrl}/auth/verify-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      challenge_token: regBody.challenge_token,
      otp: msg.otpCode,
      remember_me: false,
    }),
  });
  assert.equal(verRes.status, 201);
  const auth = (await verRes.json()) as { access_token: string };
  return auth.access_token;
}

test('isAuthorizedGeoRole & getGeoAccessPolicy enforce executive clearance and account state', () => {
  assert.equal(isAuthorizedGeoRole('Managing Director'), true);
  assert.equal(isAuthorizedGeoRole('Chief Financial Officer'), true);
  assert.equal(isAuthorizedGeoRole('Treasury Controller'), true);
  assert.equal(isAuthorizedGeoRole('Financial Analyst'), false);
  assert.equal(isAuthorizedGeoRole('Viewer'), false);
  assert.equal(isAuthorizedGeoRole('Auditor'), false);

  const restricted = getGeoAccessPolicy({ roleLabel: 'Financial Analyst', accountStatus: 'active', emailVerified: 1 });
  assert.equal(restricted.authorized, false);
  assert.equal(restricted.clearance_tier, 'restricted_aggregate');

  const unverified = getGeoAccessPolicy({ roleLabel: 'Managing Director', accountStatus: 'active', emailVerified: 0 });
  assert.equal(unverified.authorized, false);

  const authorized = getGeoAccessPolicy({ roleLabel: 'Managing Director', accountStatus: 'active', emailVerified: 1 });
  assert.equal(authorized.authorized, true);
  assert.equal(authorized.clearance_tier, 'authorized_executive');
});

test('buildGeoBiDashboard computes regional totals, turnover, concentration risk, and strips PII', () => {
  const result = buildGeoBiDashboard({
    mode: 'demonstration',
    locations: [
      {
        id: 1,
        name: 'HQ New York',
        city: 'New York',
        country: 'United States',
        region: 'North America',
        office_type: 'Headquarters',
        latitude: 40.758,
        longitude: -73.9855,
        client_count: 10,
        managed_assets_cents: 600_000_000,
        active_accounts: 20,
        transaction_volume_cents: 150_000_000,
        address: '350 Madison Ave Secret Suite',
        recent_activity_json: JSON.stringify(['Private client wire $1M']),
      },
      {
        id: 2,
        name: 'London Desk',
        city: 'London',
        country: 'United Kingdom',
        region: 'Europe',
        office_type: 'Regional Office',
        latitude: 51.5145,
        longitude: -0.0906,
        client_count: 5,
        managed_assets_cents: 400_000_000,
        active_accounts: 10,
        transaction_volume_cents: 200_000_000,
        address: '22 Bishopsgate Secret Floor',
        recent_activity_json: JSON.stringify(['Confidential FX swap']),
      },
    ],
  });

  assert.equal(result.summary.total_hubs, 2);
  assert.equal(result.summary.total_managed_assets_cents, 1_000_000_000);
  assert.equal(result.summary.total_transaction_volume_cents, 350_000_000);
  assert.equal(result.summary.capital_turnover_pct, 35);
  assert.equal(result.summary.concentration_risk.top_hub, 'HQ New York');
  assert.equal(result.summary.concentration_risk.top_hub_share_pct, 60);
  assert.equal(result.summary.concentration_risk.status, 'concentrated');
  assert.equal(result.corridors.length, 1);
  assert.equal(result.regional_breakdown.length, 2);

  // Ensure raw address & recent_activity strings are NEVER leaked in public payload
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes('Secret Suite'), false);
  assert.equal(serialized.includes('Private client wire'), false);
  assert.equal(serialized.includes('Confidential FX swap'), false);
  assert.equal(result.locations[0].redacted_activity_count, 1);
});

test('Network Map API gives real users Fictional Demonstration Network + live Workspace hubs + strict RBAC & privacy clearance', async () => {
  initSchema();
  ensureDemoSeed();
  const { baseUrl, close } = await startTestServer();

  try {
    const emailA = `geobi.a.${Date.now()}@example.com`;
    const emailB = `geobi.b.${Date.now()}@example.com`;
    const passA = 'GeoStrong!2026';
    const tokenA = await registerVerifiedUser(baseUrl, emailA, passA);
    const tokenB = await registerVerifiedUser(baseUrl, emailB, 'GeoOther!2026');

    // 1. Real user gets Fictional Demonstration Network by default with sensitive PII stripped
    const demoRes = await fetch(`${baseUrl}/locations`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(demoRes.status, 200);
    const demoBody = (await demoRes.json()) as {
      mode: string;
      is_demo_data: boolean;
      locations: Array<{ id: number; name: string }>;
      corridors: Array<unknown>;
      regional_breakdown: Array<unknown>;
      access_policy: { authorized: boolean; role_label: string };
    };
    assert.equal(demoBody.mode, 'demonstration');
    assert.equal(demoBody.is_demo_data, true);
    assert.ok(demoBody.locations.length >= 7);
    assert.ok(demoBody.corridors.length >= 4);
    assert.ok(demoBody.regional_breakdown.length >= 3);
    assert.equal(demoBody.access_policy.authorized, true);
    assert.equal(JSON.stringify(demoBody).includes('TXN-NY-90812'), false);
    assert.equal(JSON.stringify(demoBody).includes('Marcus Sterling'), false);

    // 2. Sensitive endpoint rejects missing clearance token with 403
    const firstDemoId = demoBody.locations[0].id;
    const unauthSensitive = await fetch(`${baseUrl}/locations/${firstDemoId}/sensitive?mode=demonstration`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(unauthSensitive.status, 403);

    // 3. Wrong password rejected with 401; correct password returns clearance token
    const badAuth = await fetch(`${baseUrl}/locations/authorize-sensitive`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'WrongPassword1!' }),
    });
    assert.equal(badAuth.status, 401);

    const goodAuth = await fetch(`${baseUrl}/locations/authorize-sensitive`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: passA }),
    });
    assert.equal(goodAuth.status, 200);
    const { clearance_token: clearanceA } = (await goodAuth.json()) as { clearance_token: string };
    assert.ok(clearanceA.length > 20);

    // 4. With valid clearance token, sensitive demo hub details are accessible
    const demoSensitive = await fetch(`${baseUrl}/locations/${firstDemoId}/sensitive?mode=demonstration`, {
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'X-Geo-Clearance': clearanceA,
      },
    });
    assert.equal(demoSensitive.status, 200);
    const demoSensitiveBody = (await demoSensitive.json()) as {
      transactions: Array<{ reference_code: string }>;
      clients: Array<{ email: string }>;
    };
    assert.ok(demoSensitiveBody.transactions.length > 0);
    assert.ok(demoSensitiveBody.clients.length > 0);

    // 5. Workspace mode starts at zero, then updates live when hub + linked account/client/tx added
    const wsEmpty = await fetch(`${baseUrl}/locations?mode=workspace`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(wsEmpty.status, 200);
    const wsEmptyBody = (await wsEmpty.json()) as { summary: { total_hubs: number; total_managed_assets_cents: number } };
    assert.equal(wsEmptyBody.summary.total_hubs, 0);
    assert.equal(wsEmptyBody.summary.total_managed_assets_cents, 0);

    const hubRes = await fetch(`${baseUrl}/locations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Mumbai Treasury Desk',
        city: 'Mumbai',
        country: 'India',
        region: 'Asia-Pacific',
        office_type: 'Branch',
        latitude: 19.076,
        longitude: 72.8777,
        address: 'BKC Tower 9, Mumbai',
      }),
    });
    assert.equal(hubRes.status, 201);
    const { location: wsHub } = (await hubRes.json()) as { location: { id: number } };

    // Link an account ($40,000), a transaction ($5,000), and a client ($250,000) to this hub
    const acctRes = await fetch(`${baseUrl}/accounts`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Mumbai Operating',
        account_type: 'current',
        balance_cents: 4_000_000,
        location_id: wsHub.id,
      }),
    });
    assert.equal(acctRes.status, 201);
    const { account: wsAcct } = (await acctRes.json()) as { account: { id: number } };

    const txRes = await fetch(`${baseUrl}/transactions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_id: wsAcct.id,
        title: 'APAC Advisory Fee',
        category: 'Consulting',
        amount_cents: 500_000,
        type: 'income',
        occurred_at: new Date().toISOString(),
      }),
    });
    assert.equal(txRes.status, 201);

    const clientRes = await fetch(`${baseUrl}/clients`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Rohan Mehta',
        email: 'rohan@mehtacorp.example',
        company: 'Mehta Holdings',
        account_type: 'Corporate Treasury',
        managed_assets_cents: 25_000_000,
        location_id: wsHub.id,
      }),
    });
    assert.equal(clientRes.status, 201);

    const wsPopulated = await fetch(`${baseUrl}/locations?mode=workspace`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const wsPopBody = (await wsPopulated.json()) as {
      summary: { total_hubs: number; total_accounts: number; total_clients: number; total_transaction_volume_cents: number };
    };
    assert.equal(wsPopBody.summary.total_hubs, 1);
    assert.equal(wsPopBody.summary.total_accounts, 1);
    assert.equal(wsPopBody.summary.total_clients, 1);
    assert.equal(wsPopBody.summary.total_transaction_volume_cents, 500_000);
    // Ensure real client PII is NOT exposed in /locations summary
    assert.equal(JSON.stringify(wsPopBody).includes('rohan@mehtacorp.example'), false);
    assert.equal(JSON.stringify(wsPopBody).includes('APAC Advisory Fee'), false);

    // 6. Cross-tenant IDOR: User B cannot read User A's workspace hub sensitive records even with User B's clearance token
    const authB = await fetch(`${baseUrl}/locations/authorize-sensitive`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'GeoOther!2026' }),
    });
    const { clearance_token: clearanceB } = (await authB.json()) as { clearance_token: string };
    const idorSensitive = await fetch(`${baseUrl}/locations/${wsHub.id}/sensitive?mode=workspace`, {
      headers: { Authorization: `Bearer ${tokenB}`, 'X-Geo-Clearance': clearanceB },
    });
    assert.equal(idorSensitive.status, 404);

    // 7. Restricted workspace role ('Financial Analyst') blocks unlocking & accessing sensitive details
    const restrictedWsRes = await fetch(`${baseUrl}/workspaces`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Audit Read-Only Desk', role_label: 'Financial Analyst' }),
    });
    assert.equal(restrictedWsRes.status, 201);

    const restrictedLocs = await fetch(`${baseUrl}/locations?mode=demonstration`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const restrictedLocsBody = (await restrictedLocs.json()) as { access_policy: { authorized: boolean } };
    assert.equal(restrictedLocsBody.access_policy.authorized, false);

    const deniedUnlock = await fetch(`${baseUrl}/locations/authorize-sensitive`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: passA }),
    });
    assert.equal(deniedUnlock.status, 403);

    // Even reusing previous workspace's clearance token fails on restricted workspace
    const reusedTokenDenied = await fetch(`${baseUrl}/locations/${firstDemoId}/sensitive?mode=demonstration`, {
      headers: { Authorization: `Bearer ${tokenA}`, 'X-Geo-Clearance': clearanceA },
    });
    assert.equal(reusedTokenDenied.status, 403);

    // Cleanup test users
    db.prepare('DELETE FROM users WHERE email IN (?, ?)').run(emailA, emailB);
  } finally {
    await close();
  }
});
