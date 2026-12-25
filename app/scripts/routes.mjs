// Writes the route files. One line each: screens live in src/features/.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
const R = {
  'welcome': 'account/Welcome', 'help': 'account/Help',
  '(tabs)/ride': 'rider/WhereTo', '(tabs)/rides/index': 'rider/MyRides', '(tabs)/me/index': 'account/Me',
  '(tabs)/drive/index': 'driver/Drive', '(tabs)/drive/earnings': 'driver/Earnings',
  'ride/pickup': 'rider/Pickup', 'ride/price': 'rider/Price', 'ride/live/[id]': 'rider/Live', 'ride/done/[id]': 'rider/Done',
  'receipt/[id]': 'rider/Receipt', 'problem/[id]': 'problem/Problem', 'safety/[id]': 'problem/Safety',
  'review/index': 'reviewer/Desk', 'review/[id]': 'reviewer/Case', 'community': 'reviewer/Community',
  'drive-setup': 'driver/Setup', 'me/places': 'account/MyPlaces', 'me/people': 'account/MyPeople', 'me/needs': 'account/MyNeeds', 'me/money': 'account/MoneyHeld',
};
for (const [route, feature] of Object.entries(R)) {
  const f = `src/app/${route}.tsx`, s = `src/features/${feature}.tsx`;
  mkdirSync(dirname(f), { recursive: true }); mkdirSync(dirname(s), { recursive: true });
  writeFileSync(f, `export { default } from '@/features/${feature}';\n`);
  if (!existsSync(s)) writeFileSync(s, `import { Text } from 'react-native';\n\n// Placeholder until the feature owner writes it.\nexport default function Screen() {\n  return <Text>${feature}</Text>;\n}\n`);
}
