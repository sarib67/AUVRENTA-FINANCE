/// <reference types="google.maps" />
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { RotateCcw, Search } from 'lucide-react';
import type { GeoCorridor, OfficeLocation } from '../types';
import { formatCents } from '../utils/finance';
import { dispatchGmpQuotaExceeded, isMapsQuotaErrorMessage } from '../utils/gmpHelpers';

export interface CameraTarget {
  lat: number;
  lng: number;
  zoom: number;
  seq: number;
}

interface NetworkGoogleMapProps {
  visibleLocations: OfficeLocation[];
  corridors: GeoCorridor[];
  selectedLocationId: number | null;
  metricLayer: 'aum' | 'volume' | 'clients';
  showCorridors: boolean;
  currency: string;
  resolvedTheme: 'light' | 'dark';
  cameraTarget: CameraTarget | null;
  onSelectLocation: (loc: OfficeLocation) => void;
  onResetViewport: () => void;
}

const HubMarkerItem = React.memo(function HubMarkerItem({
  loc,
  isSelected,
  scale,
  fillColor,
  currency,
  isInfoOpen,
  onSelect,
  onOpenInfo,
  onCloseInfo,
}: {
  loc: OfficeLocation;
  isSelected: boolean;
  scale: number;
  fillColor: string;
  currency: string;
  isInfoOpen: boolean;
  onSelect: (loc: OfficeLocation) => void;
  onOpenInfo: (id: number) => void;
  onCloseInfo: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const showInfo = isInfoOpen && Boolean(marker);

  const handleClick = useCallback(() => {
    onSelect(loc);
    onOpenInfo(loc.id);
  }, [loc, onSelect, onOpenInfo]);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: loc.latitude, lng: loc.longitude }}
        title={loc.name}
        zIndex={isSelected ? 1000 : 10}
        onClick={handleClick}
      >
        <Pin
          background={fillColor}
          borderColor={isSelected ? '#FFFFFF' : '#171717'}
          glyphColor="#FFFFFF"
          scale={isSelected ? Math.min(1.55, scale + 0.15) : scale}
        />
      </AdvancedMarker>

      {showInfo && (
        <InfoWindow anchor={marker} onCloseClick={onCloseInfo}>
          <div className="min-w-[210px] text-[#171717] p-0.5 space-y-1">
            <p className="text-xs font-semibold leading-snug">{loc.name}</p>
            <p className="text-[11px] text-[#636363]">
              {loc.office_type} · {loc.city}, {loc.country}
            </p>
            <div className="pt-1 border-t border-[#E6E6E3] text-[11px] space-y-0.5">
              <p>
                Managed Assets:{' '}
                <strong className="font-mono-num tabular-nums">
                  {formatCents(loc.managed_assets_cents, currency, true)}
                </strong>{' '}
                ({loc.share_of_aum_pct}%)
              </p>
              <p>
                Tx Volume:{' '}
                <strong className="font-mono-num tabular-nums">
                  {formatCents(loc.transaction_volume_cents, currency, true)}
                </strong>{' '}
                ({loc.turnover_pct}% turnover)
              </p>
              <p>
                Accounts / Clients:{' '}
                <strong>
                  {loc.active_accounts} · {loc.client_count}
                </strong>
              </p>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
});

function CorridorPolylinesLayer({
  corridorsKey,
  corridors,
  showCorridors,
  resolvedTheme,
  currency,
}: {
  corridorsKey: string;
  corridors: GeoCorridor[];
  showCorridors: boolean;
  resolvedTheme: 'light' | 'dark';
  currency: string;
}) {
  const map = useMap();
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const corridorsRef = useRef<GeoCorridor[]>(corridors);
  const [selectedCorridor, setSelectedCorridor] = useState<{
    corridor: GeoCorridor;
    position: google.maps.LatLngLiteral;
  } | null>(null);

  useEffect(() => {
    corridorsRef.current = corridors;
  });

  useEffect(() => {
    const clearLine = (line: google.maps.Polyline) => {
      if (typeof google !== 'undefined' && google.maps?.event?.clearInstanceListeners) {
        google.maps.event.clearInstanceListeners(line);
      }
      line.setMap(null);
    };

    // Clean up existing imperative overlays cleanly
    for (const line of polylinesRef.current) {
      clearLine(line);
    }
    polylinesRef.current = [];
    setSelectedCorridor(null);

    if (!map || !showCorridors || typeof google === 'undefined' || !google.maps?.Polyline) {
      return;
    }

    const strokeColor = resolvedTheme === 'dark' ? '#54C99A' : '#186F50';
    const created: google.maps.Polyline[] = [];

    for (const cor of corridorsRef.current) {
      const path = [
        { lat: cor.from_coords[0], lng: cor.from_coords[1] },
        { lat: cor.to_coords[0], lng: cor.to_coords[1] },
      ];
      const polyline = new google.maps.Polyline({
        path,
        geodesic: true,
        strokeColor,
        strokeOpacity: 0.72,
        strokeWeight: 2.25,
        map,
      });

      polyline.addListener('click', (evt: google.maps.PolyMouseEvent) => {
        const midLat = (cor.from_coords[0] + cor.to_coords[0]) / 2;
        const midLng = (cor.from_coords[1] + cor.to_coords[1]) / 2;
        const pos = evt.latLng
          ? { lat: evt.latLng.lat(), lng: evt.latLng.lng() }
          : { lat: midLat, lng: midLng };
        setSelectedCorridor({ corridor: cor, position: pos });
      });

      created.push(polyline);
    }

    polylinesRef.current = created;

    return () => {
      for (const line of created) {
        clearLine(line);
      }
      if (polylinesRef.current === created) {
        polylinesRef.current = [];
      }
    };
  }, [map, corridorsKey, showCorridors, resolvedTheme]);

  if (!selectedCorridor) return null;

  return (
    <InfoWindow
      position={selectedCorridor.position}
      onCloseClick={() => setSelectedCorridor(null)}
    >
      <div className="min-w-[190px] text-[#171717] p-0.5 space-y-1">
        <p className="text-xs font-semibold">{selectedCorridor.corridor.label}</p>
        <p className="text-[11px] text-[#636363]">
          Corridor Rail · {selectedCorridor.corridor.fx_pair}
        </p>
        <p className="text-[11px]">
          Clearing Flow:{' '}
          <strong className="font-mono-num tabular-nums">
            {formatCents(selectedCorridor.corridor.corridor_volume_cents, currency, true)}
          </strong>
        </p>
        <p className="text-[11px]">
          Avg Settlement: <strong>{selectedCorridor.corridor.avg_settlement_hours}h</strong>
        </p>
      </div>
    </InfoWindow>
  );
}

function MapCameraController({ cameraTarget }: { cameraTarget: CameraTarget | null }) {
  const map = useMap();
  const targetRef = useRef<CameraTarget | null>(cameraTarget);
  targetRef.current = cameraTarget;

  const seq = cameraTarget?.seq ?? 0;

  useEffect(() => {
    if (!map || !targetRef.current || seq === 0) return;
    map.panTo({ lat: targetRef.current.lat, lng: targetRef.current.lng });
    map.setZoom(targetRef.current.zoom);
  }, [map, seq]);

  return null;
}

export function NetworkGoogleMap({
  visibleLocations,
  corridors,
  selectedLocationId,
  metricLayer,
  showCorridors,
  currency,
  resolvedTheme,
  cameraTarget,
  onSelectLocation,
  onResetViewport,
}: NetworkGoogleMapProps) {
  const apiStatus = useApiLoadingStatus();
  const [openInfoId, setOpenInfoId] = useState<number | null>(null);
  const handleCloseInfo = useCallback(() => setOpenInfoId(null), []);

  useEffect(() => {
    if (apiStatus === APILoadingStatus.AUTH_FAILURE) {
      dispatchGmpQuotaExceeded();
    }
  }, [apiStatus]);

  const visibleCorridors = useMemo(() => {
    const visibleIds: Record<number, true> = {};
    for (const loc of visibleLocations) {
      visibleIds[loc.id] = true;
    }
    return corridors.filter((c) => visibleIds[c.from_id] && visibleIds[c.to_id]);
  }, [corridors, visibleLocations]);

  const corridorsKey = useMemo(
    () =>
      visibleCorridors
        .map((c) => `${c.from_id}-${c.to_id}:${c.corridor_volume_cents}`)
        .join('|'),
    [visibleCorridors]
  );

  const maxMetricVal = useMemo(
    () =>
      Math.max(
        1,
        ...visibleLocations.map((l) =>
          metricLayer === 'aum'
            ? l.managed_assets_cents
            : metricLayer === 'volume'
              ? l.transaction_volume_cents
              : l.client_count
        )
      ),
    [visibleLocations, metricLayer]
  );

  const fillColor =
    metricLayer === 'volume'
      ? '#8F610C'
      : metricLayer === 'clients'
        ? '#3B82F6'
        : '#186F50';

  return (
    <div data-testid="google-network-map" className="relative w-full h-[430px] bg-[#E9E9E5] dark:bg-[#191919]">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={{ lat: 28, lng: 12 }}
        defaultZoom={2}
        minZoom={2}
        maxZoom={15}
        gestureHandling="greedy"
        colorScheme={resolvedTheme === 'dark' ? 'DARK' : 'LIGHT'}
        mapTypeControl={false}
        streetViewControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
      >
        <MapCameraController cameraTarget={cameraTarget} />

        <CorridorPolylinesLayer
          corridorsKey={corridorsKey}
          corridors={visibleCorridors}
          showCorridors={showCorridors}
          resolvedTheme={resolvedTheme}
          currency={currency}
        />

        {visibleLocations.map((loc) => {
          const isSelected = selectedLocationId === loc.id;
          const rawMetric =
            metricLayer === 'aum'
              ? loc.managed_assets_cents
              : metricLayer === 'volume'
                ? loc.transaction_volume_cents
                : loc.client_count;
          const ratio = Math.sqrt(Math.max(0, rawMetric) / maxMetricVal);
          const scale = 0.85 + ratio * 0.55;

          return (
            <HubMarkerItem
              key={loc.id}
              loc={loc}
              isSelected={isSelected}
              scale={scale}
              fillColor={fillColor}
              currency={currency}
              isInfoOpen={openInfoId === loc.id}
              onSelect={onSelectLocation}
              onOpenInfo={setOpenInfoId}
              onCloseInfo={handleCloseInfo}
            />
          );
        })}
      </GoogleMap>

      <button
        type="button"
        onClick={onResetViewport}
        className="absolute top-3 right-14 z-10 inline-flex items-center gap-1.5 rounded-xl bg-white/95 dark:bg-[#191919]/95 border border-[#E6E6E3] dark:border-[#303030] px-3 py-1.5 text-[11px] font-medium shadow-sm hover:bg-[#F5F5F3] dark:hover:bg-[#222222]"
      >
        <RotateCcw className="w-3 h-3" />
        <span>Global View</span>
      </button>
    </div>
  );
}

export interface ResolvedHubPlace {
  name: string;
  city: string;
  country: string;
  region: string;
  address: string;
  lat: number;
  lng: number;
}

function inferFinancialRegion(countryName: string): string {
  const lower = countryName.toLowerCase();
  if (
    lower.includes('united states') ||
    lower.includes('canada') ||
    lower.includes('mexico')
  ) {
    return 'North America';
  }
  if (
    lower.includes('united kingdom') ||
    lower.includes('switzerland') ||
    lower.includes('germany') ||
    lower.includes('france') ||
    lower.includes('netherlands') ||
    lower.includes('luxembourg') ||
    lower.includes('ireland') ||
    lower.includes('spain') ||
    lower.includes('italy')
  ) {
    return 'Europe';
  }
  if (
    lower.includes('india') ||
    lower.includes('singapore') ||
    lower.includes('japan') ||
    lower.includes('australia') ||
    lower.includes('hong kong') ||
    lower.includes('korea')
  ) {
    return 'Asia-Pacific';
  }
  if (
    lower.includes('united arab emirates') ||
    lower.includes('saudi') ||
    lower.includes('qatar') ||
    lower.includes('israel')
  ) {
    return 'Middle East';
  }
  return 'Global';
}

export function HubPlaceAutocomplete({
  onSelectPlace,
}: {
  onSelectPlace: (place: ResolvedHubPlace) => void;
}) {
  const placesLib = useMapsLibrary('places');
  const [queryText, setQueryText] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelectPlace);
  onSelectRef.current = onSelectPlace;

  const trimmed = queryText.trim();

  useEffect(() => {
    if (!placesLib) return;
    if (trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions([]);
      setErrorMsg(null);
      setLoading(false);
      return;
    }

    const requestKey = `${trimmed}::${retrySeq}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let settled = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;
      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }
      setLoading(true);
      setErrorMsg(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        sessionToken: sessionTokenRef.current,
      })
        .then((res) => {
          if (cancelled) return;
          settled = true;
          setSuggestions(res.suggestions ?? []);
          setLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          settled = true;
          setSuggestions([]);
          setLoading(false);
          if (isMapsQuotaErrorMessage(err)) {
            dispatchGmpQuotaExceeded();
          }
          setErrorMsg('Address suggestions unavailable right now.');
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!settled && lastFetchedKeyRef.current === requestKey) {
        lastFetchedKeyRef.current = null;
        setLoading(false);
      }
    };
  }, [placesLib, trimmed, retrySeq]);

  const handlePickSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!suggestion.placePrediction) return;
      const place = suggestion.placePrediction.toPlace();
      try {
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'addressComponents', 'location'],
        });
        const components = place.addressComponents ?? [];
        const locality =
          components.find((c) => c.types.includes('locality'))?.longText ||
          components.find((c) => c.types.includes('administrative_area_level_1'))?.longText ||
          '';
        const country =
          components.find((c) => c.types.includes('country'))?.longText || '';
        const lat = place.location?.lat();
        const lng = place.location?.lng();

        if (typeof lat === 'number' && typeof lng === 'number') {
          onSelectRef.current({
            name: place.displayName ? `${place.displayName} Hub` : locality ? `${locality} Treasury Hub` : '',
            city: locality || place.displayName || 'Financial Hub',
            country: country || 'Global',
            region: inferFinancialRegion(country),
            address: place.formattedAddress || '',
            lat,
            lng,
          });
        }
        setQueryText('');
        setSuggestions([]);
        sessionTokenRef.current = null;
        lastFetchedKeyRef.current = null;
      } catch (err: unknown) {
        if (isMapsQuotaErrorMessage(err)) {
          dispatchGmpQuotaExceeded();
        }
        setErrorMsg('Could not resolve selected location coordinates.');
      }
    },
    []
  );

  if (!placesLib) return null;

  return (
    <div className="space-y-1.5">
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-[#636363] dark:text-[#A3A3A3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={queryText}
          onChange={(e) => setQueryText(e.target.value)}
          placeholder="Search Google Places (e.g. Canary Wharf London, BKC Mumbai)..."
          aria-label="Search place for regional hub"
          className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] pl-8 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#171717] dark:focus:ring-white"
        />
      </div>

      {loading && (
        <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3]">Looking up verified places...</p>
      )}

      {errorMsg && (
        <div className="flex items-center justify-between text-[11px] text-[#B83232] dark:text-[#F07878]">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => {
              lastFetchedKeyRef.current = null;
              setErrorMsg(null);
              setRetrySeq((c) => c + 1);
            }}
            className="underline font-medium"
          >
            Retry
          </button>
        </div>
      )}

      {suggestions.length > 0 && (
        <ul className="max-h-36 overflow-y-auto rounded-xl border border-[#E6E6E3] dark:border-[#303030] bg-white dark:bg-[#191919] divide-y divide-[#E6E6E3] dark:divide-[#303030]">
          {suggestions.map((s) => {
            const pred = s.placePrediction;
            if (!pred) return null;
            return (
              <li key={pred.placeId || pred.text.text}>
                <button
                  type="button"
                  onClick={() => {
                    void handlePickSuggestion(s);
                  }}
                  className="w-full text-left px-3 py-2 text-xs hover:bg-[#F5F5F3] dark:hover:bg-[#222222] transition-colors"
                >
                  {pred.text.text}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
