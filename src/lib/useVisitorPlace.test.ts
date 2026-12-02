import { describe, expect, it } from 'vitest';
import { placeFromGeo } from './useVisitorPlace';
import { fill } from '../i18n/strings';

describe('placeFromGeo', () => {
  it('uses the city inside Texas', () => {
    expect(placeFromGeo({ city: 'Houston', region: 'TX', country: 'US' })).toEqual({ name: 'Houston', state: 'TX', inTexas: true });
  });

  it('uses the state name elsewhere in the US', () => {
    expect(placeFromGeo({ city: 'Oakland', region: 'CA', country: 'US' }).name).toBe('California');
  });

  it('stays generic abroad or for odd values', () => {
    expect(placeFromGeo({ city: 'Monterrey', region: 'NLE', country: 'MX' }).name).toBe('');
    expect(placeFromGeo({ city: '<b>x</b>', region: 'TX', country: 'US' }).name).toBe('Texas');
  });
});

describe('fill', () => {
  it('replaces known placeholders and leaves others', () => {
    expect(fill('Hi {place} {x}', { place: 'Katy' })).toBe('Hi Katy {x}');
  });
});
