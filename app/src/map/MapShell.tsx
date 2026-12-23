import type { LngLat } from '@blockassist/core';
import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Animated, Pressable, View } from 'react-native';
import { LAS_VEGAS } from '../adapters/geo/area';
import { distanceMeters } from '../adapters/geo/geometry';
import { useT } from '@/i18n';
import { Icon, type IconName } from '../ui/Icon';
import { isWeb, useTheme } from '../ui/theme';
import { radius, size, space } from '../ui/tokens';
import { Attribution, CREDIT_GAP, CREDIT_HEIGHT } from './Attribution';
import { fitTo, toScreen, usable, type Camera, type Frame } from './camera';
import { Car } from './Car';
import { DrawnMap } from './DrawnMap';
import { Labels } from './Labels';
import { MAP_COLORS } from './palette';
import { SIGN_ROOM, Signs, type MapSign } from './Signs';
import type { TileMapProps } from './TileMap.web';
import type { MapWords, Padding, RideMapProps } from './types';
import { useCamera } from './useCamera';
import { useGlide } from './useGlide';
import type { ViewElement } from './useWebInput';

const NO_ROUTE: readonly LngLat[] = [];
const CLOSEST = 15.5;
const PICK_ZOOM = 16.3;
const OVERVIEW: Camera = { center: LAS_VEGAS, zoom: 11.6 };
const FADE = 260;

// Everything the two maps share: the view, input, signs, car, buttons and credits. The drawn map is
// there from the first frame; tiles, when a platform has them and they load, fade in over it.
export function MapShell({ Tiles, ...props }: RideMapProps & { Tiles?: ComponentType<TileMapProps> }) {
  const { pickup, dropoff, car, onPickPoint, onPickMove, interactive = false, accessibilityLabel } = props;
  const route = props.route ?? NO_ROUTE;
  const theme = useTheme();
  const { reducedMotion } = theme;
  const scheme = props.scheme ?? (theme.dark ? 'dark' : 'light');
  const colors = MAP_COLORS[scheme];
  const t = useT('common');
  const words: MapWords = { you: t('map.you'), pickHere: t('map.pickHere'), wholeRide: t('map.wholeRide'), ...props.words };
  const picking = Boolean(onPickPoint);
  const movable = interactive || picking;

  const box = useRef<ViewElement>(null);
  const [measured, setMeasured] = useState({ width: 0, height: 0 });
  const { width, height } = measured;
  const { top = 0, right = 0, bottom = 0, left = 0 } = props.padding ?? {};
  const frame = useMemo<Frame>(() => ({ width, height, padding: usable(width, height, { top, right, bottom, left }) }), [width, height, top, right, bottom, left]);

  // From the page's own number: `usable` shrinks it on a low map, and the credit would slip under the panel. Nothing covers a wide map.
  const creditBottom = (theme.wide ? 0 : bottom) + CREDIT_GAP;

  const [moved, setMoved] = useState(false);
  const { camera, control, handlers } = useCamera(pickup && picking ? { center: pickup.at, zoom: PICK_ZOOM } : OVERVIEW, {
    box, frame, enabled: movable, pinned: picking, reducedMotion,
    onUserMove: () => { setMoved(true); onPickMove?.(); },
    onRest: ({ center }) => onPickPoint?.(center),
  });

  const pose = useGlide(car ?? null, route, reducedMotion);

  // What the view is about. Anything new here brings the view back to it.
  const key = (at?: LngLat | null) => (at ? `${at[0].toFixed(5)},${at[1].toFixed(5)}` : '-');
  const subject = [picking, key(pickup?.at), key(dropoff?.at), route.length, key(route[0]), key(route[route.length - 1]), Boolean(car)].join('|');
  const fitted = useRef<{ subject: string; frame: Frame } | null>(null);

  const wholeRide = (): Camera | null => {
    const points = [...route, ...[pickup?.at, dropoff?.at, car?.at].filter((p): p is LngLat => Boolean(p))];
    const room: Padding = points.length > 1 || pickup || dropoff ? SIGN_ROOM : { top: 0, right: 0, bottom: 0, left: 0 };
    return fitTo(points, frame, room, CLOSEST);
  };

  useEffect(() => {
    if (!width || !height) return;
    const before = fitted.current;
    const changed = before?.subject !== subject;
    fitted.current = { subject, frame };
    if (picking) {
      // The person's own choice comes back as the pickup: the view is already there. If they moved on
      // since, the view stays with their hand.
      if (changed && !control.busy() && pickup && distanceMeters(pickup.at, control.camera().center) > 2) control.goTo({ center: pickup.at, zoom: Math.max(PICK_ZOOM, control.camera().zoom) }, Boolean(before));
      return;
    }
    if (!changed && moved) return;
    setMoved(false);
    control.goTo(wholeRide() ?? OVERVIEW, Boolean(before));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject, frame]);

  // Follow the car only when it would leave the open part of the map.
  const carAt = car ? key(car.at) : null;
  useEffect(() => {
    if (!car || moved || picking || !width) return;
    const p = toScreen(control.camera(), frame, car.at);
    const { padding } = frame;
    const seen = p.x > padding.left + 24 && p.x < width - padding.right - 24 && p.y > padding.top + 24 && p.y < height - padding.bottom - 24;
    const all = seen ? null : wholeRide();
    if (all) control.goTo(all, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carAt]);

  const [live, setLive] = useState(false); // tiles are complete
  const [drawn, setDrawn] = useState(true); // the drawn map is still needed underneath
  const fade = useRef(new Animated.Value(0)).current;
  const onReady = (ready: boolean) => {
    setLive(ready);
    if (!ready) setDrawn(true);
    Animated.timing(fade, { toValue: ready ? 1 : 0, duration: reducedMotion ? 0 : FADE, useNativeDriver: false }).start(({ finished }) => {
      if (finished && ready) setDrawn(false);
    });
  };

  const signs: MapSign[] = [];
  if (dropoff) signs.push({ key: 'dropoff', text: dropoff.name, tone: 'place', at: dropoff.at });
  if (picking) signs.push({ key: 'pick', text: words.pickHere, tone: 'you', at: 'middle' });
  else if (pickup) signs.push({ key: 'pickup', text: words.you, tone: 'you', at: pickup.at });

  const roadFont = theme.fontsLoaded ? 'Overpass_700Bold' : 'sans-serif';
  const layer = { camera, frame, route, colors };
  const fill = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } as const;
  return (
    <View testID="ride-map" {...(isWeb ? { dataSet: { map: live ? 'live' : 'drawn' } } : null)} style={{ flex: 1, overflow: 'hidden', backgroundColor: colors.land }} onLayout={(e) => setMeasured({ width: Math.round(e.nativeEvent.layout.width), height: Math.round(e.nativeEvent.layout.height) })}>
      <View
        ref={box}
        role={movable ? 'group' : 'img'}
        aria-label={movable && isWeb ? `${accessibilityLabel} ${t('map.moveHint')}` : accessibilityLabel}
        accessible
        {...(isWeb ? { tabIndex: movable ? 0 : -1, dataSet: { focus: 'map' } } : null)}
        {...(movable ? handlers : null)}
        style={[fill, isWeb && movable ? ({ touchAction: 'none', cursor: 'grab', userSelect: 'none' } as object) : null]}
      >
        {width > 0 && height > 0 && (
          <View aria-hidden style={fill}>
            {drawn && <View style={fill}><DrawnMap {...layer} /></View>}
            {Tiles && <Animated.View style={[fill, { opacity: fade }]}><Tiles {...layer} roadFont={roadFont} onReady={onReady} /></Animated.View>}
            <Labels {...layer} floor={creditBottom + CREDIT_HEIGHT} signs={signs} roadFont={roadFont} placeFont={theme.fontsLoaded ? 'AtkinsonPlainZero_700Bold' : 'sans-serif'} />
            {pose && <Car at={toScreen(camera, frame, pose.at)} bearing={pose.bearing} color={car?.color ?? '#FFFFFF'} edge={colors.carEdge} ring={colors.routeEdge} />}
            <Signs signs={signs} camera={camera} frame={frame} pole={colors.pole} ring={colors.halo} />
          </View>
        )}
      </View>
      {width > 0 && <Attribution live={live} bottom={creditBottom} width={width} dark={scheme === 'dark'} />}
      {movable && width > 0 && (
        <View style={{ position: 'absolute', right: frame.padding.right + space.md, top: frame.padding.top + space.md, gap: space.md }}>
          <MapButton label={t('map.zoomIn')} icon="plus" onPress={() => control.zoom(1)} />
          <MapButton label={t('map.zoomOut')} icon="minus" onPress={() => control.zoom(-1)} />
          {moved && !picking && <MapButton label={words.wholeRide} icon="locate" onPress={() => { setMoved(false); control.goTo(wholeRide() ?? OVERVIEW, true); }} />}
        </View>
      )}
      {isWeb && movable ? <FocusRing bottom={Math.max(0, frame.padding.bottom)} /> : null}
    </View>
  );
}

/** The map's layers would cover an outline on the map itself, so its ring lies on top of them. webStyles.ts shows it. */
function FocusRing({ bottom }: { bottom: number }) {
  const { c } = useTheme();
  return (
    <View aria-hidden {...{ dataSet: { ring: '' } }} style={{ position: 'absolute', top: 0, right: 0, bottom, left: 0, pointerEvents: 'none', borderWidth: 4, borderColor: c.focus }}>
      <View style={{ flex: 1, borderWidth: 3, borderColor: c.focusGap }} />
    </View>
  );
}

function MapButton({ label, icon, onPress }: { label: string; icon: IconName; onPress: () => void }): ReactNode {
  const { c } = useTheme();
  return (
    <Pressable
      role="button" aria-label={label} onPress={onPress}
      style={({ pressed }) => ({ width: size.target, height: size.target, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control, borderWidth: 2, borderColor: c.line, backgroundColor: pressed ? c.tint : c.panel })}
    >
      <Icon name={icon} size={28} />
    </Pressable>
  );
}

