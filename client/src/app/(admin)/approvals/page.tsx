import { redirect } from 'next/navigation';

export default function LegacyApprovalsRedirectPage() {
  redirect('/admin/approvals');
}
