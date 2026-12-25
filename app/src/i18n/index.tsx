import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { account } from './account';
import { common } from './common';
import { translator, type Lang, type Translate } from './dictionary';
import { driver } from './driver';
import { problem } from './problem';
import { reviewer } from './reviewer';
import { rider } from './rider';

export type { Lang } from './dictionary';
export * from './format';

export const dictionaries = { common, rider, driver, problem, reviewer, account };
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

export const useLanguage = () => useContext(LanguageContext);

export function useT<A extends Area>(area: A): Translate<EntriesOf<A>> {
  const { lang } = useLanguage();
  return useMemo(() => translator(dictionaries[area] as never, lang) as Translate<EntriesOf<A>>, [area, lang]);
}
