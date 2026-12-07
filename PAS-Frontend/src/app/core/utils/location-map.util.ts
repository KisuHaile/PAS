import { MapPickedLocation } from '../../shared/components/location-map-picker/location-map-picker.component';

export interface GeoLocationCandidate {
  id: string;
  name: string;
  latitude?: string;
  longitude?: string;
  city?: string;
}

export function findBestMatchingLocationId(
  picked: MapPickedLocation,
  candidates: GeoLocationCandidate[],
): string | null {
  const pickedLat = Number.parseFloat(picked.latitude);
  const pickedLng = Number.parseFloat(picked.longitude);
  let bestId: string | null = null;
  let bestDist = 0.05; // ~5 km threshold

  if (Number.isFinite(pickedLat) && Number.isFinite(pickedLng)) {
    for (const loc of candidates) {
      const lat = Number.parseFloat(String(loc.latitude ?? ''));
      const lng = Number.parseFloat(String(loc.longitude ?? ''));
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const dist = Math.hypot(lat - pickedLat, lng - pickedLng);
      if (dist <= bestDist) {
        bestDist = dist;
        bestId = loc.id;
      }
    }
  }
  if (bestId) return bestId;

  const keywords = [picked.city, picked.addressLine1, picked.displayName]
    .map((s) => String(s ?? '').trim().toLowerCase())
    .filter((s) => s.length >= 3);

  for (const kw of keywords) {
    const firstToken = kw.split(',')[0].trim();
    const match = candidates.find(
      (c) =>
        c.name.toLowerCase().includes(firstToken) ||
        firstToken.includes(c.name.toLowerCase()),
    );
    if (match) return match.id;
  }

  return null;
}

export function formatPinnedLocationLabel(picked: MapPickedLocation): string {
  const shortPlace =
    picked.addressLine1?.trim() ||
    picked.city?.trim() ||
    picked.displayName?.split(',')[0]?.trim();
  return shortPlace || `Map Pin (${picked.latitude}, ${picked.longitude})`;
}
