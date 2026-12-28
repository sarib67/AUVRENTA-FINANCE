import React, { useId, useMemo, useRef, useState } from 'react';
import { Check, MapPin, X } from 'lucide-react';
import { normalizeSearchQuery } from '../utils/search';

export interface AddressSuggestion {
  id: string;
  label: string;
  street: string;
  city: string;
  country: string;
  regionTag: string;
}

export const COMMERCIAL_ADDRESS_SUGGESTIONS: AddressSuggestion[] = [
  {
    id: 'ny-liberty',
    label: '100 Liberty Plaza, Suite 4200, New York, NY 10006, USA',
    street: '100 Liberty Plaza, Suite 4200',
    city: 'New York, NY 10006',
    country: 'United States',
    regionTag: 'US-East HQ',
  },
  {
    id: 'lon-canary',
    label: '25 Canada Square, Level 18, Canary Wharf, London E14 5LB, UK',
    street: '25 Canada Square, Level 18',
    city: 'Canary Wharf, London E14 5LB',
    country: 'United Kingdom',
    regionTag: 'UK Desk',
  },
  {
    id: 'mum-bkc',
    label: 'Maker Maxity, 4th North Avenue, Bandra Kurla Complex, Mumbai 400051, India',
    street: 'Maker Maxity, 4th North Avenue',
    city: 'BKC, Mumbai 400051',
    country: 'India',
    regionTag: 'IN-West Treasury',
  },
  {
    id: 'blr-ub',
    label: 'UB City Concorde Block, Vittal Mallya Road, Bengaluru 560001, India',
    street: 'UB City Concorde Block',
    city: 'Bengaluru 560001',
    country: 'India',
    regionTag: 'IN-South Hub',
  },
  {
    id: 'sg-marina',
    label: '10 Marina Boulevard, Tower 2 #31-04, Marina Bay, Singapore 018983',
    street: '10 Marina Boulevard, Tower 2 #31-04',
    city: 'Singapore 018983',
    country: 'Singapore',
    regionTag: 'APAC Desk',
  },
  {
    id: 'zrh-parade',
    label: 'Paradeplatz 8, 8001 Zurich, Switzerland',
    street: 'Paradeplatz 8',
    city: '8001 Zurich',
    country: 'Switzerland',
    regionTag: 'CH Custody',
  },
  {
    id: 'fra-taunus',
    label: 'Taunusanlage 12, 60325 Frankfurt am Main, Germany',
    street: 'Taunusanlage 12',
    city: '60325 Frankfurt am Main',
    country: 'Germany',
    regionTag: 'EU Liquidity',
  },
  {
    id: 'tor-bay',
    label: '181 Bay Street, Brookfield Place Suite 2400, Toronto, ON M5J 2T3, Canada',
    street: '181 Bay Street, Suite 2400',
    city: 'Toronto, ON M5J 2T3',
    country: 'Canada',
    regionTag: 'CA Regional',
  },
];

interface AddressAutocompleteProps {
  id: string;
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  className?: string;
}

export function AddressAutocomplete({
  id,
  value,
  onChange,
  placeholder = 'Start typing street, city, or financial district (or enter manually)...',
  className = '',
}: AddressAutocompleteProps) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);

  const suggestions = useMemo(() => {
    const q = normalizeSearchQuery(value);
    if (!q) return COMMERCIAL_ADDRESS_SUGGESTIONS.slice(0, 5);
    const tokens = q.split(' ').filter(Boolean);
    return COMMERCIAL_ADDRESS_SUGGESTIONS.filter((item) => {
      const hay = normalizeSearchQuery(`${item.label} ${item.regionTag}`);
      return tokens.every((t) => hay.includes(t));
    }).slice(0, 6);
  }, [value]);

  const exactMatch = COMMERCIAL_ADDRESS_SUGGESTIONS.find(
    (s) => s.label.toLowerCase() === value.trim().toLowerCase()
  );

  const pickSuggestion = (item: AddressSuggestion) => {
    onChange(item.label);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      return;
    }
    if (!open || suggestions.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlighted((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlighted((prev) => (prev - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === 'Enter' && open) {
      e.preventDefault();
      const target = suggestions[highlighted] || suggestions[0];
      if (target) pickSuggestion(target);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div
      ref={containerRef}
      className={`relative ${className}`}
      onBlur={(e) => {
        if (!containerRef.current?.contains(e.relatedTarget as Node)) {
          setOpen(false);
        }
      }}
    >
      <div className="relative flex items-center">
        <MapPin className="w-4 h-4 text-[#636363] dark:text-[#A3A3A3] absolute left-3.5 pointer-events-none" />
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setHighlighted(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="w-full rounded-xl bg-[#F5F5F3] dark:bg-[#222222] border border-[#E6E6E3] dark:border-[#303030] pl-10 pr-9 py-2.5 text-sm text-[#171717] dark:text-[#F5F5F5] focus:outline-none focus:ring-2 focus:ring-[#171717]/20 dark:focus:ring-white/20"
        />
        {value.trim().length > 0 && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              setOpen(true);
            }}
            aria-label="Clear registered office address"
            className="absolute right-2.5 p-1 rounded-lg text-[#636363] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#636363] dark:text-[#A3A3A3]">
        <span>
          {exactMatch ? (
            <span className="inline-flex items-center gap-1 text-[#186F50] dark:text-[#54C99A] font-medium">
              <Check className="w-3 h-3" /> Selected hub: {exactMatch.regionTag} ({exactMatch.city})
            </span>
          ) : (
            'Type to filter verified Auvrenta commercial hubs or enter any custom address.'
          )}
        </span>
      </div>

      {open && suggestions.length > 0 && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label="Suggested commercial office addresses"
          className="absolute left-0 right-0 mt-1.5 max-h-60 overflow-y-auto rounded-[18px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] shadow-xl p-1.5 z-30 space-y-0.5"
        >
          {suggestions.map((item, idx) => {
            const active = idx === highlighted;
            const selected = item.label === value.trim();
            return (
              <li
                key={item.id}
                role="option"
                aria-selected={selected}
              >
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHighlighted(idx)}
                  onClick={() => pickSuggestion(item)}
                  className={`w-full text-left rounded-xl px-3 py-2 text-xs flex items-start justify-between gap-2 transition-colors ${
                    active || selected
                      ? 'bg-[#F5F5F3] dark:bg-[#222222] text-[#171717] dark:text-[#F5F5F5]'
                      : 'text-[#636363] dark:text-[#A3A3A3] hover:bg-[#F5F5F3] dark:hover:bg-[#222222]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-medium truncate">{item.street}</p>
                    <p className="text-[11px] text-[#636363] dark:text-[#A3A3A3] truncate">
                      {item.city}, {item.country}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-md border border-[#E6E6E3] dark:border-[#303030] px-1.5 py-0.5 text-[10px] font-medium text-[#186F50] dark:text-[#54C99A]">
                    {selected ? 'Selected' : item.regionTag}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
