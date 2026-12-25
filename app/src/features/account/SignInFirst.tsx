import { Redirect, usePathname } from 'expo-router';
import { useEffect } from 'react';
import { useServices } from '@/state';
import { comeBackTo, keepPage } from './comeBack';

/** While `nobody` is signed in: keeps the page that is open now, for when its owner comes back. */
export function useKeepPage(nobody: boolean): void {
  const path = usePathname();
  const { signIn } = useServices();
  useEffect(() => {
    if (nobody && path !== '/welcome') keepPage(signIn.returning() ? comeBackTo(path) : null);
  }, [nobody, path, signIn]);
}

/** Instead of a page that needs a person. */
export function SignInFirst() {
  useKeepPage(true);
  return <Redirect href="/welcome" />;
}
