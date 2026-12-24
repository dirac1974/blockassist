// One dictionary file per area. English sets the keys; Spanish must match them or it does not compile.
export type Lang = 'en' | 'es';
export type Plural = { readonly one: string; readonly other: string };
export type Entry = string | Plural;
export type Entries = Readonly<Record<string, Entry>>;
type SameShape<E extends Entries> = { readonly [K in keyof E]: E[K] extends string ? string : Plural };
export interface Dictionary<E extends Entries = Entries> { en: E; es: SameShape<E> }

export function dictionary<const E extends Entries>(en: E, es: SameShape<E>): Dictionary<E> {
  return { en, es };
}

type Names<S> = S extends `${string}{${infer Name}}${infer Rest}` ? Name | Names<Rest> : never;
type VarNames<V> = V extends string ? Names<V> : V extends Plural ? 'count' | Names<V['one']> | Names<V['other']> : never;
type Args<V> = [VarNames<V>] extends [never] ? [] : [vars: { [K in VarNames<V>]: string | number }];
/** t('ride.minutes', { count: 4 }): the placeholders of each sentence are checked at compile time. */
export type Translate<E extends Entries> = <K extends keyof E & string>(key: K, ...args: Args<E[K]>) => string;

export function translator<E extends Entries>(dict: Dictionary<E>, lang: Lang): Translate<E> {
  return (key, ...args) => {
    const vars = args[0] as Record<string, string | number> | undefined;
    const entry = (dict[lang] as Entries)[key];
    if (entry === undefined) return key;
    // English and Spanish both use "one" for exactly 1 in the whole numbers this app shows.
    const text = typeof entry === 'string' ? entry : Number(vars?.count) === 1 ? entry.one : entry.other;
    return text.replace(/\{(\w+)\}/g, (whole, name: string, at: number) => {
      const value = String(vars?.[name] ?? whole);
      // Somebody may be called "your rider", and sentences start with whoever it is.
      return name === 'name' && /(^|[.?!] )$/.test(text.slice(0, at)) ? value.charAt(0).toUpperCase() + value.slice(1) : value;
    });
  };
}
