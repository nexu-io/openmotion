import { beforeAll } from "vitest";
import { connectLegacyTracking } from "./tracking";

beforeAll(connectLegacyTracking);
