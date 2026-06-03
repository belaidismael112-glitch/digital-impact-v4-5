const test = require('node:test');
const assert = require('node:assert/strict');
const { haversineMeters, diffSeconds, analyzeTrackPoint, buildRouteSegments } = require('../src/tracking');

const baseTime = '2026-03-22T15:00:00.000Z';
function point(lat, lng, extras = {}) {
  return { lat, lng, capturedAt: extras.capturedAt || baseTime, ...extras };
}

test('haversineMeters returns zero for same point', () => {
  assert.equal(Math.round(haversineMeters(point(36.8, 10.18), point(36.8, 10.18))), 0);
});

test('diffSeconds computes elapsed seconds', () => {
  assert.equal(diffSeconds('2026-03-22T15:00:00.000Z', '2026-03-22T15:00:10.000Z'), 10);
});

test('first point is accepted and starts a segment', () => {
  const result = analyzeTrackPoint(null, point(36.8, 10.18));
  assert.equal(result.accept, true);
  assert.equal(result.startNewSegment, true);
});

test('duplicate point within short window is ignored', () => {
  const prev = point(36.8, 10.18, { capturedAt: '2026-03-22T15:00:00.000Z' });
  const next = point(36.8, 10.18, { capturedAt: '2026-03-22T15:00:01.000Z' });
  const result = analyzeTrackPoint(prev, next);
  assert.equal(result.accept, false);
  assert.equal(result.reason, 'duplicate');
});

test('very small move is ignored', () => {
  const prev = point(36.800000, 10.180000, { capturedAt: '2026-03-22T15:00:00.000Z' });
  const next = point(36.800001, 10.180001, { capturedAt: '2026-03-22T15:00:05.000Z' });
  const result = analyzeTrackPoint(prev, next, { minMoveMeters: 5 });
  assert.equal(result.accept, false);
  assert.equal(result.reason, 'too-close');
});

test('low accuracy point is rejected', () => {
  const result = analyzeTrackPoint(point(36.8, 10.18), point(36.81, 10.19, { accuracy: 500 }));
  assert.equal(result.accept, false);
  assert.equal(result.reason, 'low-accuracy');
});

test('large jump starts a new segment instead of drawing a direct line', () => {
  const prev = point(36.8, 10.18, { capturedAt: '2026-03-22T15:00:00.000Z' });
  const next = point(36.82, 10.25, { capturedAt: '2026-03-22T15:02:00.000Z' });
  const result = analyzeTrackPoint(prev, next, { maxJumpMeters: 300 });
  assert.equal(result.accept, true);
  assert.equal(result.startNewSegment, true);
  assert.equal(result.reason, 'jump-cut');
});

test('implausible speed is rejected', () => {
  const prev = point(36.8, 10.18, { capturedAt: '2026-03-22T15:00:00.000Z' });
  const next = point(36.82, 10.22, { capturedAt: '2026-03-22T15:00:03.000Z' });
  const result = analyzeTrackPoint(prev, next, { maxJumpMeters: 10000, maxSpeedMps: 30 });
  assert.equal(result.accept, false);
  assert.equal(result.reason, 'implausible-speed');
});

test('normal move is accepted in same segment', () => {
  const prev = point(36.8, 10.18, { capturedAt: '2026-03-22T15:00:00.000Z' });
  const next = point(36.8009, 10.1810, { capturedAt: '2026-03-22T15:00:40.000Z' });
  const result = analyzeTrackPoint(prev, next);
  assert.equal(result.accept, true);
  assert.equal(result.startNewSegment, false);
});

test('buildRouteSegments sorts by time and splits on jumps', () => {
  const points = [
    point(36.8018, 10.1819, { capturedAt: '2026-03-22T15:00:20.000Z' }),
    point(36.800, 10.180, { capturedAt: '2026-03-22T15:00:00.000Z' }),
    point(36.801, 10.181, { capturedAt: '2026-03-22T15:00:10.000Z' }),
    point(36.820, 10.240, { capturedAt: '2026-03-22T15:02:00.000Z' })
  ];
  const segments = buildRouteSegments(points, { maxJumpMeters: 400 });
  assert.equal(segments.length, 2);
  assert.equal(segments[0].length, 3);
  assert.equal(segments[1].length, 1);
  assert.equal(segments[0][0].lat, 36.8);
});
