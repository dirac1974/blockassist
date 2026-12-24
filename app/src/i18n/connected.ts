import { account } from './account';
import type { Instead } from './index';
import { problem } from './problem';

// With the test program on this computer. Loaded only then. What may be said here is listed in docs/rides/TOWN.md:
// who holds the fare and who plays the neighbors, and never that this is public, secure or independent.

const rest = (text: string): string => text.slice(text.indexOf('. ') + 2);

export const connected: Instead = {
  en: {
    account: {
      'contact.failed': 'The test program on this computer does not answer. Nothing was sent.',
      'money.now': `${account.en['money.now']} Your test dollars for a ride are held by a program on this computer, not by the app. Nobody checked who the neighbors here are. We play them.`,
      'practice.resetBody': `${account.en['practice.resetBody']} Practice without the test program is not touched.`,
    },
    rider: {
      'price.noNeighborsHelp': 'No neighbors are drawn here yet. If you and the driver cannot agree, a fixed rule settles it after {days} days: the driver is paid, minus any money the driver offered to give back. If the ride never starts, you get all your money back.',
    },
    problem: {
      'short.why': 'No neighbors are drawn here yet.',
      'panel.failed': 'No neighbors decide here yet',
      'panel.failedLists': `No neighbors are drawn here yet. ${rest(problem.en['panel.failedLists'])}`,
      'story.noLists': 'No neighbors are drawn here yet',
      'danger.heldBody': `${problem.en['danger.heldBody']} Only this app holds the ride. The test program on this computer does not know about the report.`,
    },
  },
  es: {
    account: {
      'contact.failed': 'El programa de prueba de esta computadora no responde. No se envió nada.',
      'money.now': `${account.es['money.now']} Sus dólares de prueba para un viaje los guarda un programa en esta computadora, no la aplicación. Nadie comprobó quiénes son los vecinos aquí. Los representamos nosotros.`,
      'practice.resetBody': `${account.es['practice.resetBody']} La práctica sin el programa de prueba no se toca.`,
    },
    rider: {
      'price.noNeighborsHelp': 'Aquí todavía no se eligen vecinos. Si usted y quien maneja no se ponen de acuerdo, lo resuelve una regla fija después de {days} días: quien maneja recibe su pago, menos lo que haya ofrecido devolver. Si el viaje nunca empieza, se le devuelve todo su dinero.',
    },
    problem: {
      'short.why': 'Aquí todavía no se eligen vecinos.',
      'panel.failed': 'Aquí todavía no deciden vecinos',
      'panel.failedLists': `Aquí todavía no se eligen vecinos. ${rest(problem.es['panel.failedLists'])}`,
      'story.noLists': 'Aquí todavía no se eligen vecinos',
      'danger.heldBody': `${problem.es['danger.heldBody']} Solo esta aplicación retiene el viaje. El programa de prueba de esta computadora no sabe nada del informe.`,
    },
  },
};
