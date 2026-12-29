import { useSyncExternalStore } from 'react';
import type { GatewayMode } from './gatewayClient';

/**
 * Deployment media gateway (`MODEL_GATEWAY_MODE`) as last reported by the account summary or gateway catalog.
 * Leaf components such as failed-job cards read it here without fetching or threading props.
 */
let currentMode: GatewayMode | undefined;
const listeners = new Set<() => void>();

export function publishDeploymentGatewayMode(mode: GatewayMode | undefined): void {
  if (mode === currentMode) return;
  currentMode = mode;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const snapshot = () => currentMode;

export function useDeploymentGatewayMode(): GatewayMode | undefined {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
