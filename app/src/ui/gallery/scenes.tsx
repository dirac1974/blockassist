import { useState, type ComponentType } from 'react';
import { View } from 'react-native';
import {
  Busy, Button, CarCard, ChoiceGroup, ConfirmDialog, EmptyState, FactRow, List, ListRow, MatchSign, Notice, NumberPlates, PinPad, PlaceRow, Price, Screen, Section, Skeleton, SplitBar, Text, TextField,
  Timeline, ToggleRow,
} from '..';
import { InTabs, TabBarSpace } from '../Screen';
import { TabBar } from '../TabBar';
import { useTheme } from '../theme';
import { AIRPORT, HOME, HOSPITAL, MARISOL, SampleMap, SHOP } from './samples';

const none = () => {};

function WithTabs({ mode, current, children }: { mode: 'rider' | 'driver'; current: string; children: React.ReactNode }) {
  const { wide } = useTheme();
  const [height, setHeight] = useState(0);
  return (
    <InTabs value>
      <TabBarSpace value={wide ? height : 0}>
        <View style={{ flex: 1 }}>{children}</View>
        <TabBar mode={mode} current={current} onGo={none} onHeight={setHeight} />
      </TabBarSpace>
    </InTabs>
  );
}

const Ride = () => (
  <WithTabs mode="rider" current="ride">
    <Screen title="Where to?" map={<SampleMap />} mapSize="small">
      <PlaceRow sign place={HOME} minutes={12} onPress={none} />
      <TextField label="Another place" icon="search" />
      <List>
        <PlaceRow place={HOSPITAL} minutes={9} onPress={none} />
        <PlaceRow place={SHOP} minutes={6} onPress={none} />
        <PlaceRow place={AIRPORT} minutes={18} onPress={none} />
      </List>
    </Screen>
  </WithTabs>
);

const PriceScene = () => (
  <Screen back title="To Desert Springs Hospital" map={<SampleMap />} footer={<Button label="Book this ride" onPress={none} />}>
    <View>
      <Price variant="hero" cents={1420} />
      <Text variant="bodyBold">This price will not change.</Text>
    </View>
    <View>
      <FactRow label="Driver reaches you in" value="6 minutes" />
      <FactRow label="Ride takes" value="14 minutes" />
    </View>
    <ListRow icon="wheelchair" title="Do you need help?" detail="Wheelchair, walker, help to the door" onPress={none} />
    <ListRow icon="money" title="How this price is made" onPress={none} />
  </Screen>
);

const Searching = () => (
  <Screen title="Looking for a driver" map={<SampleMap />} footer={<Button kind="secondary" label="Cancel this ride" onPress={none} />}>
    <Busy label="Asking drivers near you" detail="This usually takes less than 3 minutes." />
    <FactRow label="Your price" value="$14.20" money strong />
  </Screen>
);

const Found = () => (
  <Screen title="Marisol is 4 minutes away" map={<SampleMap />} footer={<Button kind="secondary" label="Cancel this ride" onPress={none} />}>
    <Text>Your sign word. Marisol’s phone shows the same one.</Text>
    <MatchSign word="Heron" flipId="gallery-found" />
    <CarCard driver={MARISOL} />
  </Screen>
);

const Arrived = () => (
  <Screen title="Marisol is here" footer={<Button kind="secondary" label="Cancel this ride" onPress={none} />}>
    <MatchSign word="Heron" flipId="gallery-arrived" />
    <Text>Check the word, the car and the plate. Then get in.</Text>
    <Section title="Tell your driver this number">
      <NumberPlates digits="4827" />
    </Section>
    <CarCard driver={MARISOL} />
  </Screen>
);

const Done = () => (
  <Screen
    title="You have arrived."
    footer={<><Button label="All good, pay the driver" onPress={none} /><Button kind="secondary" label="Something went wrong" onPress={none} /></>}
  >
    <View>
      <Text>Your fare</Text>
      <Price variant="hero" cents={1420} />
    </View>
    <Text>If you do nothing, we pay Marisol tomorrow at 2:14 PM.</Text>
    <MatchSign size="inline" word="Heron" />
  </Screen>
);

const Pin = () => {
  const [value, setValue] = useState('48');
  return (
    <Screen back title="Type the rider’s number" lead="Rosa will read you four numbers.">
      <PinPad value={value} onChange={setValue} error="That number did not match. 3 tries left." />
    </Screen>
  );
};

const Problem = () => {
  const [value, setValue] = useState<number | null>(5000);
  return (
    <Screen back title="What would be fair?" footer={<Button label="Send to Marisol" onPress={none} />}>
      <ChoiceGroup
        label="What would be fair?"
        showLabel={false}
        value={value}
        onChange={setValue}
        options={[
          { value: 10000, label: 'All of it back', amount: '$14.20' },
          { value: 5000, label: 'Half back', amount: '$7.10' },
          { value: 2500, label: 'A quarter back', amount: '$3.55' },
          { value: 0, label: 'No money back', detail: 'I just want it known' },
        ]}
      />
    </Screen>
  );
};

const Stands = () => (
  <Screen back title="Your neighbors are deciding">
    <SplitBar fareCents={1420} refundCents={355} viewer="rider" />
    <Timeline
      label="What happened and what comes next"
      steps={[
        { title: 'You reported a problem', when: 'Monday, 2:40 PM', state: 'done' },
        { title: 'Marisol offered $3.55 back', when: 'Monday, 5:05 PM', detail: 'You said no.', state: 'done' },
        { title: 'Five neighbors are deciding', when: 'Until Thursday, 9:00 AM', state: 'now' },
        { title: 'You see the decision here', state: 'next' },
      ]}
    />
  </Screen>
);

const Receipt = () => (
  <Screen back title="Receipt" lead="Monday, December 21, 2:14 PM">
    <MatchSign size="inline" word="Heron" />
    <View>
      <FactRow label="Base price" value="$3.00" money />
      <FactRow label="6.2 miles" value="$9.90" money />
      <FactRow label="Rounding" value="$1.30" money />
      <FactRow label="Total" value="$14.20" money strong />
    </View>
    <Notice title="Paid automatically">Nobody reported a problem within 24 hours.</Notice>
  </Screen>
);

const Me = () => {
  const [on, setOn] = useState(true);
  return (
    <WithTabs mode="rider" current="me/index">
      <Screen title="Rosa">
        <List>
          <ListRow icon="language" title="Language" value="English" onPress={none} />
          <ListRow icon="star" title="My places" detail="Home and 2 more" onPress={none} />
          <ListRow icon="people" title="My people" onPress={none} />
          <ListRow icon="money" title="How your money is held" onPress={none} />
          <ToggleRow icon="walker" label="I use a walker" value={on} onChange={setOn} />
        </List>
        <Button kind="quiet" label="Start over" onPress={none} />
      </Screen>
    </WithTabs>
  );
};

const Empty = () => (
  <WithTabs mode="driver" current="drive/earnings">
    <Screen title="Earnings"><EmptyState title="No rides yet" body="Go online and your first ride will show here." action={<Button label="Go online" onPress={none} />} /></Screen>
  </WithTabs>
);

const Dialog = () => (
  <>
    <Found />
    <ConfirmDialog open danger title="Cancel this ride?" body="It costs nothing. Marisol will stop driving to you." confirmLabel="Yes, cancel the ride" cancelLabel="Keep my ride" onConfirm={none} onClose={none} />
  </>
);

const Loading = () => <Screen title="My rides"><Skeleton rows={4} /></Screen>;

export const SCENES: Record<string, ComponentType> = {
  ride: Ride, price: PriceScene, searching: Searching, found: Found, arrived: Arrived, done: Done, pin: Pin, problem: Problem, stands: Stands, receipt: Receipt, me: Me, empty: Empty, dialog: Dialog, loading: Loading,
};
