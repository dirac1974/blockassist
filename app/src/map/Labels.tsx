import type { LngLat } from '@blockassist/core';
import { useEffect, useMemo, useState } from 'react';
import Svg, { G, Text as SvgText } from 'react-native-svg';
import { lengthMeters, positionAtMeters } from '../adapters/geo/geometry';
import { CREDIT_HEIGHT } from './Attribution';
import { middle, toWorld, type Camera, type Frame } from './camera';
import { chooseLabels, LANDMARK_TEXT, ROAD_TEXT, type Blocked } from './chooseLabels';
import type { MapColors } from './palette';
import { DRAWN_ZOOM, toDrawn } from './roads';
import { guessWidth, type MapSign } from './Signs';

// Names are chosen again when the map rests, and on the way only after a real move, so they do not flicker.
const CELL = 160; // px
const REST = 140; // ms

interface Props { camera: Camera; frame: Frame; route: readonly LngLat[]; signs: readonly MapSign[]; colors: MapColors; roadFont: string; placeFont: string }

// Main road names and landmarks, the same over the drawn map and the tiles.
export function Labels({ camera, frame, route, signs, colors, roadFont, placeFont }: Props) {
  const { center, zoom } = camera;
  const { width, height, padding } = frame;
  const scale = 2 ** (zoom - DRAWN_ZOOM);
  const m = middle(frame);
  const c = toDrawn(center);
  const left = m.x - c.x * scale;
  const top = m.y - c.y * scale;

  const [rested, setRested] = useState(camera);
  useEffect(() => {
    const timer = setTimeout(() => setRested(camera), REST);
    return () => clearTimeout(timer);
  }, [camera]);
  const cell = toWorld(center, Math.round(zoom * 2) / 2);
  const signKey = signs.map((s) => `${s.text}${s.at === 'middle' ? '' : s.at.join()}`).join('|');
  const labels = useMemo(() => {
    const blocked: Blocked[] = [];
    for (const s of signs) {
      const foot = s.at === 'middle' ? c : toDrawn(s.at);
      const half = guessWidth(s.text) / 2;
      for (let dx = -half; dx <= half; dx += 20) blocked.push({ x: foot.x * scale + dx, y: foot.y * scale - 42, r: 22 });
      blocked.push({ x: foot.x * scale, y: foot.y * scale, r: 16 });
    }
    const metersPerPixel = (40_075_017 * Math.cos((center[1] * Math.PI) / 180)) / (512 * 2 ** zoom);
    const total = lengthMeters(route);
    for (let at = 0; route.length > 1 && at <= total; at += Math.max(metersPerPixel * 12, total / 400)) {
      const p = toDrawn(positionAtMeters(route, at)!.at);
      blocked.push({ x: p.x * scale, y: p.y * scale, r: 5 });
    }
    return chooseLabels(
      {
        left: (padding.left + 8 - left) / scale, top: (padding.top + 8 - top) / scale,
        right: (width - padding.right - 8 - left) / scale, bottom: (height - padding.bottom - CREDIT_HEIGHT - top) / scale,
      },
      zoom, scale, blocked,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Math.round(cell.x / CELL), Math.round(cell.y / CELL), Math.round(zoom * 2), rested, frame, route, signKey]);

  return (
    <Svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0 }} aria-hidden>
      {labels.map((l) => {
        const road = l.kind === 'road';
        const text = { fontFamily: road ? roadFont : placeFont, fontSize: road ? ROAD_TEXT : LANDMARK_TEXT, textAnchor: 'middle', y: 5 } as const;
        return (
          <G key={l.key} transform={`translate(${l.at.x * scale + left} ${l.at.y * scale + top}) rotate(${(l.angle * 180) / Math.PI})`}>
            <SvgText {...text} fill={colors.halo} stroke={colors.halo} strokeWidth={4} strokeLinejoin="round">{l.text}</SvgText>
            <SvgText {...text} fill={road ? colors.label : colors.landmark}>{l.text}</SvgText>
          </G>
        );
      })}
    </Svg>
  );
}
