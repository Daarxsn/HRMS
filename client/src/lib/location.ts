export function locationFailureMessage(error: any, action = 'office check-in') {
  const code = Number(error?.code || 0);
  if (code === 1) {
    return `Location permission was denied for ${action}. In browser settings, set Location to Allow, or connect to the approved office Wi-Fi network.`;
  }
  if (code === 2) {
    return `Chrome could not determine your Mac’s location for ${action}. Ensure Wi-Fi is enabled or connect to the approved office Wi-Fi network.`;
  }
  if (code === 3) {
    return `The location request timed out for ${action}. Verifying via approved office Wi-Fi network…`;
  }
  return `No location fix was received for ${action}. Verifying via approved office Wi-Fi network…`;
}
