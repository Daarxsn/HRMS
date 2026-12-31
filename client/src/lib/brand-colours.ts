import { isFalchionKey, type Company } from './company';

type Rgb = [number, number, number];

const WHITE: Rgb = [255, 255, 255];
const CHARCOAL: Rgb = [17, 17, 17];
// What words sit on in each theme: --ui-bg, --ui-surface and --ui-surface-muted in system.css.
const LIGHT_SURFACES: Rgb[] = [WHITE, [244, 244, 245]];
const DARK_SURFACES: Rgb[] = [CHARCOAL, [29, 29, 29], [41, 41, 41]];

const parse = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;
const hex = (colour: Rgb) => `#${colour.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const see = (colour: Rgb, share: number) => `rgba(${colour.join(', ')}, ${share})`;
/** `share` of one colour, the rest of the other. */
const mix = (colour: Rgb, share: number, other: Rgb) =>
  colour.map((v, i) => Math.round(v * share + other[i] * (1 - share))) as Rgb;

function luminance(colour: Rgb) {
  const [r, g, b] = colour.map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: Rgb, b: Rgb) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** The mix at `share`, or with as much more of `other` as it takes to pass. */
function until(colour: Rgb, share: number, other: Rgb, passes: (mixed: Rgb) => boolean) {
  let mixed = mix(colour, share, other);
  for (let left = share; left > 0 && !passes(mixed); left -= 0.05) mixed = mix(colour, left, other);
  return mixed;
}

const dateIcon = (colour: Rgb) =>
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23${hex(colour).slice(1)}' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3' y='4' width='18' height='18' rx='2'/%3E%3Cpath d='M16 2v4M8 2v4M3 10h18'/%3E%3C/svg%3E")`;

/**
 * The colour tokens at the top of system.css, worked out from another company's two colours with the mixes noted
 * beside each token there. A mix that would be hard to read is taken further until it is not.
 * Empty for Falchion Xeniaa, whose colours are in the style sheet. Red stays the colour of danger for everyone.
 */
export function brandStyle(company: Company): string {
  if (isFalchionKey(company.key)) return '';
  const colour = parse(company.colour);
  const highlight = parse(company.highlight);
  if (contrast(colour, WHITE) < 4.5)
    throw new Error('COMPANY_COLOUR is too light: white words on it could not be read.');
  if (contrast(highlight, CHARCOAL) < 4.5)
    throw new Error('COMPANY_HIGHLIGHT is too dark: black words on it could not be read.');

  const readable = (surfaces: Rgb[], least: number) => (mixed: Rgb) =>
    surfaces.every((surface) => contrast(mixed, surface) >= least);
  const onLight = readable(LIGHT_SURFACES, 4.5);
  const onDark = readable(DARK_SURFACES, 4.5);

  const avatarLight = mix(highlight, 0.25, WHITE);
  const avatarDark = mix(highlight, 0.16, DARK_SURFACES[1]);
  // Words in the brand colour also sit on a tint of it: 10% for a chosen row, 14% in dark mode.
  const text = until(
    colour,
    1,
    CHARCOAL,
    readable(
      LIGHT_SURFACES.map((surface) => mix(colour, 0.1, surface)),
      4.5,
    ),
  );
  const darkText = until(colour, 0.8, WHITE, (mixed) =>
    DARK_SURFACES.every((surface) => contrast(mixed, mix(mixed, 0.14, surface)) >= 4.5),
  );
  const lighter = mix(colour, 0.8, WHITE);
  const darkHover = contrast(lighter, WHITE) >= 4.5 ? lighter : mix(colour, 0.8, CHARCOAL);

  const block = (selector: string, values: Record<string, string>) =>
    `${selector}{${Object.entries(values)
      .map(([name, value]) => `--${name}:${value};`)
      .join('')}}`;
  // `:root` twice, so these win over system.css whichever comes first on the page.
  return (
    block('html:root:root', {
      'fx-gold': hex(highlight),
      'fx-gold-rgb': highlight.join(', '),
      accent: hex(colour),
      'accent-hover': hex(mix(colour, 0.8, CHARCOAL)),
      'accent-text': hex(text),
      'accent-subtle': see(colour, 0.07),
      'ui-selected': see(colour, 0.1),
      'ui-focus': hex(until(highlight, 0.55, CHARCOAL, readable(LIGHT_SURFACES, 3))),
      'fx-gold-text': hex(until(highlight, 0.5, CHARCOAL, onLight)),
      'avatar-bg': hex(avatarLight),
      'avatar-fg': hex(until(highlight, 0.4, CHARCOAL, readable([avatarLight], 4.5))),
      'date-icon': dateIcon(colour),
    }) +
    block("html:root:root[data-theme='dark']", {
      accent: hex(colour),
      'accent-hover': hex(darkHover),
      'accent-text': hex(darkText),
      'accent-subtle': see(darkText, 0.1),
      'ui-selected': see(darkText, 0.14),
      'ui-focus': hex(until(highlight, 1, WHITE, readable(DARK_SURFACES, 3))),
      'fx-gold-text': hex(until(highlight, 0.8, WHITE, onDark)),
      'avatar-bg': hex(avatarDark),
      'avatar-fg': hex(until(highlight, 0.8, WHITE, readable([avatarDark], 4.5))),
      'date-icon': dateIcon(highlight),
    })
  );
}
