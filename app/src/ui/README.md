# Screens in one page

Import everything from `@/ui` and words from `@/i18n`. See every part at `/ui-gallery` (`npm run web`), sample pages at `/ui-gallery?scene=ride`; their code is in `gallery/scenes.tsx`.

```tsx
import { formatUsd } from '@blockassist/core';
import { useT } from '@/i18n';
import { Button, FactRow, Price, Screen, Text } from '@/ui';

export default function PriceScreen() {
  const t = useT('rider');
  return (
    <Screen
      back
      title={t('price.title', { place: 'Home' })}
      map={<RideMap />}                                   // above the panel on phones, the rest of the window at 900+
      footer={<Button label={t('price.book')} onPress={book} loading={booking} />}
    >
      <Price variant="hero" cents={quote.totalCents} />
      <Text variant="bodyBold">{t('price.fixed')}</Text>
      <FactRow label={t('price.base')} value={formatUsd(300)} money />
    </Screen>
  );
}
```

## Words
Fill `src/i18n/<area>.ts`: English first, then Spanish (usted). A missing key, a missing `{placeholder}` or a word the spec bans fails `npm test` or the type check.

```ts
export const rider = dictionary(
  { 'price.title': 'To {place}', 'live.away': { one: '{count} minute away', other: '{count} minutes away' } },
  { 'price.title': 'A {place}', 'live.away': { one: 'A {count} minuto', other: 'A {count} minutos' } },
);
t('live.away', { count: 4 }); // placeholders are typed
```
Crypto words are allowed only in `account` keys that start with `money.`. Browser titles come from `common` (`page.*`); nothing to do.

## Rules that keep pages alike
- One `Screen` per route, one `title` (the level 1 heading), one primary `Button`, in `footer`. `Section` adds level 2 headings.
- When the title becomes about something new, `Screen` scrolls to its top and gives a lost focus to the title; minutes that tick do not count. A page with its own heading: `<Text ref={useTitleFocus()} heading={1} tabIndex={-1}>`.
- `Screen` spaces its children. Do not add outer padding, safe areas, the practice label or tabs.
- Help shows by itself; `help={false}` hides it, a path changes where it goes. On a problem page pass `back={{ onPress }}` to step back inside a flow.
- Colour from `useTheme().c`: green is go, marigold is the person holding the phone, red is help and danger. No other use.
- Never fix a height around words. At `textScale >= 1.5` put side-by-side things under each other.
- Always say why: `disabledReason="Choose where you are going first."`, not a dead button.

## Which part
| Need | Use |
|---|---|
| The word both phones show | `<MatchSign word="HERON" flipId={ride.id} />`, `size="inline"` on receipts |
| The rider's four digits / the driver typing them | `<NumberPlates digits={pin} />` / `<PinPad value onChange onComplete error />` |
| Where to go | `<PlaceRow place minutes onPress />` (or `to`) in a `<List>`; `sign` for Home only |
| Open a page | `<ListRow icon title detail value to="/me/places" />`: `to` makes a real link |
| Do something here | `<ListRow icon title detail value onPress />`: `onPress` makes a button; `<ToggleRow label value onChange />` |
| Your own card that opens a page | `<PressLink to style>`; never `role="link"` by hand, Enter does nothing on it |
| One answer of several | `<ChoiceGroup label options value onChange />`, dollars in `amount` |
| Typing | `<TextField label hint error value onChangeText />`; `digits={14}` for a phone number or a code: sign type, as large as 14 characters allow |
| Driver and car | `<CarCard driver={ride.driver} />` (`photo: 'long:2:0'` picks the drawn face) |
| Dated steps / shares of a fare | `<Timeline label steps />` / `<SplitBar fareCents refundCents viewer />` |
| On a short window (`useTheme().short`) | `<MatchSign height={88} />`, `<NumberPlates height={80} />`, `<CarAndPlate car compact />` |
| A view over or instead of a page, without its own address | `useBackCloses(open, close)`: the phone's or browser's Back closes it. `Sheet` and `ConfirmDialog` do it already |
| Anything only practice has | `<PracticeBox onSkip>text</PracticeBox>`: the button says "Skip ahead"; shows nothing with real rides |
| Something to know / something that just changed | `<Notice kind="info\|warn\|danger" title>` / add `live`, or call `announce(text)` |
| Are you sure | `<ConfirmDialog open danger title body confirmLabel cancelLabel onConfirm onClose />` |
| Waiting / nothing yet | `<Busy label />`, `<Skeleton rows />` / `<EmptyState title body action />` |

## Before you call a page done
Look at it at 390 and 1280 wide, light and dark, and at 360 wide with the browser's text size at 200%. `scripts/gallery-shots.mjs` shows how to check axe, cut-off words and target sizes.
