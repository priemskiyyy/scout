import type { ValueStore } from "examples/shared/outpost/types/ValueStore";
import { useSyncExternalStore } from "react";

export const useValueStore = <T>(store: ValueStore<T>) =>
  useSyncExternalStore(store.subscribe, store.get, store.get);
