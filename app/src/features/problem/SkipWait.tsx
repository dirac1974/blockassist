import { useT } from '@/i18n';
import { useServices } from '@/state';
import { PracticeBox } from '@/ui';

/** Practice only: jumps to the next thing that happens on this ride. Shows nothing with real people. */
export function SkipWait({ rideId }: { rideId: string }) {
  const { practice } = useServices();
  const t = useT('problem');
  if (!practice) return null;
  return <PracticeBox onSkip={() => practice.skipToNextDeadline(rideId)}>{t('skip.body')}</PracticeBox>;
}
