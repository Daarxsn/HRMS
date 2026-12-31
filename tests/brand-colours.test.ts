import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { company, type Company } from '../client/src/lib/company';
import { brandStyle } from '../client/src/lib/brand-colours';

const acme: Company = {
  ...company,
  key: 'acme',
  name: 'Acme Works',
  colour: '#0b5fff',
  highlight: '#7cc4ff',
};
const css = fs.readFileSync(`${import.meta.dirname}/../client/src/app/system.css`, 'utf8');

type Rgb = [number, number, number];
const rgb = (value: string): Rgb => {
  const hex = /^#([0-9a-f]{6})$/i.exec(value.trim());
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) as Rgb;
  throw new Error(`Not a plain colour: ${value}`);
};
const light = (c: Rgb) => {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
/** A see-through colour, written rgba(r, g, b, a), as it looks on a surface. */
const over = (value: string, under: Rgb): Rgb => {
  const [r, g, b, a] = value.match(/[\d.]+/g)!.map(Number);
  return [r, g, b].map((v, i) => v * a + under[i] * (1 - a)) as Rgb;
};

/** The tokens each theme ends up with, reading the blocks in order. */
const tokens = (style: string, theme: 'light' | 'dark') => {
  const found: Record<string, string> = {};
  for (const [, selector, body] of style.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const dark = selector.includes("data-theme='dark'");
    if (dark && theme === 'light') continue;
    for (const [, name, value] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) found[name] = value;
  }
  return found;
};
// Only the blocks at the top, where the colours are.
const own = css.slice(0, css.indexOf('/* ---------- Base')).replace(/\/\*[\s\S]*?\*\//g, '');

describe('the colours of a company', () => {
  it('leaves Falchion Xeniaa’s style sheet alone', () => expect(brandStyle(company)).toBe(''));

  it('mixes every colour the way the style sheet does', () => {
    const style = brandStyle({ ...company, key: 'acme' });
    const same = {
      light: ['accent-hover', 'fx-gold-text', 'ui-focus', 'avatar-bg', 'avatar-fg'],
      dark: ['accent-hover', 'fx-gold-text', 'avatar-bg', 'avatar-fg'],
    };
    for (const theme of ['light', 'dark'] as const)
      for (const name of same[theme]) {
        const mine = rgb(tokens(style, theme)[`--${name}`]);
        const theirs = rgb(tokens(own, theme)[`--${name}`]);
        mine.forEach((v, i) => expect(Math.abs(v - theirs[i]), `${theme} ${name}`).toBeLessThan(2));
      }
    for (const name of ['ui-selected', 'accent-subtle', 'fx-gold-rgb', 'date-icon'])
      expect(tokens(style, 'light')[`--${name}`]).toBe(tokens(own, 'light')[`--${name}`]);
  });

  const colours = ['#0b5fff', '#0a7a3d', '#6b21a8', '#1f2937', '#c2410c', '#000000'];
  it.each(colours)('keeps words readable with %s', (colour) => {
    const style = brandStyle({ ...acme, colour });
    const white: Rgb = [255, 255, 255];
    for (const [theme, surfaces] of [
      ['light', ['#ffffff', '#f4f4f5']],
      ['dark', ['#111111', '#1d1d1d', '#292929']],
    ] as const) {
      const t = tokens(style, theme);
      expect(contrast(white, rgb(t['--accent']))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(white, rgb(t['--accent-hover']))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(rgb(t['--avatar-fg']), rgb(t['--avatar-bg']))).toBeGreaterThanOrEqual(4.5);
      for (const surface of surfaces.map(rgb)) {
        expect(contrast(rgb(t['--fx-gold-text']), surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(rgb(t['--ui-focus']), surface)).toBeGreaterThanOrEqual(3);
        for (const tint of ['--ui-selected', '--accent-subtle'])
          expect(contrast(rgb(t['--accent-text']), over(t[tint], surface))).toBeGreaterThanOrEqual(
            4.5,
          );
      }
    }
  });

  it('keeps red for danger', () => expect(brandStyle(acme)).not.toMatch(/--sem-|--fx-saffron/));

  it('refuses colours nobody could read', () => {
    expect(() => brandStyle({ ...acme, colour: '#ffee00' })).toThrow('COMPANY_COLOUR is too light');
    expect(() => brandStyle({ ...acme, highlight: '#222222' })).toThrow(
      'COMPANY_HIGHLIGHT is too dark',
    );
  });

  it('has the brand colours in one place in the style sheets', () => {
    const src = `${import.meta.dirname}/../client/src`;
    const fixed = (fs.readdirSync(src, { recursive: true }) as string[])
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => file.endsWith('.css') && !file.includes('/login/'))
      .flatMap((file) => {
        const text = fs.readFileSync(`${src}/${file}`, 'utf8');
        const rest =
          file === 'app/system.css' ? text.slice(text.indexOf('/* ---------- Base')) : text;
        return /931314|147, ?19, ?20|daaf51|218, ?175, ?81/i.test(rest) ? [file] : [];
      });
    expect(fixed).toEqual([]);
  });
});
