import { redirect } from 'next/navigation';

export default function LegacyAdminAttendanceRedirectPage() {
  redirect('/admin/attendance');
}
