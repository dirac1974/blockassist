import React, { useState } from 'react';
import { View, Text, StyleSheet, Platform, ScrollView } from 'react-native';
import Constants from 'expo-constants';
import MapView, { Polygon } from 'react-native-maps';
import { HotZoneShape, canRenderMap, toMapShapes } from './hot-zone-shapes';

interface HotZoneMapProps {
  /** Where to center the map; defaults to the Strip. */
  userLocation?: { lat: number; lng: number };
}

const SHAPES = toMapShapes();

export default function HotZoneMap({ userLocation }: HotZoneMapProps = {}): JSX.Element {
  const [selectedZone, setSelectedZone] = useState<HotZoneShape | null>(null);
  const androidKey = Constants.expoConfig?.android?.config?.googleMaps?.apiKey;

  if (!canRenderMap(Platform.OS, androidKey)) {
    return (
      <ScrollView contentContainerStyle={styles.fallback}>
        <Text style={styles.title}>Las Vegas Hot Zones</Text>
        <Text style={styles.muted}>Map unavailable in this build (no Google Maps key). Zones:</Text>
        {SHAPES.map((zone) => (
          <Text key={zone.id} style={styles.listRow}>
            {zone.name} · {zone.demandMultiplier.toFixed(2)}×
          </Text>
        ))}
      </ScrollView>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Las Vegas Hot Zones</Text>
      <MapView
        style={styles.map}
        initialRegion={{
          latitude: userLocation?.lat ?? 36.1147,
          longitude: userLocation?.lng ?? -115.1728,
          latitudeDelta: 0.15,
          longitudeDelta: 0.15,
        }}
      >
        {SHAPES.map((zone) => (
          <Polygon
            key={zone.id}
            coordinates={zone.coordinates}
            fillColor={zone.color + '40'} // 25% opacity
            strokeColor={zone.color}
            strokeWidth={2}
            tappable
            onPress={() => setSelectedZone(zone)}
          />
        ))}
      </MapView>

      {selectedZone && (
        <View style={styles.infoBox}>
          <Text style={styles.zoneName}>{selectedZone.name}</Text>
          <Text>Demand {selectedZone.demandMultiplier.toFixed(2)}× (display only)</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  fallback: { padding: 16, gap: 6 },
  title: { fontSize: 20, fontWeight: 'bold', padding: 16 },
  muted: { color: '#666', paddingHorizontal: 16 },
  listRow: { fontSize: 15, paddingHorizontal: 16, paddingVertical: 4 },
  map: { flex: 1 },
  infoBox: {
    position: 'absolute',
    bottom: 20,
    left: 20,
    right: 20,
    backgroundColor: 'white',
    padding: 16,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
  },
  zoneName: { fontSize: 18, fontWeight: 'bold', marginBottom: 8 },
});
