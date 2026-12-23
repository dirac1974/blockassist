import { useIsFocused, type Href } from 'expo-router';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View, type HostInstance, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { pinsFooter } from './footerPin';
import { BackButton, HelpButton } from './HeaderButtons';
import { StreetBackdrop } from './StreetBackdrop';
import { Text } from './Text';
import { isWeb, useTheme } from './theme';
import { radius, size, space } from './tokens';

/** On wide windows the tab bar floats over the bottom of the panel; pages leave it this much room. */
export const TabBarSpace = createContext(0);
/** True inside the tab pages, where the tab bar already covers the bottom safe area. */
export const InTabs = createContext(false);

export interface ScreenProps {
  title?: string; // the page heading. Leave out only if the page draws its own level 1 heading
  lead?: string; // one sentence under the title
  back?: boolean | { label?: string; to?: Href; onPress?: () => void };
  help?: boolean | Href; // shown unless false
  footer?: ReactNode; // the main action, always in reach
  map?: ReactNode; // fills its slot: above the panel on phones, the rest of the window at 900+
  mapSize?: keyof typeof MAP_SHARE;
  children?: ReactNode;
}

const MAP_SHARE = { small: 0.24, medium: 0.36, large: 0.5 } as const;

export function Screen({ title, lead, back = false, help = true, footer, map, mapSize = 'medium', children }: ScreenProps) {
  const { c, wide, width, height, narrow, short, textScale, topInset } = useTheme();
  const insets = useSafeAreaInsets();
  const inTabs = useContext(InTabs);
  const tabBarSpace = useContext(TabBarSpace);
  const [buttonsHeight, setButtonsHeight] = useState(0);
  const titleRef = useTitleFocus();
  const scroller = useKeyboardScroll();

  const mapAbove = Boolean(map) && !wide;
  // Very large text or a phone on its side: let everything scroll instead of pinning parts of the page.
  const cramped = textScale >= 1.5 || height < 560;
  const bottom = inTabs ? 0 : insets.bottom;
  const pinFooter = Boolean(footer) && pinsFooter({ content: buttonsHeight, inset: bottom, window: height, cramped });
  const titleInRow = Boolean(title) && !back && !mapAbove && textScale < 1.3;

  const heading = title ? (
    <Text ref={titleRef} variant={titleInRow && narrow ? 'titleSmall' : 'title'} heading={1} tabIndex={isWeb ? -1 : undefined} style={{ flexShrink: 1 }}>{title}</Text>
  ) : null;
  const intro = (title && !titleInRow) || lead ? (
    <View style={{ gap: space.sm }}>
      {titleInRow ? null : heading}
      {lead ? <Text variant="lead" tone="soft">{lead}</Text> : null}
    </View>
  ) : null;

  const header = back || help !== false || titleInRow ? (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: titleInRow ? 'nowrap' : 'wrap',
        alignItems: 'center',
        gap: space.md,
        paddingHorizontal: space.page,
        paddingTop: short ? space.sm : space.md,
        paddingBottom: space.sm,
      }}
    >
      {titleInRow ? heading : null}
      {back ? <BackButton {...(back === true ? {} : back)} /> : null}
      {help !== false ? <HelpButton to={help === true ? '/help' : help} /> : null}
    </View>
  ) : null;

  const mapHeight = cramped ? 210 : Math.max(180, Math.round(height * MAP_SHARE[mapSize]));
  const mapSlot = mapAbove ? (
    <View style={{ height: mapHeight, marginBottom: -radius.panel }}>
      {map}
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, pointerEvents: 'box-none' }}>{header}</View>
    </View>
  ) : null;

  const actions = footer ? (
    <View
      style={{
        paddingHorizontal: space.page,
        paddingTop: pinFooter ? space.lg : 0,
        paddingBottom: space.lg + (pinFooter ? bottom : 0),
        backgroundColor: c.panel,
        borderTopWidth: pinFooter ? 1 : 0,
        borderTopColor: c.line,
      }}
    >
      {/* Fixed width: a scroll bar beside an unpinned footer must not rewrap the buttons and change their height. */}
      <View onLayout={(e) => setButtonsHeight(e.nativeEvent.layout.height)} style={{ gap: space.md, width: (wide ? size.dock - 1 : width) - space.page * 2 }}>
        {footer}
      </View>
    </View>
  ) : null;

  const page = (
    <>
      {cramped ? null : mapSlot}
      {mapAbove ? null : header}
      <ScrollView ref={scroller.ref} {...scroller.props} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        {cramped ? mapSlot : null}
        {!mapAbove && intro ? <View style={{ paddingHorizontal: space.page, paddingTop: titleInRow ? 0 : space.sm, paddingBottom: space.lg }}>{intro}</View> : null}
        <View
          style={{
            flexGrow: 1,
            backgroundColor: c.panel,
            borderTopLeftRadius: radius.panel,
            borderTopRightRadius: radius.panel,
          }}
        >
          <View style={{ flexGrow: 1, gap: short ? space.lg : space.page, padding: space.page, paddingTop: short ? space.lg : space.xl, paddingBottom: space.xl + (footer ? 0 : bottom) }}>
            {mapAbove ? intro : null}
            {children}
          </View>
          {pinFooter ? null : actions}
        </View>
      </ScrollView>
      {pinFooter ? actions : null}
    </>
  );

  return (
    <View role="main" style={{ flex: 1, backgroundColor: c.ground, paddingTop: topInset }}>
      {wide ? <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: size.dock }}>{map ?? <StreetBackdrop />}</View> : null}
      <KeyboardAvoidingView
        enabled={!isWeb}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[
          { flex: 1, backgroundColor: c.ground },
          wide && { width: size.dock, borderRightWidth: 1, borderRightColor: c.line, paddingBottom: tabBarSpace },
        ]}
      >
        {page}
      </KeyboardAvoidingView>
    </View>
  );
}

/** A page of plain text has nothing to tab to, so the page itself takes focus and the arrow keys scroll it. */
function useKeyboardScroll() {
  const ref = useRef<ScrollViewInstance>(null);
  const [needed, setNeeded] = useState(false);
  useEffect(() => {
    if (!isWeb) return;
    const node = ref.current?.getScrollableNode() as unknown as HTMLElement | undefined;
    if (!node) return;
    const check = () => setNeeded(node.scrollHeight > node.clientHeight + 1 && !node.querySelector('button, input, textarea, a[href], [tabindex="0"]'));
    check();
    const resize = new ResizeObserver(check);
    const change = new MutationObserver(check);
    resize.observe(node);
    change.observe(node, { childList: true, subtree: true });
    return () => { resize.disconnect(); change.disconnect(); };
  }, []);
  return { ref, props: needed ? { tabIndex: 0 as const, dataSet: { focus: 'inside' } } : {} };
}

let firstPageShown = false;

/** After moving to a new page on web, put the reader at its heading. The first page keeps the browser's own start. */
function useTitleFocus() {
  const ref = useRef<HostInstance>(null);
  const focused = useIsFocused();
  useEffect(() => {
    if (!isWeb || !focused) return;
    if (!firstPageShown) { firstPageShown = true; return; }
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement as HTMLElement | null;
      const stillThere = active && active !== document.body && active.offsetParent !== null; // e.g. the tab just pressed
      if (!stillThere) (ref.current as unknown as HTMLElement | null)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [focused]);
  return ref;
}

/** A titled part of a page. */
export function Section({ title, children, gap = space.md }: { title?: string; children: ReactNode; gap?: number }) {
  return (
    <View style={{ gap }}>
      {title ? <Text variant="heading" heading={2}>{title}</Text> : null}
      {children}
    </View>
  );
}
