import type { LngLat, Place } from '@blockassist/core';

// Public places only. Coordinates and most addresses come from OpenStreetMap
// (© OpenStreetMap contributors, ODbL), read on 2026-12-23. Addresses missing there were
// checked against the place's own site or a public directory the same day.
type Row = [id: string, kind: Place['kind'], name: string, detail: string, lng: number, lat: number, alsoCalled?: string];

const ROWS: Row[] = [
  ['sunrise-hospital', 'medical', 'Sunrise Hospital', '3186 S Maryland Pkwy', -115.13552, 36.1331, 'medical center emergency'],
  ['umc', 'medical', 'University Medical Center', '1800 W Charleston Blvd', -115.16774, 36.16029, 'umc hospital emergency trauma'],
  ['valley-hospital', 'medical', 'Valley Hospital', '620 Shadow Ln', -115.16662, 36.16345, 'medical center emergency'],
  ['spring-valley-hospital', 'medical', 'Spring Valley Hospital', '5400 S Rainbow Blvd', -115.24065, 36.09062, 'emergency'],
  ['summerlin-hospital', 'medical', 'Summerlin Hospital', '657 N Town Center Dr', -115.317, 36.1812, 'emergency'],
  ['mountainview-hospital', 'medical', 'MountainView Hospital', '3100 N Tenaya Way', -115.24894, 36.2154, 'mountain view emergency'],
  ['southern-hills-hospital', 'medical', 'Southern Hills Hospital', '9300 W Sunset Rd', -115.29535, 36.07216, 'emergency'],
  ['st-rose-siena', 'medical', 'St. Rose Hospital, Siena', '3001 St Rose Pkwy, Henderson', -115.11555, 36.0046, 'saint rose dominican emergency'],
  ['henderson-hospital', 'medical', 'Henderson Hospital', '1050 W Galleria Dr, Henderson', -115.02993, 36.07274, 'emergency'],
  ['va-medical-center', 'medical', 'VA Medical Center', '6900 N Pecos Rd, North Las Vegas', -115.09404, 36.28563, 'veterans hospital'],
  ['ruvo-center', 'medical', 'Lou Ruvo Center for Brain Health', '888 W Bonneville Ave', -115.15439, 36.16764, 'cleveland clinic doctor'],

  ['costco-pavilion', 'shop', 'Costco, Summerlin', '801 S Pavilion Center Dr', -115.33294, 36.16354, 'grocery warehouse'],
  ['costco-buffalo', 'shop', 'Costco, Buffalo Drive', '6880 S Buffalo Dr', -115.25805, 36.06376, 'grocery warehouse'],
  ['trader-joes-washington', 'shop', "Trader Joe's, Washington Avenue", '7575 W Washington Ave', -115.2578, 36.18061, 'grocery supermarket'],
  ['whole-foods-town-square', 'shop', 'Whole Foods, Town Square', '6689 Las Vegas Blvd S', -115.17425, 36.06762, 'grocery supermarket'],
  ['boulevard-mall', 'shop', 'The Boulevard Mall', '3528 S Maryland Pkwy', -115.13511, 36.12453, 'shopping'],
  ['meadows-mall', 'shop', 'Meadows Mall', '4300 Meadows Ln', -115.19663, 36.17226, 'shopping'],
  ['fashion-show', 'shop', 'Fashion Show Mall', '3200 Las Vegas Blvd S', -115.1716, 36.12724, 'shopping strip'],
  ['galleria-sunset', 'shop', 'Galleria at Sunset', '1300 W Sunset Rd, Henderson', -115.0424, 36.06733, 'mall shopping'],
  ['town-square', 'shop', 'Town Square', '6605 Las Vegas Blvd S', -115.17638, 36.06766, 'mall shopping'],
  ['downtown-summerlin', 'shop', 'Downtown Summerlin', '1980 Festival Plaza Dr', -115.33357, 36.14891, 'mall shopping'],
  ['north-outlets', 'shop', 'North Premium Outlets', '875 S Grand Central Pkwy', -115.15768, 36.16351, 'mall shopping las vegas'],
  ['south-outlets', 'shop', 'South Premium Outlets', '7400 Las Vegas Blvd S', -115.16914, 36.0536, 'mall shopping las vegas'],

  ['airport-t1', 'airport', 'Airport, Terminal 1', 'Harry Reid International Airport', -115.14982, 36.08548, 'las mccarran flight'],
  ['airport-t3', 'airport', 'Airport, Terminal 3', 'Harry Reid International Airport', -115.13663, 36.087, 'las mccarran flight international'],

  ['springs-preserve', 'fun', 'Springs Preserve', '333 S Valley View Blvd', -115.18565, 36.17143, 'garden museum'],
  ['discovery-museum', 'fun', "Discovery Children's Museum", '360 Promenade Pl', -115.15258, 36.16872, 'kids'],
  ['mob-museum', 'fun', 'The Mob Museum', '300 Stewart Ave', -115.14127, 36.1728],
  ['neon-museum', 'fun', 'The Neon Museum', '770 Las Vegas Blvd N', -115.13521, 36.17669],
  ['fremont-street', 'fun', 'Fremont Street Experience', 'Fremont St, downtown', -115.14358, 36.1705, 'old vegas'],
  ['bellagio', 'fun', 'Bellagio', '3600 Las Vegas Blvd S', -115.17657, 36.11229, 'fountains casino hotel strip'],
  ['high-roller', 'fun', 'High Roller', '3545 Las Vegas Blvd S', -115.16816, 36.11756, 'linq ferris wheel strip'],
  ['sphere', 'fun', 'Sphere', '255 Sands Ave', -115.16207, 36.12124, 'concert'],
  ['orleans', 'fun', 'The Orleans', '4500 W Tropicana Ave', -115.20182, 36.10347, 'casino hotel bowling movies'],
  ['south-point', 'fun', 'South Point', '9777 Las Vegas Blvd S', -115.17503, 36.01124, 'casino hotel bowling movies'],
  ['sams-town', 'fun', "Sam's Town", '5111 Boulder Hwy', -115.06238, 36.11298, 'casino hotel bowling movies'],
  ['allegiant-stadium', 'fun', 'Allegiant Stadium', '3333 Al Davis Way', -115.18333, 36.09073, 'raiders football'],
  ['t-mobile-arena', 'fun', 'T-Mobile Arena', '3780 Las Vegas Blvd S', -115.17819, 36.10266, 'golden knights hockey concert'],
  ['las-vegas-ballpark', 'fun', 'Las Vegas Ballpark', '1650 S Pavilion Center Dr', -115.32957, 36.15282, 'aviators baseball'],
  ['welcome-sign', 'fun', 'Welcome to Las Vegas sign', '5200 Las Vegas Blvd S', -115.17277, 36.08206, 'fabulous photo'],
  ['clark-county-library', 'fun', 'Clark County Library', '1401 E Flamingo Rd', -115.135, 36.11369, 'books'],
  ['sahara-west-library', 'fun', 'Sahara West Library', '9600 W Sahara Ave', -115.30471, 36.14527, 'books'],
  ['paseo-verde-library', 'fun', 'Paseo Verde Library', '280 S Green Valley Pkwy, Henderson', -115.07989, 36.01754, 'books'],
  ['sunset-park', 'fun', 'Sunset Park', '2601 E Sunset Rd', -115.11228, 36.06432, 'lake picnic'],
  ['lorenzi-park', 'fun', 'Lorenzi Park', '3333 W Washington Ave', -115.1846, 36.17924, 'senior center picnic'],
  ['craig-ranch-park', 'fun', 'Craig Ranch Park', '628 W Craig Rd, North Las Vegas', -115.14919, 36.24329, 'regional picnic'],

  ['omelet-house', 'food', 'Omelet House', '2160 W Charleston Blvd', -115.17127, 36.15951, 'breakfast restaurant'],
  ['peppermill', 'food', 'Peppermill', '2985 Las Vegas Blvd S', -115.16309, 36.13365, 'diner restaurant strip'],
  ['lotus-of-siam', 'food', 'Lotus of Siam', '620 E Flamingo Rd', -115.14971, 36.11516, 'thai restaurant'],
  ['tacos-el-gordo', 'food', 'Tacos El Gordo', '1724 E Charleston Blvd', -115.1266, 36.15849, 'mexican restaurant'],
  ['blueberry-hill', 'food', 'Blueberry Hill', '3790 E Flamingo Rd', -115.09237, 36.11618, 'breakfast restaurant'],
  ['chinatown-plaza', 'food', 'Chinatown Plaza', '4255 Spring Mountain Rd', -115.19608, 36.12573, 'chinese restaurant shopping'],

  ['guardian-angel', 'worship', 'Guardian Angel Cathedral', '302 Cathedral Way', -115.16347, 36.13052, 'catholic church'],
  ['st-anne', 'worship', 'St. Anne Catholic Church', '1901 S Maryland Pkwy', -115.13608, 36.14836, 'saint anne'],
  ['st-joan-of-arc', 'worship', 'St. Joan of Arc Catholic Church', '315 S Casino Center Blvd', -115.14553, 36.16777, 'saint joan'],
  ['first-presbyterian', 'worship', 'First Presbyterian Church', 'W Charleston Blvd, near downtown', -115.16249, 36.15763],
  ['temple-beth-sholom', 'worship', 'Temple Beth Sholom', '10700 Havenwood Ln', -115.32614, 36.13383, 'synagogue jewish'],
  ['islamic-center', 'worship', 'Islamic Information Center', '1610 E Russell Rd', -115.13061, 36.08946, 'mosque masjid muslim'],
  ['las-vegas-temple', 'worship', 'Las Vegas Nevada Temple', '827 Temple View Dr', -115.01989, 36.17462, 'latter-day saints lds church'],

  ['unlv', 'address', 'UNLV', '4505 S Maryland Pkwy', -115.14282, 36.10667, 'university of nevada campus college'],
  ['government-center', 'address', 'Clark County Government Center', '500 S Grand Central Pkwy', -115.15389, 36.16582, 'county offices'],
  ['dmv-sahara', 'address', 'DMV, East Sahara', '2701 E Sahara Ave', -115.11155, 36.14587, 'driver license motor vehicles'],
  ['dmv-flamingo', 'address', 'DMV, West Flamingo', '8250 W Flamingo Rd', -115.27117, 36.11607, 'driver license motor vehicles'],
  ['transit-center', 'address', 'Bonneville Transit Center', '101 E Bonneville Ave', -115.14913, 36.16463, 'bus rtc'],
];

export const FAMILIAR_PLACES: readonly Place[] = ROWS.map(([id, kind, name, detail, lng, lat]) => ({ id, kind, name, detail, at: [lng, lat] as const }));
export const OTHER_NAMES: ReadonlyMap<string, string> = new Map(ROWS.map((r) => [r[0], r[6] ?? '']));

// A street corner, not anybody's house.
export const PRACTICE_HOME: Place = {
  id: 'practice-home',
  kind: 'home',
  name: 'Practice home',
  detail: 'Corner of Oakey Blvd and Decatur Blvd (practice)',
  at: [-115.20827, 36.15173],
};

// The few names drawn on the map so that people can tell where they are.
export const LANDMARKS: readonly { name: string; at: LngLat }[] = [
  ['Airport', 'airport-t1'], ['Sphere', 'sphere'], ['Fremont Street', 'fremont-street'], ['UNLV', 'unlv'], ['Springs Preserve', 'springs-preserve'],
  ['Bellagio', 'bellagio'], ['Allegiant Stadium', 'allegiant-stadium'], ['Sunset Park', 'sunset-park'], ['South Point', 'south-point'],
  ['Downtown Summerlin', 'downtown-summerlin'], ['Sunrise Hospital', 'sunrise-hospital'], ['Meadows Mall', 'meadows-mall'], ["Sam's Town", 'sams-town'],
  ['Craig Ranch Park', 'craig-ranch-park'], ['Galleria at Sunset', 'galleria-sunset'],
].flatMap(([name, id]) => {
  const place = FAMILIAR_PLACES.find((p) => p.id === id);
  return place && name ? [{ name, at: place.at }] : [];
});
