export type GeoNetworkMode = 'demonstration' | 'workspace';

export interface RawGeoLocation {
  id: number;
  name: string;
  city: string;
  country: string;
  region: string;
  office_type: string;
  latitude: number;
  longitude: number;
  client_count: number;
  managed_assets_cents: number;
  active_accounts: number;
  address?: string;
  transaction_volume_cents?: number;
  summary?: string;
  recent_activity_json?: string;
}

export interface GeoAccessPolicy {
  authorized: boolean;
  clearance_tier: 'authorized_executive' | 'restricted_aggregate';
  role_label: string;
  reason: string;
}

export interface PublicGeoLocation {
  id: number;
  name: string;
  city: string;
  country: string;
  region: string;
  office_type: string;
  latitude: number;
  longitude: number;
  client_count: number;
  managed_assets_cents: number;
  active_accounts: number;
  transaction_volume_cents: number;
  share_of_aum_pct: number;
  turnover_pct: number;
  avg_aum_per_client_cents: number;
  masked_location_label: string;
  summary: string;
  redacted_activity_count: number;
}

export interface RegionalGeoBreakdown {
  region: string;
  hub_count: number;
  client_count: number;
  active_accounts: number;
  managed_assets_cents: number;
  transaction_volume_cents: number;
  share_pct: number;
  turnover_pct: number;
  avg_aum_per_client_cents: number;
}

export interface GeoCorridor {
  id: string;
  from_id: number;
  to_id: number;
  label: string;
  from_city: string;
  to_city: string;
  from_coords: [number, number];
  to_coords: [number, number];
  fx_pair: string;
  corridor_volume_cents: number;
  avg_settlement_hours: number;
}

export interface GeoInsight {
  id: string;
  title: string;
  metric: string;
  detail: string;
  tone: 'positive' | 'neutral' | 'warning';
}

export interface GeoBiDashboardPayload {
  mode: GeoNetworkMode;
  is_demo_data: boolean;
  summary: {
    total_hubs: number;
    branch_and_hq_count: number;
    total_accounts: number;
    total_clients: number;
    total_managed_assets_cents: number;
    total_transaction_volume_cents: number;
    capital_turnover_pct: number;
    avg_aum_per_client_cents: number;
    concentration_risk: {
      top_region: string;
      top_region_share_pct: number;
      top_hub: string;
      top_hub_share_pct: number;
      status: 'none' | 'balanced' | 'elevated' | 'concentrated';
    };
  };
  regional_breakdown: RegionalGeoBreakdown[];
  corridors: GeoCorridor[];
  insights: GeoInsight[];
  locations: PublicGeoLocation[];
}

export interface SensitiveGeoTransaction {
  id: number | string;
  reference_code: string;
  title: string;
  category: string;
  amount_cents: number;
  type: string;
  payment_method: string;
  status: string;
  occurred_at: string;
  account_name?: string;
}

export interface SensitiveGeoClient {
  id: number | string;
  client_code: string;
  name: string;
  email: string;
  company: string;
  account_type: string;
  managed_assets_cents: number;
  status: string;
}

export interface SensitiveHubDetailsPayload {
  location_id: number;
  hub_name: string;
  city: string;
  country: string;
  region: string;
  full_address: string;
  is_demonstration: boolean;
  transactions: SensitiveGeoTransaction[];
  clients: SensitiveGeoClient[];
}

const AUTHORIZED_GEO_ROLES = new Set([
  'managing director',
  'chief financial officer',
  'cfo',
  'ceo',
  'chief executive officer',
  'owner',
  'admin',
  'administrator',
  'treasury controller',
  'treasury director',
  'vp portfolio strategy',
  'portfolio manager',
  'head of treasury',
]);

export function isAuthorizedGeoRole(roleLabel: string | null | undefined): boolean {
  if (!roleLabel || typeof roleLabel !== 'string') return false;
  return AUTHORIZED_GEO_ROLES.has(roleLabel.trim().toLowerCase());
}

export function getGeoAccessPolicy(params: {
  roleLabel?: string | null;
  accountStatus?: string | null;
  emailVerified?: number | null;
}): GeoAccessPolicy {
  const role = (params.roleLabel || 'Viewer').trim() || 'Viewer';
  if (params.accountStatus && params.accountStatus !== 'active') {
    return {
      authorized: false,
      clearance_tier: 'restricted_aggregate',
      role_label: role,
      reason: 'Active account status is required for sensitive geographic intelligence.',
    };
  }
  if (params.emailVerified === 0) {
    return {
      authorized: false,
      clearance_tier: 'restricted_aggregate',
      role_label: role,
      reason: 'Email verification is required before viewing client or transaction records.',
    };
  }
  if (!isAuthorizedGeoRole(role)) {
    return {
      authorized: false,
      clearance_tier: 'restricted_aggregate',
      role_label: role,
      reason: `Workspace role "${role}" is restricted to aggregate regional insights only.`,
    };
  }
  return {
    authorized: true,
    clearance_tier: 'authorized_executive',
    role_label: role,
    reason: 'Authorized for regional transaction & client intelligence upon session verification.',
  };
}

export function maskPersonName(raw: string): string {
  const parts = raw.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '***';
  return parts.map((p) => `${p[0]}${'*'.repeat(Math.max(2, Math.min(5, p.length - 1)))}`).join(' ');
}

export function maskAddressSummary(city: string, country: string): string {
  return `${city}, ${country} (Address masked until authorized)`;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function parseActivityCount(jsonStr: string | undefined): number {
  if (!jsonStr) return 0;
  try {
    const parsed = JSON.parse(jsonStr);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

export function buildGeoBiDashboard(params: {
  locations: RawGeoLocation[];
  mode: GeoNetworkMode;
}): GeoBiDashboardPayload {
  const { locations, mode } = params;
  const totalAssets = locations.reduce((acc, l) => acc + Math.max(0, Number(l.managed_assets_cents) || 0), 0);
  const totalVolume = locations.reduce((acc, l) => acc + Math.max(0, Number(l.transaction_volume_cents) || 0), 0);
  const totalAccounts = locations.reduce((acc, l) => acc + Math.max(0, Number(l.active_accounts) || 0), 0);
  const totalClients = locations.reduce((acc, l) => acc + Math.max(0, Number(l.client_count) || 0), 0);
  const branchAndHqCount = locations.filter(
    (l) => l.office_type === 'Branch' || l.office_type === 'Headquarters'
  ).length;

  const publicLocations: PublicGeoLocation[] = locations.map((l) => {
    const aum = Math.max(0, Number(l.managed_assets_cents) || 0);
    const vol = Math.max(0, Number(l.transaction_volume_cents) || 0);
    const clients = Math.max(0, Number(l.client_count) || 0);
    return {
      id: l.id,
      name: l.name,
      city: l.city,
      country: l.country,
      region: l.region,
      office_type: l.office_type,
      latitude: l.latitude,
      longitude: l.longitude,
      client_count: clients,
      managed_assets_cents: aum,
      active_accounts: Math.max(0, Number(l.active_accounts) || 0),
      transaction_volume_cents: vol,
      share_of_aum_pct: totalAssets > 0 ? round1((aum / totalAssets) * 100) : 0,
      turnover_pct: aum > 0 ? round1((vol / aum) * 100) : 0,
      avg_aum_per_client_cents: clients > 0 ? Math.round(aum / clients) : 0,
      masked_location_label: maskAddressSummary(l.city, l.country),
      summary: l.summary || '',
      redacted_activity_count: parseActivityCount(l.recent_activity_json),
    };
  });

  const regionMap = new Map<
    string,
    {
      hub_count: number;
      client_count: number;
      active_accounts: number;
      managed_assets_cents: number;
      transaction_volume_cents: number;
    }
  >();

  for (const loc of publicLocations) {
    const cur = regionMap.get(loc.region) || {
      hub_count: 0,
      client_count: 0,
      active_accounts: 0,
      managed_assets_cents: 0,
      transaction_volume_cents: 0,
    };
    cur.hub_count += 1;
    cur.client_count += loc.client_count;
    cur.active_accounts += loc.active_accounts;
    cur.managed_assets_cents += loc.managed_assets_cents;
    cur.transaction_volume_cents += loc.transaction_volume_cents;
    regionMap.set(loc.region, cur);
  }

  const regionalBreakdown: RegionalGeoBreakdown[] = Array.from(regionMap.entries())
    .map(([region, stats]) => ({
      region,
      hub_count: stats.hub_count,
      client_count: stats.client_count,
      active_accounts: stats.active_accounts,
      managed_assets_cents: stats.managed_assets_cents,
      transaction_volume_cents: stats.transaction_volume_cents,
      share_pct: totalAssets > 0 ? round1((stats.managed_assets_cents / totalAssets) * 100) : 0,
      turnover_pct:
        stats.managed_assets_cents > 0
          ? round1((stats.transaction_volume_cents / stats.managed_assets_cents) * 100)
          : 0,
      avg_aum_per_client_cents:
        stats.client_count > 0 ? Math.round(stats.managed_assets_cents / stats.client_count) : 0,
    }))
    .sort((a, b) => b.managed_assets_cents - a.managed_assets_cents);

  const topRegion = regionalBreakdown[0];
  const sortedHubsByAum = [...publicLocations].sort((a, b) => b.managed_assets_cents - a.managed_assets_cents);
  const topHub = sortedHubsByAum[0];

  let concentrationStatus: 'none' | 'balanced' | 'elevated' | 'concentrated' = 'none';
  if (totalAssets > 0 && topRegion && topHub) {
    if (topHub.share_of_aum_pct >= 50 || topRegion.share_pct >= 65) {
      concentrationStatus = 'concentrated';
    } else if (topHub.share_of_aum_pct >= 35 || topRegion.share_pct >= 50) {
      concentrationStatus = 'elevated';
    } else {
      concentrationStatus = 'balanced';
    }
  }

  const corridors: GeoCorridor[] = [];
  if (mode === 'demonstration' && publicLocations.length >= 2) {
    const byCity = new Map(publicLocations.map((l) => [l.city.toLowerCase(), l]));
    const specs: Array<{ from: string; to: string; fx: string; share: number; hours: number }> = [
      { from: 'new york', to: 'london', fx: 'USD / GBP', share: 0.38, hours: 1.4 },
      { from: 'london', to: 'zurich', fx: 'GBP / CHF', share: 0.28, hours: 0.9 },
      { from: 'new york', to: 'singapore', fx: 'USD / SGD', share: 0.32, hours: 2.1 },
      { from: 'singapore', to: 'tokyo', fx: 'SGD / JPY', share: 0.25, hours: 1.2 },
      { from: 'san francisco', to: 'new york', fx: 'USD / USD', share: 0.34, hours: 0.4 },
    ];
    for (const spec of specs) {
      const a = byCity.get(spec.from);
      const b = byCity.get(spec.to);
      if (a && b) {
        const corridorVol = Math.round(Math.min(a.transaction_volume_cents, b.transaction_volume_cents) * spec.share);
        corridors.push({
          id: `${a.id}-${b.id}`,
          from_id: a.id,
          to_id: b.id,
          label: `${a.city} ↔ ${b.city}`,
          from_city: a.city,
          to_city: b.city,
          from_coords: [a.latitude, a.longitude],
          to_coords: [b.latitude, b.longitude],
          fx_pair: spec.fx,
          corridor_volume_cents: corridorVol,
          avg_settlement_hours: spec.hours,
        });
      }
    }
  } else if (mode === 'workspace' && publicLocations.length >= 2) {
    const anchor =
      publicLocations.find((l) => l.office_type === 'Headquarters') || sortedHubsByAum[0];
    for (const peer of publicLocations) {
      if (peer.id === anchor.id) continue;
      corridors.push({
        id: `${anchor.id}-${peer.id}`,
        from_id: anchor.id,
        to_id: peer.id,
        label: `${anchor.city} ↔ ${peer.city}`,
        from_city: anchor.city,
        to_city: peer.city,
        from_coords: [anchor.latitude, anchor.longitude],
        to_coords: [peer.latitude, peer.longitude],
        fx_pair: 'Treasury Rail',
        corridor_volume_cents: Math.round(Math.min(anchor.transaction_volume_cents, peer.transaction_volume_cents) * 0.3),
        avg_settlement_hours: 1.5,
      });
    }
  }

  const insights: GeoInsight[] = [];
  if (publicLocations.length > 0) {
    const highestVelocity = [...publicLocations].sort((a, b) => b.turnover_pct - a.turnover_pct)[0];
    if (highestVelocity && highestVelocity.turnover_pct > 0) {
      insights.push({
        id: 'velocity-leader',
        title: 'Highest Liquidity Velocity',
        metric: `${highestVelocity.city} · ${highestVelocity.turnover_pct}%`,
        detail: `${highestVelocity.name} leads capital turnover across active regional hubs.`,
        tone: 'positive',
      });
    }

    const highestDensity = [...publicLocations].sort(
      (a, b) => b.avg_aum_per_client_cents - a.avg_aum_per_client_cents
    )[0];
    if (highestDensity && highestDensity.avg_aum_per_client_cents > 0) {
      insights.push({
        id: 'mandate-density',
        title: 'Peak Mandate Density',
        metric: `${highestDensity.city}`,
        detail: `Highest average managed assets per client mandate (${highestDensity.client_count} clients).`,
        tone: 'neutral',
      });
    }

    if (topRegion && totalAssets > 0) {
      insights.push({
        id: 'concentration-posture',
        title: 'Geographic Concentration',
        metric: `${topRegion.region} · ${topRegion.share_pct}%`,
        detail:
          concentrationStatus === 'concentrated'
            ? `Over half of managed assets sit in one hub/region. Consider regional rebalancing.`
            : concentrationStatus === 'elevated'
              ? `Primary region holds ${topRegion.share_pct}% of network AUM; secondary corridors remain active.`
              : `Well-diversified distribution across ${regionalBreakdown.length} active geographic regions.`,
        tone: concentrationStatus === 'concentrated' ? 'warning' : 'positive',
      });
    }
  }

  return {
    mode,
    is_demo_data: mode === 'demonstration',
    summary: {
      total_hubs: publicLocations.length,
      branch_and_hq_count: branchAndHqCount,
      total_accounts: totalAccounts,
      total_clients: totalClients,
      total_managed_assets_cents: totalAssets,
      total_transaction_volume_cents: totalVolume,
      capital_turnover_pct: totalAssets > 0 ? round1((totalVolume / totalAssets) * 100) : 0,
      avg_aum_per_client_cents: totalClients > 0 ? Math.round(totalAssets / totalClients) : 0,
      concentration_risk: {
        top_region: topRegion?.region || 'None',
        top_region_share_pct: topRegion?.share_pct || 0,
        top_hub: topHub?.name || 'None',
        top_hub_share_pct: topHub?.share_of_aum_pct || 0,
        status: concentrationStatus,
      },
    },
    regional_breakdown: regionalBreakdown,
    corridors,
    insights,
    locations: publicLocations,
  };
}

const DEMO_SENSITIVE_BY_CITY: Record<
  string,
  {
    transactions: SensitiveGeoTransaction[];
    clients: SensitiveGeoClient[];
  }
> = {
  'new york': {
    transactions: [
      {
        id: 'd-ny-1',
        reference_code: 'TXN-NY-90812',
        title: 'Northstar Sovereign Custody Sweep',
        category: 'Institutional Settlement',
        amount_cents: 485000000,
        type: 'deposit',
        payment_method: 'SWIFT MT103',
        status: 'completed',
        occurred_at: '2026-12-19T14:30:00.000Z',
        account_name: 'NY Reserve Clearing #4401',
      },
      {
        id: 'd-ny-2',
        reference_code: 'TXN-NY-90809',
        title: 'Auvrenta Fedwire Treasury Rebalance',
        category: 'Liquidity Management',
        amount_cents: 192000000,
        type: 'transfer',
        payment_method: 'Fedwire',
        status: 'completed',
        occurred_at: '2026-12-17T18:10:00.000Z',
        account_name: 'NY Operating Command #1009',
      },
    ],
    clients: [
      {
        id: 'c-ny-1',
        client_code: 'CL-NY-401',
        name: 'Marcus Sterling (Demo)',
        email: 'm.sterling@northstar-demo.example',
        company: 'Northstar Endowment Trust',
        account_type: 'Institutional Custody',
        managed_assets_cents: 1450000000,
        status: 'vip',
      },
      {
        id: 'c-ny-2',
        client_code: 'CL-NY-418',
        name: 'Claire Bennett (Demo)',
        email: 'c.bennett@hudsonbay-demo.example',
        company: 'Hudson Bay Treasury Corp',
        account_type: 'Corporate Treasury',
        managed_assets_cents: 820000000,
        status: 'active',
      },
    ],
  },
  london: {
    transactions: [
      {
        id: 'd-lon-1',
        reference_code: 'TXN-LON-77120',
        title: 'Sterling Reserve FX Hedge Settlement',
        category: 'FX Clearing',
        amount_cents: 240000000,
        type: 'transfer',
        payment_method: 'CHAPS',
        status: 'completed',
        occurred_at: '2026-12-18T11:20:00.000Z',
        account_name: 'EMEA FX Desk #2210',
      },
      {
        id: 'd-lon-2',
        reference_code: 'TXN-LON-77105',
        title: 'SEPA Cross-Border Vendor Disbursement',
        category: 'Corporate Operations',
        amount_cents: 84500000,
        type: 'expense',
        payment_method: 'SEPA Instant',
        status: 'completed',
        occurred_at: '2026-12-15T09:45:00.000Z',
        account_name: 'EMEA Clearing EUR #2218',
      },
    ],
    clients: [
      {
        id: 'c-lon-1',
        client_code: 'CL-LON-209',
        name: 'Oliver Grant (Demo)',
        email: 'o.grant@thamescap-demo.example',
        company: 'Thames Institutional Capital',
        account_type: 'FX & Liquidity',
        managed_assets_cents: 980000000,
        status: 'vip',
      },
    ],
  },
  zurich: {
    transactions: [
      {
        id: 'd-zur-1',
        reference_code: 'TXN-ZUR-55102',
        title: 'Swiss Confederation Bond Coupon Tranche',
        category: 'Fixed Income Yield',
        amount_cents: 190000000,
        type: 'income',
        payment_method: 'SIC Clearing',
        status: 'completed',
        occurred_at: '2026-12-16T10:05:00.000Z',
        account_name: 'Alpine Private Vault #8801',
      },
    ],
    clients: [
      {
        id: 'c-zur-1',
        client_code: 'CL-ZUR-112',
        name: 'Lukas Meyer (Demo)',
        email: 'l.meyer@alpineholdings-demo.example',
        company: 'Alpine Holdings AG',
        account_type: 'Sovereign Fixed Income',
        managed_assets_cents: 1120000000,
        status: 'vip',
      },
    ],
  },
  singapore: {
    transactions: [
      {
        id: 'd-sg-1',
        reference_code: 'TXN-SGP-33491',
        title: 'ASEAN Trade Corridor Treasury Clearing',
        category: 'Trade Finance',
        amount_cents: 310000000,
        type: 'deposit',
        payment_method: 'FAST / MEPS+',
        status: 'completed',
        occurred_at: '2026-12-20T06:15:00.000Z',
        account_name: 'APAC Multi-Currency #3310',
      },
    ],
    clients: [
      {
        id: 'c-sg-1',
        client_code: 'CL-SGP-504',
        name: 'Mei Lin Tan (Demo)',
        email: 'ml.tan@merliontreasury-demo.example',
        company: 'Merlion Logistics Group',
        account_type: 'APAC Liquidity Pool',
        managed_assets_cents: 760000000,
        status: 'vip',
      },
    ],
  },
};

export function buildDemoHubSensitiveDetails(loc: RawGeoLocation): SensitiveHubDetailsPayload {
  const cityKey = loc.city.trim().toLowerCase();
  const specific = DEMO_SENSITIVE_BY_CITY[cityKey];

  let parsedNotes: string[] = [];
  if (loc.recent_activity_json) {
    try {
      const arr = JSON.parse(loc.recent_activity_json);
      if (Array.isArray(arr)) parsedNotes = arr.map(String);
    } catch {
      parsedNotes = [];
    }
  }

  const fallbackTx: SensitiveGeoTransaction[] = parsedNotes.map((note, idx) => ({
    id: `demo-note-${loc.id}-${idx}`,
    reference_code: `TXN-DEMO-${loc.id}0${idx + 1}`,
    title: note,
    category: 'Regional Treasury',
    amount_cents: Math.round((loc.transaction_volume_cents || 100000000) / Math.max(1, parsedNotes.length * 4)),
    type: 'deposit',
    payment_method: 'Institutional Wire',
    status: 'completed',
    occurred_at: new Date(Date.now() - (idx + 1) * 86_400_000).toISOString(),
    account_name: `${loc.city} Clearing Desk`,
  }));

  const fallbackClient: SensitiveGeoClient[] = [
    {
      id: `demo-client-${loc.id}`,
      client_code: `CL-DEMO-${loc.id}01`,
      name: `${loc.city} Mandate Representative (Demo)`,
      email: `desk.${loc.city.toLowerCase().replace(/\s+/g, '')}@aurelis-demo.example`,
      company: `${loc.city} Institutional Partner`,
      account_type: loc.office_type,
      managed_assets_cents: Math.round((loc.managed_assets_cents || 0) * 0.22),
      status: 'active',
    },
  ];

  return {
    location_id: loc.id,
    hub_name: loc.name,
    city: loc.city,
    country: loc.country,
    region: loc.region,
    full_address: loc.address || `${loc.city}, ${loc.country}`,
    is_demonstration: true,
    transactions: specific?.transactions ?? fallbackTx,
    clients: specific?.clients ?? fallbackClient,
  };
}
