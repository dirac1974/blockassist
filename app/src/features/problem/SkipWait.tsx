import { useT } from '@/i18n';
import { useServices } from '@/state';
import { PracticeBox } from '@/ui';

/** Practice only: jumps to the next thing that happens on this ride, or with null to the next problem neighbors are drawn for. Shows nothing with real people. */
export function SkipWait({ rideId }: { rideId: string | null }) {
  const { practice } = useServices();
  const t = useT('problem');
  if (!practice) return null;
  return <PracticeBox onSkip={() => practice.skipToNextDeadline(rideId)}>{rideId === null ? null : t('skip.body')}</PracticeBox>;
}
