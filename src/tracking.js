function toRadians(value) {
  return (value * Math.PI) / 180;
}

function haversineMeters(a, b) {
  if (!a || !b) return 0;
  const lat1 = Number(a.lat);
  const lng1 = Number(a.lng);
  const lat2 = Number(b.lat);
  const lng2 = Number(b.lng);
  if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return 0;
  const earthRadius = 6371000;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const aa = s1 * s1 + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * s2 * s2;
  const c = 2 * Math.atan2(Math.sqrt(aa), Math.sqrt(1 - aa));
  return earthRadius * c;
}

function diffSeconds(previousAt, nextAt) {
  const prev = previousAt ? new Date(previousAt).getTime() : null;
  const next = nextAt ? new Date(nextAt).getTime() : null;
  if (!Number.isFinite(prev) || !Number.isFinite(next)) return null;
  return Math.max(0, (next - prev) / 1000);
}

function analyzeTrackPoint(previousPoint, nextPoint, options = {}) {
  const {
    minMoveMeters = 1,
    maxAccuracyMeters = 250,
    maxJumpMeters = 350,
    maxSpeedMps = 75,
    duplicateWindowSeconds = 2
  } = options;

  if (!nextPoint || !Number.isFinite(nextPoint.lat) || !Number.isFinite(nextPoint.lng)) {
    return { accept: false, reason: 'invalid-point', startNewSegment: false, distanceMeters: 0, elapsedSeconds: null, speedMps: 0 };
  }

  const accuracy = Number(nextPoint.accuracy);
  if (Number.isFinite(accuracy) && accuracy > maxAccuracyMeters) {
    return { accept: false, reason: 'low-accuracy', startNewSegment: false, distanceMeters: 0, elapsedSeconds: null, speedMps: 0 };
  }

  if (!previousPoint) {
    return { accept: true, reason: 'first-point', startNewSegment: true, distanceMeters: 0, elapsedSeconds: null, speedMps: 0 };
  }

  const distanceMeters = haversineMeters(previousPoint, nextPoint);
  const elapsedSeconds = diffSeconds(previousPoint.capturedAt || previousPoint.updatedAt, nextPoint.capturedAt || nextPoint.updatedAt);
  const speedMps = elapsedSeconds && elapsedSeconds > 0 ? distanceMeters / elapsedSeconds : 0;

  const sameCoords = Math.abs(previousPoint.lat - nextPoint.lat) < 1e-7 && Math.abs(previousPoint.lng - nextPoint.lng) < 1e-7;
  if (sameCoords && (elapsedSeconds === null || elapsedSeconds <= duplicateWindowSeconds)) {
    return { accept: false, reason: 'duplicate', startNewSegment: false, distanceMeters, elapsedSeconds, speedMps };
  }

  if (distanceMeters < minMoveMeters) {
    return { accept: false, reason: 'too-close', startNewSegment: false, distanceMeters, elapsedSeconds, speedMps };
  }

  if (distanceMeters > maxJumpMeters) {
    return { accept: true, reason: 'jump-cut', startNewSegment: true, distanceMeters, elapsedSeconds, speedMps };
  }

  if (elapsedSeconds !== null && elapsedSeconds > 0 && speedMps > maxSpeedMps) {
    return { accept: false, reason: 'implausible-speed', startNewSegment: false, distanceMeters, elapsedSeconds, speedMps };
  }

  return { accept: true, reason: 'ok', startNewSegment: false, distanceMeters, elapsedSeconds, speedMps };
}

function buildRouteSegments(points, options = {}) {
  const ordered = [...(Array.isArray(points) ? points : [])].sort((a, b) => {
    const at = new Date(a?.capturedAt || a?.updatedAt || 0).getTime();
    const bt = new Date(b?.capturedAt || b?.updatedAt || 0).getTime();
    return at - bt;
  });

  const segments = [];
  let previous = null;
  let currentSegment = null;

  for (const point of ordered) {
    const decision = analyzeTrackPoint(previous, point, options);
    if (!decision.accept) continue;
    if (!currentSegment || decision.startNewSegment) {
      currentSegment = [];
      segments.push(currentSegment);
    }
    currentSegment.push({ lat: point.lat, lng: point.lng, capturedAt: point.capturedAt || point.updatedAt || null });
    previous = point;
  }

  return segments.filter((segment) => segment.length > 0);
}

module.exports = {
  haversineMeters,
  diffSeconds,
  analyzeTrackPoint,
  buildRouteSegments
};
