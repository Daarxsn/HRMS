/** Turn a stored code such as OFFER_LETTER or UNDER_INVESTIGATION into words for the screen. */
export const sentence = (code: unknown) => {
  const text = String(code ?? '')
    .replaceAll('_', ' ')
    .trim()
    .toLowerCase();
  return text ? text[0].toUpperCase() + text.slice(1) : '';
};

/** IPv4 addresses arrive wrapped as ::ffff:10.0.0.1; show the part people recognise. */
export const readableIp = (ip: unknown) => String(ip ?? '').replace(/^::ffff:/i, '');

/** How a check-in was verified, in words. */
export const methodLabel = (method: unknown) => {
  const code = String(method ?? '').toUpperCase();
  if (!code) return '—';
  return (
    {
      GPS: 'Location',
      WIFI: 'Office Wi-Fi',
      WFH: 'Remote',
      OFF_PREMISES: 'Outside the office',
    }[code] || sentence(code)
  );
};

const LEAVE_NAMES: Record<string, string> = {
  CASUAL: 'Casual leave',
  SICK: 'Sick leave',
  EARNED: 'Earned leave',
  FLOATING: 'Floating leave',
  LEARNING: 'Learning time off',
};

/** A leave type in words. One with no name here shows itself rather than pass as another type. */
export const leaveLabel = (type: string) => LEAVE_NAMES[type] ?? type;

/** A recorded event in words: AUTH_LOGIN_SUCCESS reads "Login success". */
export const eventLabel = (action: unknown) =>
  sentence(String(action || 'event').replace(/^AUTH_/, ''));
