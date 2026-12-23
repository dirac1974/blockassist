// Pure values, no React Native imports: the tests and the map read these too.

export interface Colors {
  ground: string; // behind everything
  panel: string; // where words sit
  tint: string; // quiet fill: selected choices, pressed rows
  ink: string;
  soft: string; // second-rank text, still 7:1
  line: string; // borders and dividers, 3:1
  go: string; // fill of the one main action
  goPressed: string;
  goEdge: string; // border that lifts a green fill off a dark ground
  goText: string; // green as text or icon
  onGo: string;
  you: string; // marigold: the person holding the phone, their word, their number
  onYou: string;
  danger: string;
  dangerPressed: string;
  dangerEdge: string;
  dangerText: string;
  dangerTint: string;
  onDanger: string;
  off: string; // fill of an unavailable button
  sign: string;
  onSign: string;
  metal: string; // back of the plate, bolts
  metalDark: string;
  ribbon: string;
  onRibbon: string;
  focus: string;
  focusGap: string;
  veil: string; // behind a dialog
  land: string;
  road: string;
  roadEdge: string;
  route: string;
}

export const light: Colors = {
  ground: '#EAF1EE',
  panel: '#FFFFFF',
  tint: '#DDEAE4',
  ink: '#12211D',
  soft: '#3B4A45',
  line: '#71837C',
  go: '#0B5943',
  goPressed: '#084634',
  goEdge: '#0B5943',
  goText: '#0B5943',
  onGo: '#FFFFFF',
  you: '#FFC21A',
  onYou: '#12211D',
  danger: '#A3201A',
  dangerPressed: '#8A1A15',
  dangerEdge: '#A3201A',
  dangerText: '#961B16',
  dangerTint: '#FBEBE9',
  onDanger: '#FFFFFF',
  off: '#DDE6E2',
  sign: '#0B5943',
  onSign: '#FFFFFF',
  metal: '#C3CCC8',
  metalDark: '#5F6E68',
  ribbon: '#12211D',
  onRibbon: '#FFFFFF',
  focus: '#12211D',
  focusGap: '#FFFFFF',
  veil: 'rgba(11, 21, 18, 0.62)',
  land: '#E3ECE8',
  road: '#FFFFFF',
  roadEdge: '#CBD8D2',
  route: '#0B5943',
};

export const dark: Colors = {
  ground: '#0B1512',
  panel: '#14221E',
  tint: '#1D302A',
  ink: '#F0F6F3',
  soft: '#BCCBC5',
  line: '#7D948C',
  go: '#0B5943',
  goPressed: '#084634',
  goEdge: '#7CC4AB',
  goText: '#93DBC1',
  onGo: '#FFFFFF',
  you: '#FFC21A',
  onYou: '#12211D',
  danger: '#A3201A',
  dangerPressed: '#8A1A15',
  dangerEdge: '#FFB9B2',
  dangerText: '#FFB9B2',
  dangerTint: '#3A1714',
  onDanger: '#FFFFFF',
  off: '#24332E',
  sign: '#0B5943',
  onSign: '#FFFFFF',
  metal: '#8E9C96',
  metalDark: '#3D4A45',
  ribbon: '#2B3F38',
  onRibbon: '#FFFFFF',
  focus: '#FFFFFF',
  focusGap: '#0B1512',
  veil: 'rgba(0, 0, 0, 0.72)',
  land: '#101D19',
  road: '#2A3E37',
  roadEdge: '#1A2A25',
  route: '#7CC4AB',
};

// Multiples of 4. Names, not numbers, in component code.
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 36, page: 20 } as const;
export const radius = { control: 14, panel: 22, plate: 10 } as const;
export const size = { target: 56, main: 64, dock: 460, wideFrom: 900, narrowBelow: 380, shortBelow: 800, lowBelow: 560 } as const;
export const motion = { flip: 720, slide: 240 } as const; // ms

export type Family = 'sign' | 'signBold' | 'text' | 'textBold' | 'textHeavy';
interface TypeStep { family: Family; size: number; line: number; track?: number }

// Body never goes below 18. Sizes are before the reader's own text-size setting.
export const type = {
  hero: { family: 'sign', size: 76, line: 80, track: -2 }, // one price on the page
  sign: { family: 'sign', size: 40, line: 46, track: -0.4 },
  placeBig: { family: 'sign', size: 30, line: 36, track: -0.3 }, // on the green guide sign
  place: { family: 'sign', size: 24, line: 30, track: -0.1 },
  amount: { family: 'sign', size: 24, line: 30, track: 0.3 },
  amountSmall: { family: 'signBold', size: 20, line: 28, track: 0.3 },
  title: { family: 'textHeavy', size: 36, line: 42, track: -0.5 },
  titleSmall: { family: 'textHeavy', size: 32, line: 38, track: -0.4 }, // beside the Help button on a narrow phone
  heading: { family: 'textBold', size: 26, line: 32, track: -0.2 },
  lead: { family: 'text', size: 22, line: 31 },
  body: { family: 'text', size: 20, line: 29 },
  bodyBold: { family: 'textBold', size: 20, line: 29 },
  button: { family: 'textBold', size: 22, line: 28 },
  small: { family: 'text', size: 18, line: 26 },
  smallBold: { family: 'textBold', size: 18, line: 26 },
} as const satisfies Record<string, TypeStep>;
export type TypeName = keyof typeof type;

// Overpass caps sit a tenth of an em above the middle of their line box
// ((descent - ascent + capHeight) / 2 from the font file). Every use shifts down by this.
export const OVERPASS_SHIFT = 0.1016;
export const isSignFamily = (family: Family) => family === 'sign' || family === 'signBold';
