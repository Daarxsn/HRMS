import { describe, expect, it } from 'vitest';
import * as client from '../client/src/lib/company';
import * as server from '../server/src/company.mts';

const FALCHION = {
  key: 'falchion',
  name: 'Falchion Xeniaa',
  shortName: 'Falchion',
  reportName: 'Falchion Xeniaa Co-works & Enterprise',
  city: 'Pune',
  colour: '#931314',
  highlight: '#daaf51',
  timeZone: 'Asia/Kolkata',
};
const acme = {
  COMPANY_KEY: 'acme',
  COMPANY_NAME: 'Acme Works',
  COMPANY_SHORT_NAME: 'Acme',
  COMPANY_CITY: 'Leeds',
  COMPANY_COLOUR: '#0B5FFF',
  COMPANY_HIGHLIGHT: '#7cc4ff',
  COMPANY_TIME_ZONE: 'Europe/London',
};

// The website and the API are built separately and cannot share a file, so each has its own copy.
describe.each([
  ['website', client],
  ['API', server],
])('the company in the %s', (_, { companyFrom, company, isFalchion }) => {
  it('is Falchion Xeniaa when nothing is set', () => {
    expect(companyFrom({})).toEqual(FALCHION);
    expect(companyFrom({ COMPANY_KEY: '', COMPANY_NAME: ' ' })).toEqual(FALCHION);
    expect(companyFrom({ COMPANY_KEY: 'falchion' })).toEqual(FALCHION);
    expect(company).toEqual(FALCHION);
    expect(isFalchion).toBe(true);
  });

  it('reads another company', () => {
    expect(companyFrom(acme)).toEqual({
      key: 'acme',
      name: 'Acme Works',
      shortName: 'Acme',
      reportName: 'Acme Works',
      city: 'Leeds',
      colour: '#0b5fff',
      highlight: '#7cc4ff',
      timeZone: 'Europe/London',
    });
    expect(companyFrom({ ...acme, COMPANY_REPORT_NAME: 'Acme Ltd' }).reportName).toBe('Acme Ltd');
  });

  it('never fills a gap with Falchion’s details', () => {
    for (const name of Object.keys(acme).filter((n) => n !== 'COMPANY_KEY'))
      expect(() => companyFrom({ ...acme, [name]: '' })).toThrow(`Set ${name}`);
    expect(() => companyFrom({ COMPANY_NAME: 'Acme' })).toThrow('Set COMPANY_KEY');
  });

  it('stops when Falchion’s key is set with another company’s details', () => {
    expect(() => companyFrom({ ...acme, COMPANY_KEY: 'falchion' })).toThrow('COMPANY_KEY');
    expect(
      companyFrom({ COMPANY_KEY: 'falchion', COMPANY_NAME: 'Falchion Xeniaa', COMPANY_CITY: '' }),
    ).toEqual(FALCHION);
  });

  it('refuses names the report and the email headers cannot carry', () => {
    for (const name of ['Müller Söhne', 'फाल्कन', 'Acme™'])
      expect(() => companyFrom({ ...acme, COMPANY_NAME: name })).toThrow('COMPANY_NAME');
    expect(companyFrom({ ...acme, COMPANY_NAME: "O'Neil & Sons (Pvt.) Ltd" }).name).toBe(
      "O'Neil & Sons (Pvt.) Ltd",
    );
  });

  it('refuses values it cannot use, and names them', () => {
    expect(() => companyFrom({ ...acme, COMPANY_KEY: 'Acme Works' })).toThrow('COMPANY_KEY');
    expect(() => companyFrom({ ...acme, COMPANY_COLOUR: 'red' })).toThrow('COMPANY_COLOUR');
    expect(() => companyFrom({ ...acme, COMPANY_HIGHLIGHT: '#fff' })).toThrow('COMPANY_HIGHLIGHT');
    expect(() => companyFrom({ ...acme, COMPANY_TIME_ZONE: 'Mars/One' })).toThrow(
      'COMPANY_TIME_ZONE',
    );
    // Names go into email headers and page titles.
    expect(() => companyFrom({ ...acme, COMPANY_NAME: 'Acme\r\nBcc: x' })).toThrow('COMPANY_NAME');
    expect(() => companyFrom({ ...acme, COMPANY_NAME: 'Acme "A" <b>' })).toThrow('COMPANY_NAME');
  });
});
