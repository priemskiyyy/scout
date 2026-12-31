import { isDate } from "src/utils/internal/isDate";
import { isPlainObject } from "src/utils/internal/isPlainObject";

/** Copies caller-owned search data without freezing the caller's objects. */
export const snapshotValue = (
  value: unknown,
  copies?: Map<object, unknown>,
): unknown => {
  if (value === null || typeof value !== "object") {
    return value;
  }

  if (isDate(value)) {
    return new Date(value.getTime());
  }

  const snapshots = copies ?? new Map<object, unknown>();

  if (snapshots.has(value)) {
    return snapshots.get(value);
  }

  if (Array.isArray(value)) {
    const entries: readonly unknown[] = value;
    const copy: unknown[] = [];

    snapshots.set(value, copy);

    for (const entry of entries) {
      copy.push(snapshotValue(entry, snapshots));
    }

    return Object.freeze(copy);
  }

  if (!isPlainObject(value)) {
    // Defer unsupported-value errors to key() and execute().
    return value;
  }

  const copy: Record<string, unknown> = {};

  snapshots.set(value, copy);

  const members: readonly (readonly [string, unknown])[] =
    Object.entries(value);

  for (const [key, entry] of members) {
    // An option set to undefined is an absent one, as in the identity.
    if (entry === undefined) {
      continue;
    }

    // Defining an own property also preserves a field named __proto__.
    Object.defineProperty(copy, key, {
      value: snapshotValue(entry, snapshots),
      enumerable: true,
    });
  }

  return Object.freeze(copy);
};
