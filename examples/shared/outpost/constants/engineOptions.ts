import {
  ENGINE_GUIDES,
  ENGINE_IDS,
} from "examples/shared/outpost/constants/engines";
import type { EngineId } from "examples/shared/outpost/types/EngineId";
import type { Option } from "examples/shared/outpost/types/Option";

export const ENGINE_OPTIONS: Option<EngineId>[] = ENGINE_IDS.map((engine) => ({
  value: engine,
  label: ENGINE_GUIDES[engine].name,
}));
