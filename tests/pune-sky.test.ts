import { describe, expect, it } from 'vitest';
import { skyAt } from '../client/src/lib/pune-sky';

const at = (time: string) => skyAt(new Date(`2026-12-26T${time}:00+05:30`));

describe('the sky on the sign-in screen', () => {
  it('follows the clock in Pune, to the minute it changes', () => {
    expect(['00:00', '05:44', '19:15', '23:59'].map(at)).toEqual(Array(4).fill('night'));
    expect(['05:45', '07:59'].map(at)).toEqual(Array(2).fill('sunrise'));
    expect(['08:00', '12:00', '16:59'].map(at)).toEqual(Array(3).fill('day'));
    expect(['17:00', '19:14'].map(at)).toEqual(Array(2).fill('sunset'));
  });

  it('does not depend on where the device is', () => {
    // Noon in Pune, written as London and as New York would.
    expect(skyAt(new Date('2026-12-26T06:30:00Z'))).toBe('day');
    expect(skyAt(new Date('2026-12-26T01:30:00-05:00'))).toBe('day');
  });
});
