/** Every realm has an `Object.prototype` of its own, such as the one of `fetch` in a test with Jest. Whichever it is, `isPrototypeOf` is its own. */
export const isPlainObject = (
  value: object,
): value is Record<string, unknown> => {
  const prototype = Reflect.getPrototypeOf(value);

  return prototype === null || Object.hasOwn(prototype, "isPrototypeOf");
};
