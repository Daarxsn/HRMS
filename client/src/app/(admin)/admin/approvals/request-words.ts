import { formatDate } from '@/lib/api';
import { leaveLabel } from '@/lib/words';

/** What was asked for, in the words the employee chose. */
export const requestLabel = (item: any) => {
  if (item.type === 'leave') return leaveLabel(item.category);
  if (item.type === 'wfh')
    return item.category === 'EMERGENCY' ? 'Unexpected work from home' : 'Work from home';
  if (item.type === 'late') return 'Late arrival';
  return String(item.category || '').replace('Flex start · ', 'Start at ');
};

/** The days a request is for: "Tue, 12 Jan to Wed, 13 Jan (2 days)". */
export const requestDates = (item: any) => {
  const day = (value: string) =>
    formatDate(value, { weekday: 'short', day: 'numeric', month: 'short' });
  const days = Number(item.days);
  return (
    day(item.date) +
    (item.end_date && item.end_date !== item.date ? ` to ${day(item.end_date)}` : '') +
    (item.days != null ? ` (${days} day${days === 1 ? '' : 's'})` : '')
  );
};
