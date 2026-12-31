// The company this copy of the HRMS belongs to. Each customer has a copy of their own, so this comes from
// the deployment's settings (.env.example); with none it is Falchion Xeniaa.
// server/src/company.mts has the same code: the website and the API are built separately. Change both.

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

/** Whether a key is Falchion Xeniaa's, whose look is in the style sheets. */
export const isFalchionKey = (key: string) => key === FALCHION.key;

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

// Written out one by one: Next.js replaces each of these with its value when the site is built.
export const company = companyFrom({
  COMPANY_KEY: process.env.COMPANY_KEY,
  COMPANY_NAME: process.env.COMPANY_NAME,
  COMPANY_SHORT_NAME: process.env.COMPANY_SHORT_NAME,
  COMPANY_REPORT_NAME: process.env.COMPANY_REPORT_NAME,
  COMPANY_CITY: process.env.COMPANY_CITY,
  COMPANY_COLOUR: process.env.COMPANY_COLOUR,
  COMPANY_HIGHLIGHT: process.env.COMPANY_HIGHLIGHT,
  COMPANY_TIME_ZONE: process.env.COMPANY_TIME_ZONE,
});
export const isFalchion = isFalchionKey(company.key);
/** The example shown where a work email is asked for. */
export const exampleEmail = isFalchion ? 'name@falchionxeniaa.com' : 'name@company.com';
