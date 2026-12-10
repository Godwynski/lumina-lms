import * as React from 'react';
import { RealtimeProvider } from '@/components/providers/RealtimeProvider';

export { createLiveSocket, liveSocket, type LiveSocket } from './live-socket';

/** Wraps `ui` in the real RealtimeProvider for a signed-in user. */
export function withLive(ui: React.ReactElement, { userId = 'user-1', isStaff = true } = {}) {
  return <RealtimeProvider userId={userId} isStaff={isStaff}>{ui}</RealtimeProvider>;
}
