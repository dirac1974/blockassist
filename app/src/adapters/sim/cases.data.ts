import type { Bps, ProblemKind, Role } from '@blockassist/core';
import type { Said } from './words';

/**
 * Practice cases for reviewers. Every story is invented. `leans` is what the facts support; simulated neighbors answer
 * around it. All of them are written so that a kind person could honestly choose more than one answer.
 */
export interface Story {
  id: string;
  kind: ProblemKind;
  by: Role;
  from: string; // place ids from the familiar places
  to: string;
  via?: string; // the driver went past here, which was not on the way
  shortBy?: number; // meters
  lateBy?: number; // minutes
  slowBy?: number; // extra minutes on the road
  asks: Bps | null;
  offers: Bps | null; // the driver's last offer
  leans: Bps;
  rider: Said | null;
  driver: Said | null;
}

const HOME = 'practice-home';

export const STORIES: readonly Story[] = [
  {
    id: 'corner', kind: 'wrong_place', by: 'rider', from: HOME, to: 'sunrise-hospital', shortBy: 800, asks: 5000, offers: 0, leans: 2500,
    rider: {
      en: 'The driver stopped at a corner and said this was close enough. I walk with a cane. It took me fifteen minutes to get to the door in the heat.',
      es: 'El conductor paró en una esquina y dijo que ya estaba cerca. Camino con bastón. Tardé quince minutos en llegar a la puerta con ese calor.',
    },
    driver: {
      en: 'The road to the main door was blocked for repairs. I asked if the corner was all right and I heard a yes. I would have tried the other side.',
      es: 'La calle de la entrada estaba cerrada por obras. Pregunté si la esquina estaba bien y entendí que sí. Habría probado por el otro lado.',
    },
  },
  {
    id: 'late-doctor', kind: 'very_late', by: 'rider', from: HOME, to: 'umc', lateBy: 34, asks: 5000, offers: 1000, leans: 2500,
    rider: {
      en: 'The app said 8 minutes. The car came 34 minutes after that time. I missed my appointment and now I have to wait three weeks for a new one.',
      es: 'La aplicación decía 8 minutos. El auto llegó 34 minutos después de esa hora. Perdí mi cita y ahora tengo que esperar tres semanas.',
    },
    driver: {
      en: 'My ride before this one took much longer than planned. I should have let this ride go to someone else. The drive itself went well.',
      es: 'El viaje anterior duró mucho más de lo previsto. Debí dejar este viaje a otra persona. El trayecto en sí salió bien.',
    },
  },
  {
    id: 'long-way', kind: 'wrong_route', by: 'rider', from: 'umc', to: 'springs-preserve', via: HOME, asks: 7500, offers: null, leans: 5000,
    rider: {
      en: 'I have made this trip many times. It takes about ten minutes. We went far to the west first and then came back. I told the driver twice.',
      es: 'He hecho este viaje muchas veces. Son unos diez minutos. Primero fuimos muy al oeste y luego volvimos. Se lo dije dos veces al conductor.',
    },
    driver: {
      en: 'I missed one turn and my phone gave me a new way. It was longer than I thought. The price did not change, so the rider paid nothing extra.',
      es: 'Me pasé una vuelta y el teléfono me dio otro camino. Fue más largo de lo que pensaba. El precio no cambió, así que no se pagó nada de más.',
    },
  },
  {
    id: 'smoke', kind: 'car_condition', by: 'rider', from: HOME, to: 'boulevard-mall', asks: 2500, offers: 0, leans: 2500,
    rider: {
      en: 'The car smelled strongly of smoke. I have asthma and I coughed the whole way, even with the window open.',
      es: 'El auto olía mucho a humo. Tengo asma y tosí todo el camino, aun con la ventana abierta.',
    },
    driver: {
      en: 'I do not smoke. The person before may have had it on their clothes. Nobody said anything to me during the ride.',
      es: 'Yo no fumo. Quizá la persona anterior lo traía en la ropa. Nadie me dijo nada durante el viaje.',
    },
  },
  {
    id: 'phone-call', kind: 'behaviour', by: 'rider', from: 'clark-county-library', to: HOME, asks: 2500, offers: null, leans: 0,
    rider: {
      en: 'The driver talked on a speaker phone the whole way. I asked for quiet and was told it was a family matter. It was not a pleasant ride.',
      es: 'El conductor habló por teléfono en altavoz todo el camino. Le pedí silencio y me dijo que era un asunto familiar. No fue un viaje agradable.',
    },
    driver: {
      en: 'My daughter called from the hospital, so I answered. My hands were free the whole time. I should have explained it better.',
      es: 'Mi hija llamó desde el hospital y contesté. Tuve las manos libres todo el tiempo. Debí explicarlo mejor.',
    },
  },
  {
    id: 'milk', kind: 'damage_or_mess', by: 'driver', from: 'trader-joes-washington', to: HOME, asks: 0, offers: null, leans: 0,
    rider: {
      en: 'A carton leaked in my bag and I did not see it. I offered to wipe it up. I also waited ten minutes for the car, so I think half is fair.',
      es: 'Un cartón goteó en mi bolsa y no lo vi. Me ofrecí a limpiarlo. También esperé diez minutos el auto, así que creo que la mitad es justo.',
    },
    driver: {
      en: 'Milk ran all over the back seat. I had to stop working for the day to clean it. I would like to keep the full price of the ride.',
      es: 'Se derramó leche por todo el asiento de atrás. Tuve que dejar de trabajar ese día para limpiarlo. Quisiera conservar el precio completo.',
    },
  },
  {
    id: 'asked-to-stop', kind: 'wrong_place', by: 'rider', from: HOME, to: 'meadows-mall', shortBy: 650, asks: 5000, offers: null, leans: 0,
    rider: {
      en: 'We never got to the mall entrance. I paid for the whole way and had to cross a big parking lot with my bags.',
      es: 'Nunca llegamos a la entrada del centro comercial. Pagué todo el camino y tuve que cruzar un estacionamiento grande con mis bolsas.',
    },
    driver: {
      en: 'The rider asked me to stop at the bank on the corner and got out there. I waited five minutes and asked if we should go on. The answer was no.',
      es: 'Me pidió parar en el banco de la esquina y se bajó ahí. Esperé cinco minutos y pregunté si seguíamos. Me dijo que no.',
    },
  },
  {
    id: 'late-rain', kind: 'very_late', by: 'rider', from: HOME, to: 'st-anne', lateBy: 19, asks: 2500, offers: null, leans: 2500,
    rider: {
      en: 'I stood outside in the rain for 19 extra minutes. I could see on the map that the car was not moving. Nobody told me why.',
      es: 'Esperé afuera bajo la lluvia 19 minutos más. En el mapa veía que el auto no se movía. Nadie me dijo por qué.',
    },
    driver: {
      en: 'Water covered the road and the police sent every car back. I could not have come any faster, and I could not type while driving.',
      es: 'El agua cubrió la calle y la policía hizo regresar a todos. No pude llegar más rápido, y no podía escribir mientras manejaba.',
    },
  },
  {
    id: 'closed-ramp', kind: 'wrong_route', by: 'rider', from: HOME, to: 'fremont-street', slowBy: 11, asks: 2500, offers: 200, leans: 0,
    rider: {
      en: 'The ride took much longer than the app said. We sat in traffic on small streets. I think the driver should have used the freeway.',
      es: 'El viaje duró mucho más de lo que decía la aplicación. Estuvimos parados en calles pequeñas. Creo que debió usar la autopista.',
    },
    driver: {
      en: 'The freeway entrance was closed that evening. I took the next best way. The rider still paid the price from the start.',
      es: 'La entrada a la autopista estaba cerrada esa tarde. Tomé el siguiente mejor camino. Se pagó el mismo precio del principio.',
    },
  },
  {
    id: 'price-question', kind: 'wrong_charge', by: 'rider', from: 'bellagio', to: HOME, asks: 5000, offers: null, leans: 0,
    rider: {
      en: 'A friend made the same trip last month and paid less. I do not understand why mine cost more.',
      es: 'Una amistad hizo el mismo viaje el mes pasado y pagó menos. No entiendo por qué el mío costó más.',
    },
    driver: {
      en: 'I do not set the price. The app showed it before the ride and it stayed the same. We went straight there with no stops.',
      es: 'Yo no pongo el precio. La aplicación lo mostró antes del viaje y no cambió. Fuimos directo, sin paradas.',
    },
  },
  {
    id: 'hot-car', kind: 'car_condition', by: 'rider', from: HOME, to: 'valley-hospital', asks: 7500, offers: 300, leans: 5000,
    rider: {
      en: 'It was over 100 degrees and the cooling did not work. The windows in the back did not open. I felt sick when I got there.',
      es: 'Hacía más de 40 grados y el aire no funcionaba. Las ventanas de atrás no se abrían. Llegué con malestar.',
    },
    driver: null,
  },
  {
    id: 'no-help', kind: 'behaviour', by: 'rider', from: HOME, to: 'lorenzi-park', asks: 5000, offers: null, leans: 2500,
    rider: {
      en: 'I had asked for help to the door when I booked. The driver stayed in the car and I carried my walker down the steps by myself.',
      es: 'Al pedir el viaje indiqué que necesitaba ayuda hasta la puerta. El conductor se quedó en el auto y bajé los escalones con mi andador sin ayuda.',
    },
    driver: {
      en: 'I was parked where stopping is not allowed, so I could not leave the car. I did open the trunk and put the walker inside.',
      es: 'Estaba en un lugar donde no se permite parar y no podía dejar el auto. Sí abrí el maletero y guardé el andador.',
    },
  },
];
