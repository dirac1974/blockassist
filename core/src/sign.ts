import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { RULES } from './rules';

// Said aloud on a noisy street, so no two words may look or sound alike: test/sign.test.ts checks every pair and
// that the first four letters are enough. Keep out names of people and anything rude, sad, medical or scary.
export const SIGN_WORDS: readonly string[] = `
  ALMOND ANCHOR APRICOT AVOCADO BANANA BICYCLE BISCUIT BLOSSOM BLUEBIRD BRIDGE BROCCOLI BUFFALO BUTTON
  CABIN CACTUS CAMERA CANDLE CARDINAL CHESTNUT CHIPMUNK CINNAMON CIRCUS CLOVER COCONUT COMET COMPASS
  COOKIE CORAL CRICKET CUPCAKE DAFFODIL DIAMOND DOLPHIN DOORBELL DRAGON ELEPHANT EMERALD FALCON
  FEATHER FIDDLE FIREFLY FLAMINGO FOREST FOUNTAIN GALAXY GARDEN GIRAFFE GRANITE GUITAR HAMMOCK HARBOR
  HARMONICA HARVEST HAZELNUT HEDGEHOG HERON IGLOO ISLAND JACKET JIGSAW KEYBOARD LADYBUG LANTERN
  LAVENDER LEMONADE LIBRARY LIZARD LOBSTER MACARONI MAGNET MAILBOX MANGO MAPLE MARIGOLD MEADOW
  MOONLIGHT MUFFIN MUSHROOM MUSTARD NAPKIN NUTMEG OATMEAL OCEAN OCTOPUS OLIVE ORANGE OSTRICH PANCAKE
  PANDA PAPRIKA PARACHUTE PARROT PELICAN PENCIL PEPPER PICNIC PILLOW PINEAPPLE PLANET POPCORN POSTCARD
  POTATO PRETZEL PUMPKIN PUZZLE QUILT RABBIT RADISH RAINBOW SAILOR SANDWICH SAXOPHONE SCARF SEASHELL
  SNORKEL SNOWMAN SPARKLE SPINACH SPOON STARFISH SUNFLOWER SUNSET SWEATER TANGERINE TELESCOPE THIMBLE
  TIGER TRACTOR TRAIN TROPHY TRUMPET TULIP TURTLE TWILIGHT UMBRELLA UNICORN VANILLA VELVET VILLAGE
  WAFFLE WALNUT WHISTLE WINDOW YOGURT ZEBRA ZUCCHINI
`.trim().split(/\s+/);

/** The same seed always gives the same word. */
export function signWordFor(seed: string): string {
  const number = parseInt(bytesToHex(sha256(utf8ToBytes(seed))).slice(0, 12), 16);
  return SIGN_WORDS[number % SIGN_WORDS.length]!;
}

/** Easy to guess: all the same digit, a straight run up or down, or the same pair twice. */
export function isWeakPin(pin: string): boolean {
  const steps = [...pin].slice(1).map((digit, i) => Number(digit) - Number(pin[i]));
  const evenSteps = steps.every((s) => s === steps[0]) && Math.abs(steps[0]!) <= 1;
  return evenSteps || pin.slice(0, 2) === pin.slice(2);
}

const PIN_COUNT = 10 ** RULES.start.pinDigits;
// Two random bytes reach 65535. Numbers above the last full round of PINs would favor the low ones, so skip them.
const FAIR_LIMIT = Math.floor(65_536 / PIN_COUNT) * PIN_COUNT;

/** Pass 32 bytes from a secure random source. Throws, instead of settling for a weak PIN, if none of them fit. */
export function pinFromRandom(bytes: Uint8Array): string {
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const number = bytes[i]! * 256 + bytes[i + 1]!;
    const pin = String(number % PIN_COUNT).padStart(RULES.start.pinDigits, '0');
    if (number < FAIR_LIMIT && !isWeakPin(pin)) return pin;
  }
  throw new RangeError('Not enough random bytes for a PIN');
}

/** Spaces and dashes in what the driver typed do not matter. */
export const pinMatches = (typed: string, pin: string): boolean => typed.replace(/[\s-]/g, '') === pin;
