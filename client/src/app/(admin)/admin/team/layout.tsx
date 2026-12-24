import React from 'react';
import TeamClient from './TeamClient';

/** The list stays in place while a person is open over it, so the search, the filter and the loaded list are kept. */
export default function TeamLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <TeamClient />
      {children}
    </>
  );
}
