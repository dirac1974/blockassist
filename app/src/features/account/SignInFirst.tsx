import { Redirect, usePathname, type Href } from 'expo-router';
import { useServices } from '@/state';
import { comeBackTo } from './comeBack';

/** The welcome page. It leads somebody who was here before back to the page that is open now. */
export function useWelcomePath(): Href {
  const next = comeBackTo(usePathname());
  const { signIn } = useServices();
  return next && signIn.returning() ? { pathname: '/welcome', params: { next } } : '/welcome';
}

/** Instead of a page that needs a person. */
export function SignInFirst() {
  return <Redirect href={useWelcomePath()} />;
}
