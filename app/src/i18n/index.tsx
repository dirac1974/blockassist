import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { account } from './account';
import { common } from './common';
import { translator, type Entries, type Lang, type Translate } from './dictionary';
import { driver } from './driver';
import { problem } from './problem';
import { reviewer } from './reviewer';
import { rider } from './rider';
import { town } from './town';

export type { Lang } from './dictionary';
export * from './format';

export const dictionaries = { common, rider, driver, problem, reviewer, account, town };
export type Area = keyof typeof dictionaries;
type EntriesOf<A extends Area> = (typeof dictionaries)[A]['en'];

export const LANGUAGES: { id: Lang; name: string }[] = [{ id: 'en', name: 'English' }, { id: 'es', name: 'Español' }];

interface Language { lang: Lang; setLang: (lang: Lang) => void }
const LanguageContext = createContext<Language>({ lang: 'en', setLang: () => {} });

/** The app shell owns storage: it passes the stored language in and saves what onChange gives it. */
export function LanguageProvider({ lang, onChange, children }: { lang: Lang; onChange: (lang: Lang) => void; children: ReactNode }) {
  const value = useMemo(() => ({ lang, setLang: onChange }), [lang, onChange]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

/** Sentences that would not be true with other services behind the app, and what to say there instead. */
export type Instead = Readonly<Record<Lang, Partial<Record<Area, Entries>>>>;
const InsteadContext = createContext<Instead | null>(null);
export const InsteadProvider = InsteadContext.Provider;

export const useLanguage = () => useContext(LanguageContext);

export function useT<A extends Area>(area: A): Translate<EntriesOf<A>> {
  const { lang } = useLanguage();
  const instead = useContext(InsteadContext)?.[lang][area];
  return useMemo(() => {
    const words = dictionaries[area];
    return translator((instead ? { ...words, [lang]: { ...words[lang], ...instead } } : words) as never, lang) as Translate<EntriesOf<A>>;
  }, [area, lang, instead]);
}
