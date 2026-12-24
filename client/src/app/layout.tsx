import type { Metadata } from 'next';
import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import React from 'react';
import './globals.css';
import './system.css';
import { apiBase } from '@/lib/api';
import { AppProviders } from './providers';

// Built into the site when it is compiled, so staff browsers never call Google for them.
const sans = Plus_Jakarta_Sans({ subsets: ['latin'], display: 'swap', variable: '--font-sans' });
const mono = JetBrains_Mono({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-figures',
  preload: false,
});

export const metadata: Metadata = {
  title: 'Falchion Xeniaa · People Portal',
  description: 'Falchion Xeniaa employee attendance, leave and workplace portal.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
        <meta name="theme-color" content="#931314" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <link rel="icon" href="/falchion-xeniaa-mark.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/falchion-xeniaa-mark.svg" />
        <link rel="manifest" href="/manifest.webmanifest" />
        {/* The theme before the first paint, and the session check started while the scripts are still
            arriving. lib/api.ts picks up the answer, so it is one request, only earlier. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{document.documentElement.dataset.theme=localStorage.getItem("hrms-theme")||"light";}catch{document.documentElement.dataset.theme="light";}${apiBase === '/api' ? 'try{window.fxSession=fetch("/api/auth/me",{credentials:"include",cache:"no-store",headers:{Accept:"application/json"}});window.fxSession.catch(function(){});}catch{}' : ''}`,
          }}
        />
      </head>
      <body>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
