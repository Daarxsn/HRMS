// The app shows the live HRMS, so a change to the website reaches it at once.
// HRMS_APP_URL points a test build at another copy, for example http://localhost:3100.
const url = process.env.HRMS_APP_URL || 'https://hrms-seven-tawny.vercel.app';

module.exports = {
  appId: 'com.falchionxeniaa.hrms',
  appName: 'Falchion People',
  webDir: 'www',
  server: { url, cleartext: url.startsWith('http://'), errorPath: 'offline.html' },
  android: { backgroundColor: '#070909' },
  ios: { backgroundColor: '#070909' },
};
