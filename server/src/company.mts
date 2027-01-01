// The company this copy of the HRMS belongs to. Each customer has a copy of their own, so this comes from
// the deployment's settings (.env.example); with none it is Falchion Xeniaa.
// client/src/lib/company.ts has the same code: the website and the API are built separately. Change both.

export type Company = {
  /** Lowercase letters, numbers and dashes. Also names the logo folder and downloaded files. */
  key: string;
  name: string;
  shortName: string;
  /** The name printed at the top of reports. */
  reportName: string;
  /** Where the head office is: the branch a new person starts with. */
  city: string;
  /** Buttons and links, as #rrggbb. */
  colour: string;
  /** Brand marks and allowances left, as #rrggbb. */
  highlight: string;
  /** An IANA name such as Asia/Kolkata. */
  timeZone: string;
};

const FALCHION: Company = {
  key: 'falchion',
  name: 'Falchion Xeniaa',
  shortName: 'Falchion',
  reportName: 'Falchion Xeniaa Co-works & Enterprise',
  city: 'Pune',
  colour: '#931314',
  highlight: '#daaf51',
  timeZone: 'Asia/Kolkata',
};

/** The company these settings describe. A gap stops the copy from starting: it never shows Falchion. */
export function companyFrom(env: Record<string, string | undefined>): Company {
  const read = (name: string) => String(env[name] ?? '').trim();
  const key = read('COMPANY_KEY');
  if (!key) {
    const other = Object.keys(env).find((name) => name.startsWith('COMPANY_') && read(name));
    if (other) throw new Error(`Set COMPANY_KEY: ${other} is set without it.`);
    return FALCHION;
  }
  if (key === FALCHION.key) {
    // Somebody else's details under this key would quietly start a second copy of Falchion's.
    const names = { COMPANY_NAME: FALCHION.name, COMPANY_SHORT_NAME: FALCHION.shortName };
    for (const [name, own] of Object.entries(names))
      if (read(name) && read(name) !== own)
        throw new Error(
          `COMPANY_KEY is ${key}, but ${name} is not. Give each company its own key.`,
        );
    return FALCHION;
  }

  const need = (name: string, valid: (value: string) => boolean, wanted: string) => {
    const value = read(name);
    if (!value) throw new Error(`Set ${name}: ${wanted}.`);
    if (!valid(value)) throw new Error(`${name} is not right: it has to be ${wanted}.`);
    return value;
  };
  const isKey = (value: string) => /^[a-z0-9-]{2,30}$/.test(value);
  // Names go into email headers and PDF reports, which are written in plain English letters.
  const isName = (value: string) => /^[ -~]{1,80}$/.test(value) && !/[<>"\\]/.test(value);
  const isColour = (value: string) => /^#[0-9a-f]{6}$/i.test(value);
  const isZone = (value: string) => {
    try {
      return Boolean(new Intl.DateTimeFormat('en', { timeZone: value }));
    } catch {
      return false;
    }
  };
  const nameWanted =
    'up to 80 English letters, numbers and signs, without accents, double quotes or angle brackets';
  const name = need('COMPANY_NAME', isName, nameWanted);
  return {
    key: need('COMPANY_KEY', isKey, '2 to 30 lowercase letters, numbers or dashes'),
    name,
    shortName: need('COMPANY_SHORT_NAME', isName, nameWanted),
    reportName: read('COMPANY_REPORT_NAME')
      ? need('COMPANY_REPORT_NAME', isName, nameWanted)
      : name,
    city: need('COMPANY_CITY', isName, nameWanted),
    colour: need('COMPANY_COLOUR', isColour, 'a colour such as #0b5fff').toLowerCase(),
    highlight: need('COMPANY_HIGHLIGHT', isColour, 'a colour such as #7cc4ff').toLowerCase(),
    timeZone: need('COMPANY_TIME_ZONE', isZone, 'a time zone such as Asia/Kolkata'),
  };
}

export const company = companyFrom(process.env);
export const isFalchion = company.key === FALCHION.key;

// What Falchion Xeniaa's own copy uses when a setting is missing. Another company's copy gets nothing.
const fallback = isFalchion
  ? {
      origin: 'https://hrms.fxcoworks.com',
      messageHost: 'hrms.fxcoworks.com',
      hrEmail: 'falchionxeniaa@gmail.com',
      smtpName: 'falchionxeniaa-hrms',
      office: { latitude: 18.506633, longitude: 73.857692 },
    }
  : null;

/** The website address used in emails: the first one, when APP_ORIGIN lists several. */
export function portalOrigin(env: Record<string, string | undefined> = process.env): string {
  const first = String(env.APP_ORIGIN || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .find(Boolean);
  return first || fallback?.origin || 'http://localhost:3000';
}

/** The host after the @ in the id of every email. */
export const messageHost = () => fallback?.messageHost ?? new URL(portalOrigin()).host;
export const hrEmailFallback = fallback?.hrEmail ?? '';

/** The addresses in HR_NOTIFICATION_EMAIL, separated by commas or semicolons, as they were typed. */
export const addressesIn = (value: unknown): string[] =>
  String(value || '')
    .split(/[,;]/)
    .map((address) => address.trim().toLowerCase())
    .filter(Boolean);
export const isAddress = (value: string) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);
/** What this server calls itself when it hands over an email. */
export const smtpName = fallback?.smtpName ?? `${company.key}-hrms`;

// 422, not 5xx: the reader has to see this message, and the error handler hides those of a 5xx.
export const officeNotSetUp = () =>
  Object.assign(new Error('The office location is not set up yet. Ask an administrator.'), {
    status: 422,
  });

/** Where the office is, or null when nobody has set it. */
export function officeLocation(
  settings: Record<string, unknown>,
): { latitude: number; longitude: number } | null {
  const read = (value: unknown) => {
    const text = String(value ?? '').trim();
    return text && Number.isFinite(Number(text)) ? Number(text) : null;
  };
  const latitude = read(settings.office_latitude) ?? fallback?.office.latitude ?? null;
  const longitude = read(settings.office_longitude) ?? fallback?.office.longitude ?? null;
  return latitude === null || longitude === null ? null : { latitude, longitude };
}

/** What this copy's API calls itself on the health addresses, which anyone can open. */
export const serviceName = (whose: Company = company) =>
  whose.key === FALCHION.key ? 'falchion-xeniaa-api' : `${whose.key}-api`;
