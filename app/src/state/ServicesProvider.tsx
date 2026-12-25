import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { InsteadProvider, useLanguage } from '../i18n';
import type { Services } from '../ports';
import { CouldNotOpen } from './CouldNotOpen';
import { townOf } from './town';
import { opener, setServicesLanguage } from './services';

const ServicesContext = createContext<Services | null>(null);

/**
 * Goes inside LanguageProvider and SafeAreaProvider. Shows `fallback` for the moment it takes to read what was saved,
 * and a page with a way on if that cannot be read.
 */
export function ServicesProvider({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  const { lang } = useLanguage();
  const [services, setServices] = useState<Services | null>(null);
  const [failures, setFailures] = useState(0);
  const [working, setWorking] = useState(true);
  const here = useRef(true);
  setServicesLanguage(lang); // during render on purpose: the screens below read texts in this language right away

  const wait = useCallback((opening: Promise<Services>) => {
    setWorking(true);
    opening.then(
      (opened) => { if (here.current) setServices(opened); },
      () => {
        if (!here.current) return;
        setFailures((count) => count + 1);
        setWorking(false);
      },
    );
  }, []);

  useEffect(() => {
    here.current = true;
    wait(opener.open());
    return () => { here.current = false; };
  }, [wait]);

  if (services) return (
    <ServicesContext.Provider value={services}>
      <InsteadProvider value={townOf(services)?.words ?? null}>{children}</InsteadProvider>
    </ServicesContext.Provider>
  );
  if (failures === 0) return fallback;
  return <CouldNotOpen working={working} failures={failures} onTryAgain={() => wait(opener.open())} onStartOver={() => wait(opener.startOver())} />;
}

export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) throw new Error('useServices needs a ServicesProvider above it');
  return services;
}
