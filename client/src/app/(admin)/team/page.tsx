import { redirect } from 'next/navigation';

export default function LegacyTeamRedirectPage() {
  redirect('/admin/team');
}
