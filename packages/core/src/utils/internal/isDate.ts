/** Also a date of another realm, such as one that `structuredClone` gives in a test with Jest. It is no `instanceof` this `Date`. */
export const isDate = (value: object): value is Date =>
  Object.prototype.toString.call(value) === "[object Date]";
