'use client';

import React from 'react';

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, info: unknown) {
    console.error('HRMS frontend error', error, info);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="loading-screen" role="alert">
        <img src="/falchion-xeniaa-mark.svg" alt="" width={72} height={72} />
        <h1>Something went wrong</h1>
        <p>We could not load this page safely. Refresh the page and try again.</p>
        <button className="button button-primary" onClick={() => window.location.reload()}>
          Refresh
        </button>
      </div>
    );
  }
}
