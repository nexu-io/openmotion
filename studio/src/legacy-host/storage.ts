import {
  hostErr,
  hostOk,
  isStorageKey,
  provideCapability,
  type StorageArea,
} from "@opendesignai/contracts";
import { safeLocalStorage, safeSessionStorage } from "../utils/safeStorage";

const browserStorage = { local: safeLocalStorage, session: safeSessionStorage };

export function legacyStorageProvider() {
  function access<T>(
    { key, area = "local" }: { key: string; area?: StorageArea },
    operation: (storage: Storage) => T,
  ) {
    if (!isStorageKey(key) || (area !== "local" && area !== "session")) {
      return hostErr("INVALID_PARAMS", "Invalid storage key or area");
    }
    const storage = browserStorage[area]();
    if (!storage) return hostErr("EXEC_FAILED", "Browser storage is unavailable");
    try {
      return hostOk(operation(storage));
    } catch (error) {
      return error instanceof DOMException && error.name === "QuotaExceededError"
        ? hostErr("QUOTA_EXCEEDED", "Browser storage quota exceeded")
        : hostErr("EXEC_FAILED", "Browser storage operation failed");
    }
  }

  return provideCapability("storage@1", {
    get: (params) => access(params, (storage) => ({ value: storage.getItem(params.key) })),
    set: (params) => {
      if (typeof params.value !== "string") {
        return hostErr("INVALID_PARAMS", "Expected a string storage value");
      }
      return access(params, (storage) => {
        storage.setItem(params.key, params.value);
        return null;
      });
    },
    remove: (params) =>
      access(params, (storage) => {
        storage.removeItem(params.key);
        return null;
      }),
  });
}

export function watchLegacyStorage(
  onChange: (area: StorageArea, key: string | null, value: string | null) => void,
): () => void {
  function onStorage(event: StorageEvent) {
    if (!event.storageArea) return;
    if (event.storageArea === browserStorage.local()) onChange("local", event.key, event.newValue);
    if (event.storageArea === browserStorage.session()) {
      onChange("session", event.key, event.newValue);
    }
  }
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}
