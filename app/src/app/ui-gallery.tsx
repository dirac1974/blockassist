import { Redirect } from 'expo-router';
import type { ComponentType } from 'react';

// Development only. Builds leave the gallery out unless asked: EXPO_PUBLIC_UI_GALLERY=1 (scripts/gallery-shots.mjs).
const Gallery: ComponentType | null = __DEV__ || process.env.EXPO_PUBLIC_UI_GALLERY === '1'
  ? (require('@/ui/gallery/Gallery') as { default: ComponentType }).default
  : null;

export default function UiGallery() {
  return Gallery ? <Gallery /> : <Redirect href="/" />;
}
