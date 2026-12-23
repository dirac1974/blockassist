import { useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import {
  Avatar, BackButton, Busy, Button, CarAndPlate, CarCard, CarDrawing, ChoiceGroup, ConfirmDialog, EmptyState, FactRow, HelpButton, LicensePlate, List, ListRow, MatchSign, Notice, NumberPlates, PinPad, PlaceRow, PracticeBox, Price,
  Section, Sheet, Skeleton, SplitBar, Text, TextField, Timeline, ToggleRow, useTheme,
} from '..';
import { TabBar } from '../TabBar';
import { type, space, type Colors, type TypeName } from '../tokens';
import { AIRPORT, HOME, HOSPITAL, MARISOL, WALTER } from './samples';
import { SCENES } from './scenes';

const none = () => {};

/** Every component and state: /ui-gallery. A whole sample page: /ui-gallery?scene=ride. */
export default function Gallery() {
  const { scene } = useLocalSearchParams<{ scene?: string }>();
  const Scene = scene ? SCENES[scene] : undefined;
  return Scene ? <Scene /> : <Everything />;
}

function Block({ name, children }: { name: string; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <View testID={`block-${name}`} style={{ gap: space.lg, paddingVertical: space.xl, borderTopWidth: 1, borderTopColor: c.line }}>
      <Text variant="heading" heading={2}>{name}</Text>
      {children}
    </View>
  );
}

const SWATCHES: (keyof Colors)[] = ['ground', 'panel', 'tint', 'ink', 'soft', 'line', 'go', 'goText', 'you', 'danger', 'dangerText', 'dangerTint', 'off', 'land', 'road', 'route'];

function Everything() {
  const { c } = useTheme();
  const [choice, setChoice] = useState<string | null>('half');
  const [on, setOn] = useState(true);
  const [off, setOff] = useState(false);
  const [pin, setPin] = useState('482');
  const [name, setName] = useState('Rosa');
  const [open, setOpen] = useState<'sheet' | 'confirm' | null>(null);
  return (
    <ScrollView role="main" testID="gallery" style={{ flex: 1, backgroundColor: c.panel }} contentContainerStyle={{ width: '100%', maxWidth: 620, alignSelf: 'center', padding: space.page, paddingBottom: 80 }}>
      <Text variant="title" heading={1} style={{ marginBottom: space.lg }}>Components</Text>

      <Block name="Match sign">
        <MatchSign word="Heron" />
        <MatchSign word="Hummingbird" />
        {['Kite', 'Waffle', 'Bicycle'].map((word) => <MatchSign key={word} word={word} height={88} />)}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg }}><MatchSign size="inline" word="Heron" /><MatchSign size="inline" word="Saxophone" /></View>
      </Block>
      <Block name="Number plates"><NumberPlates digits="4827" /><NumberPlates digits="4027" height={80} /></Block>
      <Block name="Price">
        <Price variant="hero" cents={1420} />
        <Price cents={800} />
      </Block>
      <Block name="Buttons">
        <Button label="Book this ride" onPress={none} />
        <Button label="Call 911" kind="danger" icon="phone" onPress={none} />
        <Button label="Something went wrong" kind="secondary" onPress={none} />
        <Button label="Not today" kind="quiet" onPress={none} />
        <Button label="Book this ride" loading onPress={none} />
        <Button label="Book this ride" disabledReason="Choose where you are going first." onPress={none} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}><BackButton /><HelpButton /></View>
      </Block>
      <Block name="Places">
        <PlaceRow sign place={HOME} minutes={12} onPress={none} />
        <List>
          <PlaceRow place={HOSPITAL} minutes={9} onPress={none} />
          <PlaceRow place={AIRPORT} minutes={18} onPress={none} />
        </List>
      </Block>
      <Block name="Rows">
        <List>
          <ListRow icon="language" title="Language" value="English" onPress={none} />
          <ListRow icon="user" title="My name" value="Rosa" onPress={none} />
          <ListRow icon="people" title="My people" detail="Ana and one more" to="/me/people" />
          <ListRow title="Only a fact, not a link" value="Yes" />
        </List>
        <View>
          <FactRow label="6.2 miles" value="$9.90" money />
          <FactRow label="Total" value="$14.20" money strong />
        </View>
      </Block>
      <Block name="Choices">
        <ChoiceGroup
          label="What would be fair?"
          value={choice}
          onChange={setChoice}
          options={[{ value: 'all', label: 'All of it back', amount: '$14.20' }, { value: 'half', label: 'Half back', amount: '$7.10' }, { value: 'known', label: 'No money back', detail: 'I just want it known' }]}
        />
      </Block>
      <Block name="Switches">
        <ToggleRow icon="wheelchair" label="I use a wheelchair" detail="You get a car with a ramp" value={on} onChange={setOn} />
        <ToggleRow icon="animal" label="I travel with a service animal" value={off} onChange={setOff} />
      </Block>
      <Block name="Text fields">
        <TextField label="Your first name" value={name} onChangeText={setName} />
        <TextField label="Search for a place" icon="search" hint="A name or a street address" />
        <TextField label="Phone number" keyboardType="phone-pad" defaultValue="702 555" error="Type all 10 numbers of the phone number." />
        <TextField label="What happened, in your words" multiline />
      </Block>
      <Block name="Number pad"><PinPad value={pin} onChange={setPin} error="That number did not match. 3 tries left." /></Block>
      <Block name="Driver and car">
        <CarCard driver={MARISOL} />
        <CarCard driver={WALTER} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg }}>
          {['#12181B', '#B9BEC0', '#8E1F1F', '#D9A520'].map((color) => <CarDrawing key={color} color={color} width={140} />)}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>{['rosa', 'henry', 'mei', 'andre', 'lupe', 'joan', 'sam', 'olga'].map((id) => <Avatar key={id} id={id} />)}</View>
        <LicensePlate plate="LV 7204X" />
        <CarAndPlate car={MARISOL.car} compact />
      </Block>
      <Block name="Timeline">
        <Timeline
          label="Sample steps"
          steps={[
            { title: 'You reported a problem', when: 'Monday, 2:40 PM', state: 'done' },
            { title: 'Five neighbors are deciding', when: 'Until Thursday, 9:00 AM', detail: 'Three have answered.', state: 'now' },
            { title: 'You see the decision here', state: 'next' },
          ]}
        />
      </Block>
      <Block name="Split of a fare">
        <SplitBar fareCents={1420} refundCents={355} viewer="rider" />
        <SplitBar fareCents={1420} refundCents={710} viewer="driver" />
        <SplitBar fareCents={1420} refundCents={0} viewer={null} />
      </Block>
      <Block name="Notices">
        <PracticeBox onSkip={none}>The car on the map does not really move.</PracticeBox>
        <Notice title="Paid automatically">Nobody reported a problem within 24 hours.</Notice>
        <Notice kind="warn" title="We could not find you">Choose your pickup place from the list.</Notice>
        <Notice kind="danger" title="Your ride is on hold">Your fare stays set aside.</Notice>
      </Block>
      <Block name="Waiting">
        <Busy label="Looking for a driver" detail="This usually takes less than 3 minutes." />
        <Skeleton rows={2} />
      </Block>
      <Block name="Nothing here yet"><EmptyState title="No rides yet" body="Your rides will show here." action={<Button label="Where to?" onPress={none} />} /></Block>
      <Block name="Panels">
        <Button kind="secondary" label="Open a sheet" onPress={() => setOpen('sheet')} />
        <Button kind="secondary" label="Open a question" onPress={() => setOpen('confirm')} />
        <Sheet open={open === 'sheet'} onClose={() => setOpen(null)} title="How this price is made"><FactRow label="Base price" value="$3.00" money /><FactRow label="6.2 miles" value="$9.90" money /></Sheet>
        <ConfirmDialog
          open={open === 'confirm'} danger title="Cancel this ride?" body="It costs nothing. Marisol will stop driving to you."
          confirmLabel="Yes, cancel the ride" cancelLabel="Keep my ride" onConfirm={() => setOpen(null)} onClose={() => setOpen(null)}
        />
      </Block>
      <Block name="Type">
        {(Object.keys(type) as TypeName[]).map((step) => <Text key={step} variant={step} maxScale={step === 'hero' ? 1 : undefined}>{step === 'hero' ? '$14.20' : `Flamingo Rd, ${step}`}</Text>)}
      </Block>
      <Block name="Colors">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
          {SWATCHES.map((role) => (
            <View key={role} style={{ minWidth: 128, gap: 4 }}><View style={{ height: 48, borderRadius: 8, borderWidth: 1, borderColor: c.line, backgroundColor: c[role] }} /><Text variant="small">{role}</Text></View>
          ))}
        </View>
      </Block>
      <Block name="Tab bars">
        <View style={{ height: 90 }}><TabBar mode="rider" current="ride" /></View>
      </Block>
      <Section title="Sample pages">
        <List>{Object.keys(SCENES).map((id) => <ListRow key={id} title={id} to={{ pathname: '/ui-gallery', params: { scene: id } }} />)}</List>
      </Section>
    </ScrollView>
  );
}
