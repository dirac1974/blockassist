import type { Ride, Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { Section, Timeline } from '@/ui';
import { storyOf } from './storyOf';
import { useStamp, useWhen } from './when';

export function Story({ ride, role }: { ride: Ride; role: Role }) {
  const t = useT('problem');
  const onItsOwn = useStamp();
  const inside = useWhen();
  return (
    <Section title={t('story.title')}>
      <Timeline label={t('story.title')} steps={storyOf(ride, role, t, { onItsOwn, inside })} />
    </Section>
  );
}
