import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Check,
  Eye,
  EyeOff,
  Globe,
  Layers,
  Lock,
  MapPin,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiClient, ApiError } from '../api/client';
import type {
  Account,
  Client,
  GeoBiDashboardResponse,
  OfficeLocation,
  SensitiveGeoDetailsResponse,
} from '../types';
import { formatCents, formatCentsExact } from '../utils/finance';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { AURELIS_EASE, MotionCard, MotionSection } from '../components/MotionPrimitives';
import { LiquidTabs } from '../components/OpticalGlass';
import { DisabledHint, FieldLabel } from '../components/FormPrimitives';
import { useDebounce } from '../hooks/usePerceivedPerf';
import { useScrollRestoration, useSessionState } from '../hooks/usePreservedListState';
import { matchesForgivingSearch, normalizeSearchQuery } from '../utils/search';
import {
  HubPlaceAutocomplete,
  NetworkGoogleMap,
  type CameraTarget,
  type ResolvedHubPlace,
} from '../components/NetworkGoogleMap';
import { PageHeader } from '../components/DesignPrimitives';
import { AppSelect } from '../components/AppSelect';
import { resolveDedicatedMapsApiKey } from '../lib/mapsSecurity';

const GOOGLE_MAPS_LIBRARIES = ['places', 'marker', 'maps'];

const MODE_OPTIONS = [
  { id: 'demonstration', label: 'Demonstration Network' },
  { id: 'workspace', label: 'Workspace Live Network' },
] as const;

const TYPE_FILTERS = [
  { id: 'all', label: 'All hubs' },
  { id: 'Headquarters', label: 'Headquarters' },
  { id: 'Regional Office', label: 'Regional' },
  { id: 'Branch', label: 'Branches' },
  { id: 'Client Distribution', label: 'Client Desks' },
] as const;

const LAYER_OPTIONS = [
  { id: 'aum', label: 'AUM Weight' },
  { id: 'volume', label: 'Clearing Velocity' },
  { id: 'clients', label: 'Client Density' },
] as const;

const CITY_COORDINATE_PRESETS: Array<{
  label: string;
  city: string;
  country: string;
  region: string;
  lat: number;
  lng: number;
}> = [
  { label: 'New York, US', city: 'New York', country: 'United States', region: 'North America', lat: 40.758, lng: -73.9855 },
  { label: 'London, UK', city: 'London', country: 'United Kingdom', region: 'Europe', lat: 51.5145, lng: -0.0906 },
  { label: 'Zurich, CH', city: 'Zurich', country: 'Switzerland', region: 'Europe', lat: 47.3769, lng: 8.5417 },
  { label: 'Singapore, SG', city: 'Singapore', country: 'Singapore', region: 'Asia-Pacific', lat: 1.2801, lng: 103.8509 },
  { label: 'Mumbai, IN', city: 'Mumbai', country: 'India', region: 'Asia-Pacific', lat: 19.076, lng: 72.8777 },
  { label: 'Tokyo, JP', city: 'Tokyo', country: 'Japan', region: 'Asia-Pacific', lat: 35.6812, lng: 139.7671 },
  { label: 'Frankfurt, DE', city: 'Frankfurt', country: 'Germany', region: 'Europe', lat: 50.1109, lng: 8.6821 },
];

type MapMetricLayer = 'aum' | 'volume' | 'clients';

export function NetworkMapPage() {
  const {
    apiKey: mapsApiKey,
    sharedKeyRejected: mapsKeySharedRejected,
  } = resolveDedicatedMapsApiKey(
    import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined
  );
  const [cameraTarget, setCameraTarget] = useState<CameraTarget | null>(null);

  const [networkMode, setNetworkMode] = useSessionState<'demonstration' | 'workspace'>(
    'network.mode',
    'demonstration'
  );
  const [dashboard, setDashboard] = useState<GeoBiDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [selectedLocId, setSelectedLocId] = useState<number | null>(null);
  const [typeFilter, setTypeFilter] = useSessionState<string>('network.type', 'all');
  const [metricLayer, setMetricLayer] = useSessionState<MapMetricLayer>('network.layer', 'aum');
  const [showCorridors, setShowCorridors] = useSessionState<boolean>('network.corridors', true);
  const [searchQuery, setSearchQuery] = useSessionState<string>('network.search', '');

  // Privacy & Access Control State (kept strictly in JS memory, cleared on lock/unmount/mode switch)
  const [clearanceToken, setClearanceToken] = useState<string | null>(null);
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [sensitiveLoading, setSensitiveLoading] = useState(false);
  const [sensitiveError, setSensitiveError] = useState('');
  const [sensitiveDetails, setSensitiveDetails] = useState<SensitiveGeoDetailsResponse | null>(null);

  // Add Workspace Hub modal state
  const [hubModalOpen, setHubModalOpen] = useState(false);
  const [hubName, setHubName] = useState('');
  const [hubCity, setHubCity] = useState('New York');
  const [hubCountry, setHubCountry] = useState('United States');
  const [hubRegion, setHubRegion] = useState('North America');
  const [hubType, setHubType] = useState<'Headquarters' | 'Regional Office' | 'Branch' | 'Client Distribution'>('Branch');
  const [hubLat, setHubLat] = useState('40.758');
  const [hubLng, setHubLng] = useState('-73.9855');
  const [hubAddress, setHubAddress] = useState('');
  const [hubSummary, setHubSummary] = useState('');
  const [workspaceAccounts, setWorkspaceAccounts] = useState<Account[]>([]);
  const [workspaceClients, setWorkspaceClients] = useState<Client[]>([]);
  const [selectedAccountIds, setSelectedAccountIds] = useState<number[]>([]);
  const [selectedClientIds, setSelectedClientIds] = useState<number[]>([]);
  const [savingHub, setSavingHub] = useState(false);

  const debouncedSearch = useDebounce(searchQuery, 140);
  const normalizedSearch = normalizeSearchQuery(debouncedSearch);
  const { user, workspace } = useAuth();
  const { resolvedTheme } = useTheme();
  const { pushToast } = useToast();
  const currency = user?.currency_preference || 'USD';

  useScrollRestoration('network', !loading);

  const loadNetworkBi = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await apiClient.get<GeoBiDashboardResponse>(`/locations?mode=${networkMode}`);
      setDashboard(res);
      setSelectedLocId((prev) => {
        if (prev && res.locations.some((l) => l.id === prev)) return prev;
        return res.locations[0]?.id ?? null;
      });
    } catch (err) {
      const msg = err instanceof ApiError ? err.detail : 'Could not load geographical intelligence.';
      setLoadError(msg);
      pushToast({ title: 'Network Map Error', description: msg, variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [networkMode, pushToast]);

  useEffect(() => {
    loadNetworkBi();
  }, [loadNetworkBi]);

  // Clear sensitive clearance & cached sensitive records when workspace changes or component unmounts
  useEffect(() => {
    setClearanceToken(null);
    setSensitiveDetails(null);
    setSensitiveError('');
  }, [workspace?.id, networkMode]);

  const locations = dashboard?.locations ?? [];
  const accessPolicy = dashboard?.access_policy;
  const corridors = dashboard?.corridors ?? [];
  const regionalBreakdown = dashboard?.regional_breakdown ?? [];
  const insights = dashboard?.insights ?? [];

  const visible = useMemo(() => {
    return locations.filter((l) => {
      if (typeFilter !== 'all' && l.office_type !== typeFilter) return false;
      if (
        normalizedSearch &&
        !matchesForgivingSearch(normalizedSearch, [l.name, l.city, l.country, l.region, l.office_type])
      ) {
        return false;
      }
      return true;
    });
  }, [locations, typeFilter, normalizedSearch]);

  const selectedLoc: OfficeLocation | null = useMemo(() => {
    if (visible.length === 0) return locations.find((l) => l.id === selectedLocId) ?? null;
    return visible.find((l) => l.id === selectedLocId) ?? visible[0];
  }, [visible, locations, selectedLocId]);

  // Fetch sensitive transactions + client info strictly when authorized & unlocked with clearance token
  useEffect(() => {
    if (!clearanceToken || !selectedLoc || !dashboard || dashboard.mode !== networkMode) {
      setSensitiveDetails(null);
      setSensitiveError('');
      return;
    }
    let active = true;
    setSensitiveLoading(true);
    setSensitiveError('');
    apiClient
      .get<SensitiveGeoDetailsResponse>(`/locations/${selectedLoc.id}/sensitive?mode=${networkMode}`, {
        headers: { 'X-Geo-Clearance': clearanceToken },
      })
      .then((res) => {
        if (!active) return;
        setSensitiveDetails(res);
      })
      .catch((err) => {
        if (!active) return;
        const msg = err instanceof ApiError ? err.detail : 'Unable to load authorized hub details.';
        setSensitiveError(msg);
        setSensitiveDetails(null);
        if (err instanceof ApiError && err.status === 403) {
          setClearanceToken(null);
        }
      })
      .finally(() => {
        if (active) setSensitiveLoading(false);
      });
    return () => {
      active = false;
    };
  }, [clearanceToken, selectedLoc, dashboard, networkMode]);

  const focusLocation = useCallback((loc: OfficeLocation) => {
    setSelectedLocId(loc.id);
    setCameraTarget((prev) => ({
      lat: loc.latitude,
      lng: loc.longitude,
      zoom: 5,
      seq: (prev?.seq ?? 0) + 1,
    }));
  }, []);

  const resetMapViewport = useCallback(() => {
    setCameraTarget((prev) => ({
      lat: 28,
      lng: 12,
      zoom: 2,
      seq: (prev?.seq ?? 0) + 1,
    }));
  }, []);

  const handleOpenAddHub = async () => {
    setHubModalOpen(true);
    try {
      const [acctRes, clientRes] = await Promise.all([
        apiClient.get<{ accounts: Account[] }>('/accounts'),
        apiClient.get<{ clients: Client[] }>('/clients'),
      ]);
      setWorkspaceAccounts(acctRes.accounts);
      setWorkspaceClients(clientRes.clients);
    } catch {
      // Non-blocking
    }
  };

  const handleCreateHub = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingHub(true);
    try {
      const res = await apiClient.post<{ location: { id: number } }>('/locations', {
        name: hubName.trim(),
        city: hubCity.trim(),
        country: hubCountry.trim(),
        region: hubRegion.trim(),
        office_type: hubType,
        latitude: Number(hubLat),
        longitude: Number(hubLng),
        address: hubAddress.trim(),
        summary: hubSummary.trim(),
        account_ids: selectedAccountIds,
        client_ids: selectedClientIds,
      });
      pushToast({ title: 'Regional hub added', description: `${hubName.trim()} mapped to workspace.` });
      setHubModalOpen(false);
      setHubName('');
      setHubAddress('');
      setHubSummary('');
      setSelectedAccountIds([]);
      setSelectedClientIds([]);
      setNetworkMode('workspace');
      await loadNetworkBi();
      setSelectedLocId(res.location.id);
    } catch (err) {
      pushToast({
        title: 'Unable to create hub',
        description: err instanceof ApiError ? err.detail : 'Check hub inputs.',
        variant: 'error',
      });
    } finally {
      setSavingHub(false);
    }
  };

  const handleDeleteHub = async (loc: OfficeLocation) => {
    try {
      await apiClient.delete(`/locations/${loc.id}`);
      pushToast({ title: 'Hub removed', description: `${loc.name} removed from workspace map.` });
      await loadNetworkBi();
    } catch (err) {
      pushToast({
        title: 'Delete failed',
        description: err instanceof ApiError ? err.detail : 'Could not delete hub.',
        variant: 'error',
      });
    }
  };

  const handleAuthorizeSensitive = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlocking(true);
    setUnlockError('');
    try {
      const res = await apiClient.post<{ clearance_token: string; role_label: string }>(
        '/locations/authorize-sensitive',
        { password: unlockPassword }
      );
      setClearanceToken(res.clearance_token);
      setUnlockPassword('');
      setUnlockModalOpen(false);
      pushToast({
        title: 'Privacy Clearance Verified',
        description: `Authorized financial & client details unlocked (${res.role_label}).`,
      });
    } catch (err) {
      setUnlockError(err instanceof ApiError ? err.detail : 'Authorization failed.');
    } finally {
      setUnlocking(false);
    }
  };

  const handleLockShield = () => {
    setClearanceToken(null);
    setSensitiveDetails(null);
    setSensitiveError('');
    pushToast({ title: 'Privacy Shield Locked', description: 'Sensitive client & transaction details re-masked.' });
  };

  const filteredSummary = useMemo(() => {
    const aum = visible.reduce((s, l) => s + l.managed_assets_cents, 0);
    const vol = visible.reduce((s, l) => s + l.transaction_volume_cents, 0);
    const accts = visible.reduce((s, l) => s + l.active_accounts, 0);
    const cls = visible.reduce((s, l) => s + l.client_count, 0);
    const turnover = aum > 0 ? Math.round((vol / aum) * 1000) / 10 : 0;
    const avgPerClient = cls > 0 ? Math.round(aum / cls) : 0;
    return { aum, vol, accts, cls, turnover, avgPerClient };
  }, [visible]);

  const regionChartData = useMemo(
    () =>
      regionalBreakdown.map((r) => ({
        region: r.region,
        assets: Math.round(r.managed_assets_cents / 100),
        volume: Math.round(r.transaction_volume_cents / 100),
        sharePct: r.share_pct,
        turnoverPct: r.turnover_pct,
      })),
    [regionalBreakdown]
  );

  const concentration = dashboard?.summary.concentration_risk;
  const isPrivacyUnlocked = Boolean(clearanceToken);

  const handleSelectHubPlace = useCallback(
    (resolved: ResolvedHubPlace) => {
      if (resolved.name && !hubName.trim()) setHubName(resolved.name);
      setHubCity(resolved.city);
      setHubCountry(resolved.country);
      setHubRegion(resolved.region);
      setHubLat(String(resolved.lat));
      setHubLng(String(resolved.lng));
      if (resolved.address) setHubAddress(resolved.address);
    },
    [hubName]
  );

  const content = (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        kicker="Global Liquidity Network"
        title="Geographical Financial Intelligence"
        subtitle="Connect regional treasury hubs, capital concentration, and clearing corridors with role-enforced privacy controls."
        actions={
          <>
            <LiquidTabs
              layoutId="network-mode-switch"
              size="sm"
              tabs={MODE_OPTIONS.map((m) => ({ id: m.id, label: m.label }))}
              value={networkMode}
              onChange={(val) => {
                const nextMode = val as 'demonstration' | 'workspace';
                if (nextMode === networkMode) return;
                setClearanceToken(null);
                setSensitiveDetails(null);
                setSensitiveError('');
                setSelectedLocId(null);
                setNetworkMode(nextMode);
              }}
            />

            {networkMode === 'demonstration' ? (
              <span className="text-xs text-[#636363] dark:text-[#A3A3A3] rounded-lg bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-1.5">
                Fictional demonstration network
              </span>
            ) : accessPolicy?.authorized ? (
              <button
                type="button"
                onClick={handleOpenAddHub}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-1.5 text-xs font-medium hover:opacity-90 transition-opacity"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Regional Hub</span>
              </button>
            ) : null}
          </>
        }
      />

      {/* Privacy & Access Control Status Strip */}
      <MotionSection
        delay={0.05}
        className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-4 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              !accessPolicy?.authorized
                ? 'bg-[#B83232]/10 text-[#B83232] dark:text-[#F07878]'
                : isPrivacyUnlocked
                  ? 'bg-[#186F50]/12 text-[#186F50] dark:text-[#54C99A]'
                  : 'bg-[#F5F5F3] dark:bg-[#222222] text-[#171717] dark:text-[#F5F5F5]'
            }`}
          >
            {!accessPolicy?.authorized ? (
              <ShieldAlert className="w-4 h-4" />
            ) : isPrivacyUnlocked ? (
              <ShieldCheck className="w-4 h-4" />
            ) : (
              <Lock className="w-4 h-4" />
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold">
                {!accessPolicy?.authorized
                  ? 'Restricted Role · Aggregate Geographic Intelligence Only'
                  : isPrivacyUnlocked
                    ? 'Authorized Clearance Active · Sensitive Details Visible'
                    : 'Privacy Shield Active · Client & Transaction Details Masked'}
              </span>
              {accessPolicy && (
                <span className="text-[11px] px-2 py-0.5 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3]">
                  Role: {accessPolicy.role_label}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
              {accessPolicy?.reason ||
                'Sensitive client identities and ledger transactions require verified authorization.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {accessPolicy?.authorized ? (
            isPrivacyUnlocked ? (
              <button
                type="button"
                onClick={handleLockShield}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-[#F5F5F3] dark:bg-[#222222] px-3.5 py-1.5 text-xs font-medium hover:opacity-90"
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>Lock Privacy Shield</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setUnlockError('');
                  setUnlockPassword('');
                  setUnlockModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-1.5 text-xs font-medium hover:opacity-90"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Reveal Authorized Details</span>
              </button>
            )
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B83232] dark:text-[#F07878] px-3 py-1">
              <Lock className="w-3.5 h-3.5" />
              <span>Clearance Required</span>
            </span>
          )}
        </div>
      </MotionSection>

      {/* 4 Geo-BI KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" data-testid="network-kpi-grid">
        <MotionCard
          index={0}
          hoverLift
          className="relative overflow-hidden rounded-[18px] bg-[#171717] dark:bg-[#191919] text-white border border-[#262626] dark:border-[#303030] p-5"
        >
          <div className="aurelis-accent-hairline absolute inset-x-0 top-0" />
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#A3A3A3]">Regional Managed Assets</p>
            <Building2 className="w-4 h-4 text-[#54C99A]" />
          </div>
          <p className="text-2xl font-semibold font-mono-num tabular-nums mt-2">
            {formatCents(filteredSummary.aum, currency, true)}
          </p>
          <p className="text-[11px] text-[#A3A3A3] mt-1.5">
            {visible.length} active hubs · {concentration && concentration.top_region !== 'None' ? `${concentration.top_region} (${concentration.top_region_share_pct}%)` : 'No regions mapped'}
          </p>
        </MotionCard>

        <MotionCard
          index={1}
          hoverLift
          className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">Clearing Volume &amp; Velocity</p>
            <Wallet className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3]" />
          </div>
          <p className="text-2xl font-semibold font-mono-num tabular-nums mt-2">
            {formatCents(filteredSummary.vol, currency, true)}
          </p>
          <p className="text-[11px] text-[#186F50] dark:text-[#54C99A] mt-1.5">
            {filteredSummary.turnover}% capital turnover ratio
          </p>
        </MotionCard>

        <MotionCard
          index={2}
          hoverLift
          className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">Accounts &amp; Client Mandates</p>
            <Users className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3]" />
          </div>
          <p className="text-2xl font-semibold font-mono-num tabular-nums mt-2">
            <AnimatedNumber value={filteredSummary.accts} formatter={(v) => Math.round(v).toLocaleString('en-US')} />
            <span className="text-sm font-normal text-[#636363] dark:text-[#A3A3A3]">
              {' '}
              / {filteredSummary.cls.toLocaleString('en-US')} clients
            </span>
          </p>
          <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-1.5">
            {filteredSummary.cls > 0
              ? `${formatCents(filteredSummary.avgPerClient, currency, true)} avg AUM / client`
              : 'No clients linked in scope'}
          </p>
        </MotionCard>

        <MotionCard
          index={3}
          hoverLift
          className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-5"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">Geographic Concentration</p>
            <Globe className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3]" />
          </div>
          <p className="text-2xl font-semibold font-mono-num tabular-nums mt-2">
            {concentration && concentration.top_hub_share_pct > 0
              ? `${concentration.top_hub_share_pct}%`
              : '0%'}
          </p>
          <p
            className={`text-[11px] mt-1.5 capitalize ${
              concentration?.status === 'concentrated'
                ? 'text-[#B83232] dark:text-[#F07878]'
                : concentration?.status === 'elevated'
                  ? 'text-[#8F610C] dark:text-[#E6BD72]'
                  : 'text-[#186F50] dark:text-[#54C99A]'
            }`}
          >
            {concentration?.status === 'none'
              ? 'No active hub concentration'
              : `${concentration?.status} posture · ${concentration?.top_hub}`}
          </p>
        </MotionCard>
      </div>

      {/* Filters, Search & Geo-BI Layer Bar */}
      <MotionSection
        delay={0.1}
        className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-4 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[210px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search hub, city, country, or region..."
              aria-label="Search network locations"
              className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] pl-9 pr-9 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear network search"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-lg inline-flex items-center justify-center text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <LiquidTabs
            layoutId="network-map-filters"
            size="sm"
            tabs={TYPE_FILTERS.map((f) => ({ id: f.id, label: f.label }))}
            value={typeFilter}
            onChange={setTypeFilter}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] text-[#636363] dark:text-[#A3A3A3] mr-1">
            <Layers className="w-3.5 h-3.5" />
            <span>Overlay:</span>
          </span>
          <LiquidTabs
            layoutId="network-metric-layer"
            size="sm"
            tabs={LAYER_OPTIONS.map((l) => ({ id: l.id, label: l.label }))}
            value={metricLayer}
            onChange={(val) => setMetricLayer(val as MapMetricLayer)}
          />
          <button
            type="button"
            aria-pressed={showCorridors}
            onClick={() => setShowCorridors((prev) => !prev)}
            className={`rounded-xl px-3 py-1.5 text-xs border transition-colors ${
              showCorridors
                ? 'bg-[#171717] text-white border-[#171717] dark:bg-[#F5F5F5] dark:text-[#171717] dark:border-[#F5F5F5]'
                : 'bg-[#F5F5F3] dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3] border-[#E6E6E3] dark:border-[#303030]'
            }`}
          >
            Corridors
          </button>
        </div>
      </MotionSection>

      {loadError && (
        <div className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#B83232]/40 dark:border-[#F07878]/40 p-5 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-[#B83232] dark:text-[#F07878]">
            <AlertTriangle className="w-4 h-4" />
            <span>{loadError}</span>
          </div>
          <button type="button" onClick={loadNetworkBi} className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3 py-1 text-xs">
            Retry
          </button>
        </div>
      )}

      {/* Main 12-Col Geo-BI Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left 8 Cols: Google Maps Intelligence Map + Regional Financial Chart + Strategic Insights */}
        <div className="lg:col-span-8 space-y-5">
          <MotionCard index={4} className="relative isolate rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] overflow-hidden">
            {mapsApiKey ? (
              <NetworkGoogleMap
                visibleLocations={visible}
                corridors={corridors}
                selectedLocationId={selectedLoc?.id ?? null}
                metricLayer={metricLayer}
                showCorridors={showCorridors}
                currency={currency}
                resolvedTheme={resolvedTheme}
                cameraTarget={cameraTarget}
                onSelectLocation={focusLocation}
                onResetViewport={resetMapViewport}
              />
            ) : (
              <div
                data-testid="google-network-map"
                className="w-full h-[430px] bg-[#E9E9E5] dark:bg-[#222222] flex flex-col items-center justify-center p-6 text-center"
              >
                <Globe className="w-8 h-8 text-[#636363] dark:text-[#A3A3A3] mb-2" />
                <p className="text-sm font-semibold">
                  {mapsKeySharedRejected
                    ? 'Dedicated Google Maps Key Required'
                    : 'Google Maps API Key Not Configured'}
                </p>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] max-w-md mt-1">
                  {mapsKeySharedRejected ? (
                    <>
                      <code className="font-mono-num">VITE_GOOGLE_MAPS_API_KEY</code> cannot reuse the Firebase Web API key. Provision a separate restricted Maps key.
                    </>
                  ) : (
                    <>
                      Configure <code className="font-mono-num">VITE_GOOGLE_MAPS_API_KEY</code> to render interactive Google Maps views and hub autocomplete.
                    </>
                  )}
                </p>
              </div>
            )}

            <div className="px-4 py-2.5 border-t border-[#E6E6E3] dark:border-[#303030] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
              <span>
                Pin scale: <strong className="text-[#171717] dark:text-[#F5F5F5]">{LAYER_OPTIONS.find((l) => l.id === metricLayer)?.label}</strong> · Geodesic lines show active cross-regional clearing corridors
              </span>
              <span>{corridors.length} corridors active</span>
            </div>

            {loading && (
              <div className="absolute inset-0 z-10 skeleton-box" aria-busy="true" aria-label="Loading map regions" />
            )}

            {!loading && networkMode === 'workspace' && locations.length === 0 && (
              <div className="absolute inset-0 z-[450] bg-white/90 dark:bg-[#191919]/90 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center">
                <Globe className="w-8 h-8 text-[#636363] dark:text-[#A3A3A3] mb-2" />
                <h2 className="text-base font-semibold">No workspace locations mapped yet</h2>
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] max-w-md mt-1">
                  Add your company&apos;s regional treasury hubs and link accounts or clients to track live geographic intelligence, or switch back to the Fictional Demonstration Network.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5 mt-4">
                  {accessPolicy?.authorized && (
                    <button
                      type="button"
                      onClick={handleOpenAddHub}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Regional Hub</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setNetworkMode('demonstration')}
                    className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                  >
                    Open Demonstration Network
                  </button>
                </div>
              </div>
            )}
          </MotionCard>

          {/* Regional Financial Intelligence Chart & Strategic Callouts */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
            <MotionCard index={5} className="md:col-span-7 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h2 className="text-base font-semibold tracking-[-0.015em]">Regional AUM vs Clearing Volume</h2>
                  <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                    Capital distribution and throughput by geographic region
                  </p>
                </div>
                <span className="text-[11px] font-mono-num tabular-nums text-[#186F50] dark:text-[#54C99A]">
                  {regionalBreakdown.length} regions
                </span>
              </div>

              {regionChartData.length === 0 ? (
                <div className="h-[210px] rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] flex items-center justify-center text-xs text-[#636363] dark:text-[#A3A3A3]">
                  Add regional hubs with linked balances to compare geographic performance.
                </div>
              ) : (
                <div className="h-[210px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={regionChartData} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={resolvedTheme === 'dark' ? '#2A2A2A' : '#E6E6E3'} vertical={false} />
                      <XAxis dataKey="region" tick={{ fontSize: 11, fill: resolvedTheme === 'dark' ? '#A3A3A3' : '#636363' }} axisLine={false} tickLine={false} />
                      <YAxis
                        tick={{ fontSize: 11, fill: resolvedTheme === 'dark' ? '#A3A3A3' : '#636363' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => (v >= 1_000_000 ? `$${(v / 1_000_000).toFixed(0)}M` : v >= 1_000 ? `$${(v / 1_000).toFixed(0)}k` : `$${v}`)}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: 12,
                          border: resolvedTheme === 'dark' ? '1px solid #303030' : '1px solid #E6E6E3',
                          fontSize: 12,
                          backgroundColor: resolvedTheme === 'dark' ? '#191919' : '#FFFFFF',
                          color: resolvedTheme === 'dark' ? '#F5F5F5' : '#171717',
                        }}
                        formatter={(val, name) => [
                          formatCentsExact(Math.round((Number(val) || 0) * 100), currency),
                          name === 'assets' ? 'Managed Assets' : 'Tx Volume',
                        ]}
                      />
                      <Bar dataKey="assets" fill={resolvedTheme === 'dark' ? '#F5F5F5' : '#171717'} radius={[6, 6, 0, 0]} />
                      <Bar dataKey="volume" fill={resolvedTheme === 'dark' ? '#54C99A' : '#186F50'} radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </MotionCard>

            <MotionCard index={6} className="md:col-span-5 rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold tracking-[-0.015em]">Geographic Intelligence Insights</h2>
                <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                  Derived directly from active regional metrics
                </p>
              </div>

              {insights.length === 0 ? (
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3] py-6 text-center">
                  Insights generate automatically once regional assets or volume exist.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {insights.map((ins) => (
                    <div
                      key={ins.id}
                      className="rounded-xl bg-[#F5F5F3]/75 dark:bg-[#222222]/60 border border-[#E6E6E3] dark:border-[#303030] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                          {ins.title}
                        </span>
                        <span
                          className={`text-[11px] font-semibold font-mono-num ${
                            ins.tone === 'warning'
                              ? 'text-[#B83232] dark:text-[#F07878]'
                              : ins.tone === 'positive'
                                ? 'text-[#186F50] dark:text-[#54C99A]'
                                : 'text-[#171717] dark:text-[#F5F5F5]'
                          }`}
                        >
                          {ins.metric}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] mt-1 leading-relaxed">
                        {ins.detail}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </MotionCard>
          </div>
        </div>

        {/* Right 4 Cols: Hub Directory + Financial Deep Dive + Access-Controlled Sensitive Records */}
        <div className="lg:col-span-4 space-y-4">
          <MotionCard index={7} className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 flex flex-col gap-2.5 max-h-[255px] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-[#E6E6E3] dark:border-[#303030]">
              <h2 className="text-base font-semibold tracking-[-0.015em]">Network Hubs ({visible.length})</h2>
              <Globe className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3]" />
            </div>

            {loading ? (
              <div className="space-y-2">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-14 rounded-xl skeleton-box" />
                ))}
              </div>
            ) : visible.length === 0 ? (
              <div className="py-5 text-center space-y-2.5">
                <p className="text-xs text-[#636363] dark:text-[#A3A3A3]">
                  No network hubs match your current filter.
                </p>
                {(typeFilter !== 'all' || searchQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      setTypeFilter('all');
                      setSearchQuery('');
                    }}
                    className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-1.5 text-xs font-medium hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            ) : (
              visible.map((loc) => {
                const active = selectedLoc?.id === loc.id;
                return (
                  <div key={loc.id} className="flex items-stretch gap-1.5">
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => focusLocation(loc)}
                      className={`flex-1 text-left rounded-xl p-3 border transition-colors ${
                        active
                          ? 'bg-[#171717] text-white dark:bg-[#222222] border-[#171717] dark:border-white/40 ring-2 ring-[#171717]/15 dark:ring-white/20'
                          : 'bg-[#F5F5F3]/70 dark:bg-[#222222]/60 border-[#E6E6E3] dark:border-[#303030] hover:border-[#171717]/30 dark:hover:border-[#505050]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold truncate inline-flex items-center gap-1.5">
                          {active && <Check className="w-3 h-3 shrink-0 text-[#54C99A]" />}
                          <span className="truncate">{loc.name}</span>
                        </span>
                        <span className="text-[11px] font-mono-num tabular-nums shrink-0 text-[#54C99A]">
                          {formatCents(loc.managed_assets_cents, currency, true)}
                        </span>
                      </div>
                      <p className={`text-[11px] mt-1 ${active ? 'text-[#A3A3A3]' : 'text-[#636363] dark:text-[#A3A3A3]'}`}>
                        {loc.city}, {loc.country} · {loc.share_of_aum_pct}% AUM
                      </p>
                    </button>

                    {networkMode === 'workspace' && accessPolicy?.authorized && (
                      <button
                        type="button"
                        onClick={() => handleDeleteHub(loc)}
                        aria-label={`Remove ${loc.name}`}
                        className="px-2.5 rounded-xl border border-[#E6E6E3] dark:border-[#303030] text-[#636363] dark:text-[#A3A3A3] hover:text-[#B83232] dark:hover:text-[#F07878]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </MotionCard>

          {selectedLoc && (
            <MotionCard index={8} className="rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6">
              <AnimatePresence mode="wait">
                <motion.div
                  key={`${networkMode}-${selectedLoc.id}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: AURELIS_EASE }}
                  className="space-y-4"
                >
                  <div>
                    <span className="text-[11px] font-medium text-[#186F50] dark:text-[#54C99A]">
                      {selectedLoc.office_type} · {selectedLoc.region}
                    </span>
                    <h3 className="text-base font-semibold mt-0.5">{selectedLoc.name}</h3>
                    <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] flex items-center gap-1 mt-1">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span>
                        {sensitiveDetails?.location_id === selectedLoc.id
                          ? sensitiveDetails.full_address
                          : selectedLoc.masked_location_label}
                      </span>
                    </p>
                  </div>

                  {selectedLoc.summary && (
                    <p className="text-xs text-[#636363] dark:text-[#A3A3A3] leading-relaxed">
                      {selectedLoc.summary}
                    </p>
                  )}

                  {/* Financial Ratios Grid (Aggregate, Always Safe) */}
                  <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#E6E6E3] dark:border-[#303030] text-xs">
                    <div className="rounded-xl bg-[#F5F5F3]/70 dark:bg-[#222222]/50 p-2.5">
                      <p className="text-[10px] text-[#636363] dark:text-[#A3A3A3]">Network AUM Share</p>
                      <p className="font-semibold font-mono-num mt-0.5">{selectedLoc.share_of_aum_pct}%</p>
                    </div>
                    <div className="rounded-xl bg-[#F5F5F3]/70 dark:bg-[#222222]/50 p-2.5">
                      <p className="text-[10px] text-[#636363] dark:text-[#A3A3A3]">Liquidity Turnover</p>
                      <p className="font-semibold font-mono-num mt-0.5">{selectedLoc.turnover_pct}%</p>
                    </div>
                    <div className="rounded-xl bg-[#F5F5F3]/70 dark:bg-[#222222]/50 p-2.5">
                      <p className="text-[10px] text-[#636363] dark:text-[#A3A3A3]">Accounts / Clients</p>
                      <p className="font-semibold font-mono-num mt-0.5">
                        {selectedLoc.active_accounts} / {selectedLoc.client_count}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#F5F5F3]/70 dark:bg-[#222222]/50 p-2.5">
                      <p className="text-[10px] text-[#636363] dark:text-[#A3A3A3]">Avg AUM / Client</p>
                      <p className="font-semibold font-mono-num mt-0.5">
                        {formatCents(selectedLoc.avg_aum_per_client_cents, currency, true)}
                      </p>
                    </div>
                  </div>

                  {/* Sensitive Financial Transactions & Client Records (Access-Controlled) */}
                  <div
                    className="pt-3 border-t border-[#E6E6E3] dark:border-[#303030] space-y-3"
                    data-testid="sensitive-geo-panel"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold flex items-center gap-1.5">
                        <Activity className="w-3.5 h-3.5 text-[#186F50] dark:text-[#54C99A]" />
                        <span>Authorized Transactions &amp; Clients</span>
                      </p>
                      {isPrivacyUnlocked ? (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-lg bg-[#186F50]/12 dark:bg-[#54C99A]/15 text-[#186F50] dark:text-[#54C99A]">
                          Unlocked
                        </span>
                      ) : (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-lg bg-[#F5F5F3] dark:bg-[#222222] text-[#636363] dark:text-[#A3A3A3]">
                          Masked
                        </span>
                      )}
                    </div>

                    {!isPrivacyUnlocked ? (
                      <div className="rounded-xl border border-dashed border-[#E6E6E3] dark:border-[#303030] p-4 text-center space-y-2.5">
                        <Lock className="w-5 h-5 mx-auto text-[#636363] dark:text-[#A3A3A3]" />
                        <p className="text-xs font-medium">
                          {accessPolicy?.authorized
                            ? `${selectedLoc.redacted_activity_count || 0} regional ledger entries & client mandates protected`
                            : 'Sensitive client & transaction records restricted'}
                        </p>
                        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                          {accessPolicy?.authorized
                            ? 'Verify your account password to temporarily unredact regional transactions and client details.'
                            : `Your current role (${accessPolicy?.role_label || 'Restricted'}) permits aggregate geographic intelligence only.`}
                        </p>
                        {accessPolicy?.authorized && (
                          <button
                            type="button"
                            onClick={() => {
                              setUnlockError('');
                              setUnlockPassword('');
                              setUnlockModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-3.5 py-1.5 text-xs font-medium"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Verify &amp; Reveal</span>
                          </button>
                        )}
                      </div>
                    ) : sensitiveLoading ? (
                      <div className="space-y-2">
                        <div className="h-12 rounded-xl skeleton-box" />
                        <div className="h-12 rounded-xl skeleton-box" />
                      </div>
                    ) : sensitiveError ? (
                      <div className="rounded-xl bg-[#B83232]/10 border border-[#B83232]/30 p-3 text-xs text-[#B83232] dark:text-[#F07878]">
                        {sensitiveError}
                      </div>
                    ) : sensitiveDetails ? (
                      <div className="space-y-3">
                        {/* Transactions */}
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                            Regional Transactions ({sensitiveDetails.transactions.length})
                          </p>
                          {sensitiveDetails.transactions.length === 0 ? (
                            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                              No transactions recorded on accounts linked to this hub.
                            </p>
                          ) : (
                            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                              {sensitiveDetails.transactions.map((tx) => (
                                <div
                                  key={tx.id}
                                  className="rounded-xl bg-[#F5F5F3]/80 dark:bg-[#222222]/60 border border-[#E6E6E3] dark:border-[#303030] p-2.5 text-[11px]"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold truncate">{tx.title}</span>
                                    <span className="font-mono-num font-semibold shrink-0 text-[#186F50] dark:text-[#54C99A]">
                                      {formatCents(tx.amount_cents, currency, true)}
                                    </span>
                                  </div>
                                  <p className="text-[10px] text-[#636363] dark:text-[#A3A3A3] mt-0.5">
                                    {tx.reference_code} · {tx.payment_method}
                                    {tx.account_name ? ` · ${tx.account_name}` : ''}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Sensitive Client Information */}
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-medium text-[#636363] dark:text-[#A3A3A3]">
                            Authorized Client Mandates ({sensitiveDetails.clients.length})
                          </p>
                          {sensitiveDetails.clients.length === 0 ? (
                            <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">
                              No clients assigned to this hub yet.
                            </p>
                          ) : (
                            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                              {sensitiveDetails.clients.map((cl) => (
                                <div
                                  key={cl.id}
                                  className="rounded-xl bg-[#F5F5F3]/80 dark:bg-[#222222]/60 border border-[#E6E6E3] dark:border-[#303030] p-2.5 text-[11px]"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold truncate">
                                      {cl.name} · {cl.company}
                                    </span>
                                    <span className="font-mono-num shrink-0">
                                      {formatCents(cl.managed_assets_cents, currency, true)}
                                    </span>
                                  </div>
                                  <p className="text-[10px] text-[#636363] dark:text-[#A3A3A3] mt-0.5 truncate">
                                    {cl.client_code} · {cl.email} · {cl.status.toUpperCase()}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </motion.div>
              </AnimatePresence>
            </MotionCard>
          )}
        </div>
      </div>

      {/* Password Authorization Modal for Sensitive Geo Details */}
      <AnimatePresence>
        {unlockModalOpen && (
          <div className="fixed inset-0 z-[1100] flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm">
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="geo-unlock-title"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-md rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="geo-unlock-title" className="text-base font-semibold tracking-[-0.015em]">
                    Verify Clearance for Sensitive Details
                  </h2>
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1">
                    Access to regional transaction counterparties and client PII is audited and expires automatically after 10 minutes.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close authorization modal"
                  onClick={() => setUnlockModalOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleAuthorizeSensitive} className="space-y-4">
                <div>
                  <FieldLabel htmlFor="geo-unlock-pw" required>
                    Account Password
                  </FieldLabel>
                  <input
                    id="geo-unlock-pw"
                    type="password"
                    autoFocus
                    value={unlockPassword}
                    onChange={(e) => setUnlockPassword(e.target.value)}
                    placeholder="Enter your Auvrenta password"
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3.5 py-2.5 text-sm"
                  />
                </div>

                {unlockError && (
                  <p className="text-xs text-[#B83232] dark:text-[#F07878]">{unlockError}</p>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setUnlockModalOpen(false)}
                    className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={unlocking || !unlockPassword}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-4 py-2 text-xs font-medium disabled:opacity-50"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>{unlocking ? 'Verifying...' : 'Authorize Access'}</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Add Workspace Regional Hub Modal */}
      <AnimatePresence>
        {hubModalOpen && (
          <div className="fixed inset-0 z-[1100] flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm">
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="add-hub-title"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="add-hub-title" className="text-base font-semibold tracking-[-0.015em]">
                    Map Workspace Regional Hub
                  </h2>
                  <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1">
                    Connect a geographic treasury hub to your live accounts and clients.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close hub modal"
                  onClick={() => setHubModalOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {mapsApiKey && <HubPlaceAutocomplete onSelectPlace={handleSelectHubPlace} />}

              <div className="flex flex-wrap gap-1.5">
                {CITY_COORDINATE_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setHubCity(p.city);
                      setHubCountry(p.country);
                      setHubRegion(p.region);
                      setHubLat(String(p.lat));
                      setHubLng(String(p.lng));
                      if (!hubName.trim()) setHubName(`${p.city} Treasury Hub`);
                    }}
                    className="rounded-lg bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-2.5 py-1 text-[11px] hover:border-[#171717]/40 dark:hover:border-[#505050]"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <form onSubmit={handleCreateHub} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabel htmlFor="hub-name" required>
                      Hub Name
                    </FieldLabel>
                    <input
                      id="hub-name"
                      value={hubName}
                      onChange={(e) => setHubName(e.target.value)}
                      placeholder="e.g. Mumbai Treasury Desk"
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="hub-type" required>
                      Hub Classification
                    </FieldLabel>
                    <AppSelect
                      id="hub-type"
                      value={hubType}
                      onChange={(e) =>
                        setHubType(
                          e.target.value as
                            | 'Headquarters'
                            | 'Regional Office'
                            | 'Branch'
                            | 'Client Distribution'
                        )
                      }
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    >
                      <option value="Headquarters">Headquarters</option>
                      <option value="Regional Office">Regional Office</option>
                      <option value="Branch">Branch</option>
                      <option value="Client Distribution">Client Distribution</option>
                    </AppSelect>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <FieldLabel htmlFor="hub-city" required>
                      City
                    </FieldLabel>
                    <input
                      id="hub-city"
                      value={hubCity}
                      onChange={(e) => setHubCity(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="hub-country" required>
                      Country
                    </FieldLabel>
                    <input
                      id="hub-country"
                      value={hubCountry}
                      onChange={(e) => setHubCountry(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="hub-region" required>
                      Region
                    </FieldLabel>
                    <input
                      id="hub-region"
                      value={hubRegion}
                      onChange={(e) => setHubRegion(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <FieldLabel htmlFor="hub-lat" required>
                      Latitude
                    </FieldLabel>
                    <input
                      id="hub-lat"
                      type="number"
                      step="any"
                      value={hubLat}
                      onChange={(e) => setHubLat(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="hub-lng" required>
                      Longitude
                    </FieldLabel>
                    <input
                      id="hub-lng"
                      type="number"
                      step="any"
                      value={hubLng}
                      onChange={(e) => setHubLng(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm font-mono-num"
                    />
                  </div>
                </div>

                <div>
                  <FieldLabel htmlFor="hub-address" optional>
                    Office Street Address (Masked by Privacy Shield)
                  </FieldLabel>
                  <input
                    id="hub-address"
                    value={hubAddress}
                    onChange={(e) => setHubAddress(e.target.value)}
                    placeholder="Bandra Kurla Complex, Mumbai"
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                  />
                </div>

                {workspaceAccounts.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium">Link Workspace Accounts to This Hub</p>
                    <div className="max-h-28 overflow-y-auto space-y-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-2.5 border border-[#E6E6E3] dark:border-[#303030]">
                      {workspaceAccounts.map((a) => (
                        <label key={a.id} className="flex items-center justify-between gap-2 text-xs cursor-pointer">
                          <span className="inline-flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={selectedAccountIds.includes(a.id)}
                              onChange={(e) =>
                                setSelectedAccountIds((prev) =>
                                  e.target.checked ? [...prev, a.id] : prev.filter((id) => id !== a.id)
                                )
                              }
                            />
                            <span>{a.name}</span>
                          </span>
                          <span className="font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                            {formatCents(a.balance_cents, currency, true)}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {workspaceClients.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium">Link Clients to This Hub</p>
                    <div className="max-h-28 overflow-y-auto space-y-1 rounded-xl bg-[#F5F5F3] dark:bg-[#222222] p-2.5 border border-[#E6E6E3] dark:border-[#303030]">
                      {workspaceClients.map((c) => (
                        <label key={c.id} className="flex items-center justify-between gap-2 text-xs cursor-pointer">
                          <span className="inline-flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={selectedClientIds.includes(c.id)}
                              onChange={(e) =>
                                setSelectedClientIds((prev) =>
                                  e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)
                                )
                              }
                            />
                            <span>
                              {c.name} ({c.company})
                            </span>
                          </span>
                          <span className="font-mono-num text-[#636363] dark:text-[#A3A3A3]">
                            {formatCents(c.managed_assets_cents, currency, true)}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <FieldLabel htmlFor="hub-summary" optional>
                    Mandate Summary
                  </FieldLabel>
                  <textarea
                    id="hub-summary"
                    rows={2}
                    value={hubSummary}
                    onChange={(e) => setHubSummary(e.target.value)}
                    placeholder="Regional treasury and institutional settlement focus..."
                    className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] px-3 py-2 text-sm"
                  />
                </div>

                <div className="pt-2 space-y-2">
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setHubModalOpen(false)}
                      className="rounded-xl border border-[#E6E6E3] dark:border-[#303030] px-4 py-2 text-xs"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={
                        savingHub ||
                        !hubName.trim() ||
                        !hubCity.trim() ||
                        !hubCountry.trim() ||
                        !hubRegion.trim() ||
                        !Number.isFinite(Number(hubLat)) ||
                        !Number.isFinite(Number(hubLng))
                      }
                      className="rounded-xl bg-[#171717] text-white dark:bg-[#F5F5F5] dark:text-[#171717] px-5 py-2 text-xs font-medium disabled:opacity-50"
                    >
                      {savingHub ? 'Mapping...' : 'Save Hub'}
                    </button>
                  </div>
                  <DisabledHint
                    reason={
                      !hubName.trim() || !hubCity.trim() || !hubCountry.trim()
                        ? 'Enter hub name, city, country, and region to create this location.'
                        : null
                    }
                    className="justify-end w-full"
                  />
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );

  if (!mapsApiKey) {
    return content;
  }

  return (
    <APIProvider
      apiKey={mapsApiKey}
      libraries={GOOGLE_MAPS_LIBRARIES}
      language="en"
      region="US"
    >
      {content}
    </APIProvider>
  );
}
