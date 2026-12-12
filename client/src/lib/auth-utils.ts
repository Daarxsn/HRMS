export function isSuperAdminUser(user: any): boolean {
  return Boolean(
    user?.isSuperAdmin || user?.role === 'SUPER_ADMIN' || user?.user_type === 'SUPER_ADMIN',
  );
}

export function isAdminUser(user: any): boolean {
  return Boolean(user?.platform === 'ADMIN' || user?.role === 'ADMIN' || isSuperAdminUser(user));
}

export function getSafeReturnUrl(platform?: string): string {
  try {
    const raw = sessionStorage.getItem('fx_hrms_return_url');
    sessionStorage.removeItem('fx_hrms_return_url');
    if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) {
      return platform === 'ADMIN' ? '/admin' : '/';
    }
    if (raw.startsWith('/admin') && platform !== 'ADMIN') {
      return '/';
    }
    return raw;
  } catch {
    return platform === 'ADMIN' ? '/admin' : '/';
  }
}
