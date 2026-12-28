import { Component, Suspense, lazy, type ComponentProps, type ReactNode } from 'react';

/// Loaded when a reply first holds a layout, and fenced off: if the OpenUI
/// runtime fails on this device, the reply shows its source and the app carries on.
const OpenUI = lazy(() => import('./OpenUI'));

export class OpenUIBlock extends Component<ComponentProps<typeof OpenUI>, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render(): ReactNode {
    const { fallback } = this.props;
    return this.state.failed ? fallback : (
      <Suspense fallback={fallback}>
        <OpenUI {...this.props} />
      </Suspense>
    );
  }
}
