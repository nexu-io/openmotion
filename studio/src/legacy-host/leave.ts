import { LEAVE_GUARD_TIMEOUT_MS, type ChromeV1, type LeaveGuard } from "@opendesignai/contracts";

type LeaveRequest = ChromeV1["events"]["leaveRequested"];

export function createLegacyLeave(
  emit: (request: LeaveRequest) => void,
  ask: (message: string) => boolean,
) {
  const guards = new Map<string | undefined, LeaveGuard>();
  let nextId = 0;
  let closing: { requestId: string; allowed: boolean } | undefined;
  let pending: { requestId: string; finish: (allowed: boolean) => void } | undefined;

  return {
    set(guard: LeaveGuard | null, id?: string) {
      if (guard) guards.set(id, guard);
      else guards.delete(id);
      if (guards.size === 0) pending?.finish(true);
    },
    confirm(requestId: string) {
      if (closing?.requestId === requestId) {
        closing.allowed = true;
        return true;
      }
      if (requestId !== pending?.requestId) return false;
      pending.finish(true);
      return true;
    },
    async request(): Promise<boolean> {
      pending?.finish(false);
      const requestId = String(++nextId);
      if (guards.size === 0) {
        emit({ reason: "navigate", requestId });
        return true;
      }
      const result = Promise.withResolvers<boolean>();
      const timer = setTimeout(() => {
        const guard = guards.values().next().value;
        pending?.finish(!guard || ask(guard.message));
      }, LEAVE_GUARD_TIMEOUT_MS);
      pending = {
        requestId,
        finish(allowed) {
          clearTimeout(timer);
          pending = undefined;
          result.resolve(allowed);
        },
      };
      emit({ reason: "navigate", requestId });
      return result.promise;
    },
    close(): boolean {
      const request = { requestId: String(++nextId), allowed: false };
      closing = request;
      try {
        emit({ reason: "close", requestId: request.requestId });
        return request.allowed || guards.size === 0;
      } finally {
        closing = undefined;
      }
    },
    dispose() {
      pending?.finish(false);
      guards.clear();
    },
  };
}
