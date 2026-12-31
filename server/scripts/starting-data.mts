// What a new database starts with. firestore-defaults.json is Falchion Xeniaa's; another company gets
// the same rules under its own name, and no office location: an administrator sets that in Settings.
import { company, isFalchion } from '../src/company.mts';

type Defaults = {
  settings: Record<string, string>;
  holidays: any[];
  policies: any[];
};

export function startingData(defaults: Defaults): Defaults {
  if (isFalchion) return defaults;
  const { office_latitude: _lat, office_longitude: _lon, ...settings } = defaults.settings;
  return {
    holidays: defaults.holidays,
    settings: { ...settings, office_name: `${company.name} ${company.city} HQ` },
    policies: defaults.policies.map((policy) => ({
      ...policy,
      body: String(policy.body).replaceAll('Falchion Xeniaa', company.name),
    })),
  };
}
