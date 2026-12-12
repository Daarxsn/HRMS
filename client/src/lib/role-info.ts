export function roleInfo(personOrRole: any) {
  const role =
    typeof personOrRole === 'string'
      ? personOrRole
      : personOrRole?.role || personOrRole?.user_type || 'EMPLOYEE';
  const userType = typeof personOrRole === 'object' ? personOrRole?.user_type : null;
  if (role === 'SUPER_ADMIN' || userType === 'SUPER_ADMIN') {
    return {
      role: 'SUPER_ADMIN',
      label: 'Super Admin',
      fullLabel: 'Super Administrator',
      className: 'role-super-admin',
      avatarClass: 'avatar-super-admin',
    };
  }
  if (role === 'ADMIN' || userType === 'ADMIN') {
    return {
      role: 'ADMIN',
      label: 'Administrator',
      fullLabel: 'Administrator',
      className: 'role-admin',
      avatarClass: 'avatar-admin',
    };
  }
  if (role === 'INTERN' || userType === 'INTERN') {
    return {
      role: 'INTERN',
      label: 'Intern',
      fullLabel: 'Intern',
      className: 'role-intern',
      avatarClass: 'avatar-intern',
    };
  }
  return {
    role: 'EMPLOYEE',
    label: 'Employee',
    fullLabel: 'Employee',
    className: '',
    avatarClass: '',
  };
}
