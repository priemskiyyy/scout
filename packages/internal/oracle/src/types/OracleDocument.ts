/** Every shape a field can have: one value, a list, an empty list or none. */
export type OracleDocument = {
  id: string;
  name: string;
  str?: string;
  strs?: readonly string[];
  num?: number;
  nums?: readonly number[];
  flag?: boolean;
  flags?: readonly boolean[];
};
