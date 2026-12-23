import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useLanguage } from '../i18n';
import type { Services } from '../ports';
import { openServices, setServicesLanguage } from './services';

const ServicesContext = createContext<Services | null>(null);

/** Goes inside LanguageProvider. Shows `fallback` for the moment it takes to read what was saved. */
export function ServicesProvider({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  const { lang } = useLanguage();
  const [services, setServices] = useState<Services | null>(null);
  setServicesLanguage(lang); // during render on purpose: the screens below read texts in this language right away
  useEffect(() => {
    let here = true;
    void openServices().then((opened) => { if (here) setServices(opened); });
    return () => { here = false; };
  }, []);
  if (!services) return fallback;
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) throw new Error('useServices needs a ServicesProvider above it');
  return services;
}
