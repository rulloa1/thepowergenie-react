import { useEffect, useState } from 'react';

const STATE_NAMES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
  CT: 'Connecticut', DE: 'Delaware', DC: 'D.C.', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho',
  IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine',
  MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri',
  MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico',
  NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon',
  PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee',
  TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia',
  WI: 'Wisconsin', WY: 'Wyoming',
};

export type VisitorPlace = {
  /** Best short name for copy: the city in Texas, otherwise the state. Empty when unknown. */
  name: string;
  state: string;
  inTexas: boolean;
};

const UNKNOWN: VisitorPlace = { name: '', state: '', inTexas: false };

/** Guard against odd header values ending up in a headline. */
function clean(value: unknown): string {
  return typeof value === 'string' && /^[\p{L} .'-]{2,40}$/u.test(value.trim()) ? value.trim() : '';
}

export function placeFromGeo(geo: { city?: unknown; region?: unknown; country?: unknown }): VisitorPlace {
  if (geo.country !== 'US') return UNKNOWN;
  const state = typeof geo.region === 'string' ? geo.region.toUpperCase() : '';
  const stateName = STATE_NAMES[state] ?? '';
  const city = clean(geo.city);
  const inTexas = state === 'TX';
  return { name: inTexas ? city || stateName : stateName, state, inTexas };
}

/** Approximate location from /api/geo. Unknown (and copy stays generic) in dev, abroad, or on any failure. */
export function useVisitorPlace(): VisitorPlace {
  const [place, setPlace] = useState<VisitorPlace>(UNKNOWN);
  useEffect(() => {
    let active = true;
    fetch('/api/geo')
      .then((response) => (response.ok ? response.json() : {}))
      .then((geo) => {
        if (active) setPlace(placeFromGeo(geo ?? {}));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  return place;
}
