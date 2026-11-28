export type LocaleShape<T> = T extends (...args: infer Args) => infer Result
  ? (...args: Args) => Result extends string ? string : Result
  : T extends object ? { [Key in keyof T]: LocaleShape<T[Key]> } : T;
