import type { MetadataRoute } from 'next';
import { company } from '../lib/company';

/** What a phone or computer shows when the HRMS is installed as an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${company.name} People`,
    short_name: `${company.shortName} People`,
    description: 'Attendance, leave and workplace portal',
    start_url: '/',
    display: 'standalone',
    display_override: ['window-controls-overlay', 'standalone'],
    background_color: '#F4F4F5',
    theme_color: company.colour,
    icons: [
      { src: '/brand/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/brand/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/brand/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
