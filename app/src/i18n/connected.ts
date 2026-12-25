import { account } from './account';
import type { Instead } from './index';
import { problem } from './problem';
import { reviewer } from './reviewer';

// With the test program on this computer. Loaded only then. What may be said here is listed in docs/rides/TOWN.md:
// who holds the fare and who plays the neighbors, and never that this is public, secure or independent.

export const connected: Instead = {
  en: {
    account: {
      'contact.failed': 'The test program on this computer does not answer. Nothing was sent.',
      'money.now': `${account.en['money.now']} Your test dollars for a ride are held by a program on this computer, not by the app. Nobody checked who the neighbors here are. We play them.`,
      'balance.onHold': `${account.en['balance.onHold']} Only this app holds it. The test program on this computer does not know that.`,
      'balance.newKeyWhy': 'The key to your test money was damaged or missing on this phone, so we made a new one. The rides and test dollars of the old key are gone. You have new test dollars.',
      'practice.resetBody': `${account.en['practice.resetBody']} Practice without the test program is not touched.`,
    },
    problem: {
      'panel.failedLists': 'The draw needs a number from the internet. We did not get it, or there was no time left for a draw. A fixed rule settles it by {when}. If this happens again, stop the test program and start it again.',
      'panel.waitNote': 'Who it will be depends on a number that an outside service gives out at that time. The clock here runs in the past, so that number could already be looked up. We play the neighbors.',
      'panel.findingLead': 'You do not have to do anything. Ten neighbors were drawn by lot, five riders and five drivers. This phone repeated the draw and got the same ten. The test program checks that the number for it is genuine; this phone does not. Five of those who say yes decide.',
      'panel.again': 'The first group could not decide, so ten other neighbors were drawn by lot. This phone repeated the draw and got the same ten. The test program checks that the number for it is genuine; this phone does not. You do not have to do anything.',
      'panel.sealed': 'Nobody on the ride sees any answer until voting ends. We play these neighbors, and nobody checked who they are.',
      'story.noLists': 'No neighbors could be drawn',
      'danger.heldBody': `${problem.en['danger.heldBody']} Only this app holds the ride. The test program on this computer does not know about the report.`,
    },
    reviewer: {
      'desk.emptyBody': 'The test program makes up problems and draws neighbors for them by lot. When the lot falls on you, you will see it here. The draw needs the internet.',
      'read.order': `${reviewer.en['read.order']} What they say comes through the test program. Nobody can check that they wrote it.`,
      'vote.sealed': 'Your choice stays on this phone until the test program says that voting has ended. Until then, everybody else sees only that you have answered.',
      'sent.wait': `${reviewer.en['sent.wait']} When voting ends, this phone opens your answer by itself. It can only do that while the app is open and you are signed in, so please look in again.`,
      'community.practice': 'Here the test program plays the other neighbors. Nobody checked who they are. It makes up problems and draws neighbors for one after another until the lot falls on you, usually after about five. The draw itself is not changed for that. Its number comes from an outside service, but the clock here runs in the past, so it could be looked up before. What neighbors read comes through the test program, so nobody can check it.',
    },
  },
  es: {
    account: {
      'contact.failed': 'El programa de prueba de esta computadora no responde. No se envió nada.',
      'money.now': `${account.es['money.now']} Sus dólares de prueba para un viaje los guarda un programa en esta computadora, no la aplicación. Nadie comprobó quiénes son los vecinos aquí. Los representamos nosotros.`,
      'balance.onHold': `${account.es['balance.onHold']} Solo esta aplicación los detiene. El programa de prueba de esta computadora no lo sabe.`,
      'balance.newKeyWhy': 'La llave de su dinero de prueba estaba dañada o faltaba en este teléfono, así que hicimos una nueva. Los viajes y dólares de prueba de la llave anterior ya no existen. Tiene dólares de prueba nuevos.',
      'practice.resetBody': `${account.es['practice.resetBody']} La práctica sin el programa de prueba no se toca.`,
    },
    problem: {
      'panel.failedLists': 'El sorteo necesita un número de internet. No lo recibimos, o ya no quedaba tiempo para un sorteo. Lo resuelve una regla fija a más tardar {when}. Si vuelve a pasar, cierre el programa de prueba e inícielo otra vez.',
      'panel.waitNote': 'Quiénes serán depende de un número que un servicio externo da a conocer a esa hora. El reloj de aquí va en el pasado, así que ese número ya se podría consultar. Los vecinos los representamos nosotros.',
      'panel.findingLead': 'Usted no tiene que hacer nada. Se eligieron diez vecinos por sorteo, cinco pasajeros y cinco conductores. Este teléfono repitió el sorteo y le salieron los mismos diez. El programa de prueba comprueba que el número del sorteo sea auténtico; este teléfono no. Deciden cinco de los que digan que sí.',
      'panel.again': 'El primer grupo no pudo decidir, así que se eligieron otros diez vecinos por sorteo. Este teléfono repitió el sorteo y le salieron los mismos diez. El programa de prueba comprueba que el número del sorteo sea auténtico; este teléfono no. Usted no tiene que hacer nada.',
      'panel.sealed': 'Nadie del viaje ve las respuestas hasta que termine la votación. A estos vecinos los representamos nosotros, y nadie comprobó quiénes son.',
      'story.noLists': 'No se pudo elegir a ningún vecino',
      'danger.heldBody': `${problem.es['danger.heldBody']} Solo esta aplicación detiene el viaje. El programa de prueba de esta computadora no sabe nada del aviso.`,
    },
    reviewer: {
      'desk.emptyBody': 'El programa de prueba inventa problemas y elige vecinos por sorteo. Cuando le toque a usted, lo verá aquí. El sorteo necesita internet.',
      'read.order': `${reviewer.es['read.order']} Lo que dicen llega por el programa de prueba. No hay forma de comprobar que lo escribieron ellos.`,
      'vote.sealed': 'Lo que usted elija se queda en este teléfono hasta que el programa de prueba diga que terminó la votación. Hasta entonces, los demás solo ven que usted respondió.',
      'sent.wait': `${reviewer.es['sent.wait']} Cuando termine la votación, este teléfono abre su respuesta por sí solo. Solo puede hacerlo con la aplicación abierta y sin que usted salga de su cuenta, así que vuelva a abrirla.`,
      'community.practice': 'Aquí el programa de prueba hace de los otros vecinos. Nadie comprobó quiénes son. Inventa problemas y sortea vecinos para uno tras otro hasta que le toque a usted, casi siempre después de unos cinco. El sorteo no se cambia para eso. Su número viene de un servicio externo, pero el reloj de aquí va en el pasado, así que se podría consultar antes. Lo que leen los vecinos llega por el programa de prueba, y no hay forma de comprobarlo.',
    },
  },
};
