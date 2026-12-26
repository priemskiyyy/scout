/** Asks Typesense whether it keeps the values that one field is compared with. */
export type TypesenseProbe = {
  readonly field: string;
  readonly equal: string;
  readonly everything: string;
};
