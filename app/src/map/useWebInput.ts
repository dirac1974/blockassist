import type { ComponentRef, RefObject } from 'react';
import type { View } from 'react-native';
import type { XY } from './camera';

export type ViewElement = ComponentRef<typeof View>;
export interface WebInput { enabled: boolean; onPan: (dx: number, dy: number) => void; onZoom: (by: number, at?: XY) => void }

// Phones have no mouse wheel; see useWebInput.web.ts.
export function useWebInput(_box: RefObject<ViewElement | null>, _input: WebInput) {}
