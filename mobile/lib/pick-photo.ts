import * as ImagePicker from 'expo-image-picker';
import type { EvidenceFile } from '../services/evidence';
import { base64ToBytes } from './base58';

// One photo from the library (or camera), as bytes for hashing + upload. null when cancelled.
export async function pickEvidencePhoto(source: 'library' | 'camera' = 'library'): Promise<EvidenceFile | null> {
  const perm =
    source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) throw new Error('photo permission denied');
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ImagePicker.MediaTypeOptions.Images, base64: true, quality: 0.7, exif: false };
  const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (res.canceled || !res.assets[0]?.base64) return null;
  const asset = res.assets[0];
  return { bytes: base64ToBytes(asset.base64 ?? ''), mimeType: asset.mimeType ?? 'image/jpeg' };
}
