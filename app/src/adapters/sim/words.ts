import type { ProblemKind, Role } from '@blockassist/core';
import type { Lang } from '../../i18n/dictionary';

export type Said = Record<Lang, string>;

const DRIVER = {
  ended_short: {
    en: 'The street to the door was closed, so I stopped at the nearest corner. I am sorry you had to walk the last part.',
    es: 'La calle hasta la puerta estaba cerrada y paré en la esquina más cercana. Siento que tuviera que caminar la última parte.',
  },
  very_late: {
    en: 'There was a crash ahead of me and the traffic stood still. I came as soon as I could.',
    es: 'Hubo un choque más adelante y el tráfico no se movía. Llegué tan pronto como pude.',
  },
  car_condition: {
    en: 'I clean the car every morning. I am sorry it did not feel clean today.',
    es: 'Limpio el auto cada mañana. Siento que hoy no le pareciera limpio.',
  },
  behaviour: {
    en: 'I did not mean to be rude. I am sorry the ride felt that way.',
    es: 'No quise ser descortés. Siento que el viaje le pareciera así.',
  },
  other: {
    en: 'I drove the way my phone showed me, and I finished the ride. I do not think I did anything wrong.',
    es: 'Manejé por donde me indicó el teléfono y terminé el viaje. No creo haber hecho nada malo.',
  },
  lost_item: {
    en: 'I looked in the car and found something under the seat. I can bring it to your pickup place today.',
    es: 'Busqué en el auto y encontré algo debajo del asiento. Puedo llevarlo hoy al lugar donde lo recogí.',
  },
} satisfies Record<string, Said>;

const RIDER = {
  ended_short: {
    en: 'The ride ended before we got to my stop. I had to walk the rest of the way.',
    es: 'El viaje terminó antes de llegar a mi parada. Tuve que caminar el resto.',
  },
  very_late: {
    en: 'The car came much later than the app said. I was late because of it.',
    es: 'El auto llegó mucho más tarde de lo que decía la aplicación. Por eso llegué tarde.',
  },
  lost_item: {
    en: 'Thank you for telling me. Yes, that is mine. I would like to have it back.',
    es: 'Gracias por avisarme. Sí, es mío. Me gustaría recuperarlo.',
  },
  other: {
    en: 'I am sorry. I did not notice that. The driver should get the full price.',
    es: 'Lo siento. No me di cuenta. El conductor debe recibir el precio completo.',
  },
} satisfies Record<string, Said>;

export function answerWords(by: Role, kind: ProblemKind, rule: string | null, lang: Lang): string {
  const all: Record<string, Said> = by === 'driver' ? DRIVER : RIDER;
  const fromKind = kind === 'wrong_place' ? 'ended_short' : kind;
  // Only admit to something that really happened on this ride.
  const about = fromKind === 'ended_short' || fromKind === 'very_late' ? (rule === fromKind ? fromKind : 'other') : fromKind;
  return (all[about] ?? all.other!)[lang];
}

export const complaintWords = (rule: 'ended_short' | 'very_late', lang: Lang): string => RIDER[rule][lang];

const DAYS: Record<Lang, string[]> = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  es: ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'],
};
const PARTS: Record<Lang, string[]> = { en: ['night', 'morning', 'afternoon', 'evening'], es: ['noche', 'mañana', 'tarde', 'noche'] };

/** "Tuesday evening": enough to picture the ride, not enough to look anybody up. */
export function roughTime(at: number, lang: Lang): string {
  const date = new Date(at);
  const hour = date.getHours();
  const day = DAYS[lang][date.getDay()]!;
  const part = PARTS[lang][hour < 5 ? 0 : hour < 12 ? 1 : hour < 17 ? 2 : hour < 21 ? 3 : 0]!;
  return lang === 'es' ? `${day.charAt(0).toUpperCase()}${day.slice(1)} por la ${part}` : `${day} ${part}`;
}
