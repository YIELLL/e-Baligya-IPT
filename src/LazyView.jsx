import React, { Component, Suspense } from 'react';

// A screen loaded on demand can fail to arrive, which would otherwise blank the whole app.
class LoadBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="px-4 py-24 text-center">
        <p className="text-sm text-gray-700">This page could not be loaded. Check your connection, then reload.</p>
        <button type="button" onClick={() => window.location.reload()} className="mt-4 min-h-11 rounded-md bg-blue-700 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-800">Reload</button>
      </div>
    );
  }
}

export default function LazyView({ children }) {
  return (
    <LoadBoundary>
      <Suspense fallback={<p role="status" className="px-4 py-24 text-center text-sm text-gray-500"><i className="fa-solid fa-spinner fa-spin mr-2" aria-hidden="true"></i>Loading...</p>}>
        {children}
      </Suspense>
    </LoadBoundary>
  );
}
