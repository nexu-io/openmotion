import type { SettingsRequest } from "@opendesignai/contracts";
import { createContext } from "react";

export const LegacySettingsBinding = createContext<
  ((open: (request: SettingsRequest) => void) => () => void) | null
>(null);
