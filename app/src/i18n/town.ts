import { dictionary } from './dictionary';

/** The switch between plain practice and the test program on this computer, and what the app says about that program. */
export const town = dictionary(
  {
    'switch.on': 'Use the test program on this computer',
    'switch.onDetail': 'With rides and test dollars of its own',
    'switch.onTitle': 'Use the test program on this computer?',
    'switch.onBody': 'A program on this computer then holds the fares. You sign in again and get new test dollars. Your practice rides stay as they are. Nothing moves between the two.',
    'switch.onYes': 'Yes, use it',
    'switch.off': 'Practice without the test program',
    'switch.offDetail': 'Back to the rides you had there',
    'switch.offTitle': 'Practice without the test program?',
    'switch.offBody': 'Your rides and test dollars here stay with the test program. Nothing moves between the two.',
    'switch.offYes': 'Yes, go back',
    'switch.stay': 'Stay here',

    'gone.title': 'The test program on this computer does not answer',
    'gone.body': 'We keep trying. You can wait, or practice without it.',
    'restarted.title': 'The test program was started again',
    'restarted.body': 'Your rides and test dollars there are gone. You can begin again with new test dollars.',
    'restarted.begin': 'Begin again',
    'wrong.title': 'Something does not add up',
    'wrong.body': 'The test program on this computer showed something that cannot be right. We send nothing until it is right again.',

    'full.title': 'The test program on this computer is full',
    'full.body': 'Too many people have rides there right now. As soon as one of them has finished, we go on by ourselves. You can wait, or practice without it.',
    'error.full': 'The test program on this computer is full. Nothing was sent. Please try again later.',

    'error.silent': 'The test program on this computer does not answer. Nothing was sent.',
    'error.unknownTitle': 'We do not know yet if this arrived',
    'error.unknown': 'We are checking.',
    'error.wrong': 'The test program on this computer showed something that cannot be right. We are not going on with this.',
    'error.restarted': 'The test program was started again. It no longer knows this ride.',
    'error.noDriver': 'No driver can take this ride right now.',
  },
  {
    'switch.on': 'Usar el programa de prueba de esta computadora',
    'switch.onDetail': 'Con sus propios viajes y dólares de prueba',
    'switch.onTitle': '¿Usar el programa de prueba de esta computadora?',
    'switch.onBody': 'Entonces un programa en esta computadora guarda el dinero de los viajes. Usted entra otra vez y recibe dólares de prueba nuevos. Sus viajes de práctica quedan como están. Nada pasa de un lado al otro.',
    'switch.onYes': 'Sí, usarlo',
    'switch.off': 'Practicar sin el programa de prueba',
    'switch.offDetail': 'Volver a los viajes que tenía allí',
    'switch.offTitle': '¿Practicar sin el programa de prueba?',
    'switch.offBody': 'Sus viajes y dólares de prueba de aquí se quedan con el programa de prueba. Nada pasa de un lado al otro.',
    'switch.offYes': 'Sí, volver',
    'switch.stay': 'Quedarme aquí',

    'gone.title': 'El programa de prueba de esta computadora no responde',
    'gone.body': 'Seguimos intentando. Puede esperar o practicar sin él.',
    'restarted.title': 'El programa de prueba se inició de nuevo',
    'restarted.body': 'Sus viajes y dólares de prueba de allí ya no existen. Puede empezar otra vez con dólares de prueba nuevos.',
    'restarted.begin': 'Empezar otra vez',
    'wrong.title': 'Algo no coincide',
    'wrong.body': 'El programa de prueba de esta computadora mostró algo que no puede ser correcto. No enviamos nada hasta que vuelva a estar bien.',

    'full.title': 'El programa de prueba de esta computadora está lleno',
    'full.body': 'Ahora mismo hay demasiadas personas con viajes allí. En cuanto una de ellas termine, seguimos solos. Puede esperar o practicar sin él.',
    'error.full': 'El programa de prueba de esta computadora está lleno. No se envió nada. Inténtelo más tarde.',

    'error.silent': 'El programa de prueba de esta computadora no responde. No se envió nada.',
    'error.unknownTitle': 'Todavía no sabemos si esto llegó',
    'error.unknown': 'Lo estamos revisando.',
    'error.wrong': 'El programa de prueba de esta computadora mostró algo que no puede ser correcto. No seguimos con esto.',
    'error.restarted': 'El programa de prueba se inició de nuevo. Ya no conoce este viaje.',
    'error.noDriver': 'Ahora mismo no hay quien haga este viaje.',
  },
);
