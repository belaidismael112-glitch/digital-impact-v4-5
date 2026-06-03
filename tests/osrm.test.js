const test = require('node:test');
const assert = require('node:assert/strict');
const { matchSegmentsWithOsrm, chunkPoints } = require('../src/osrm');

test('OSRM disabled falls back to raw segments', async () => {
  const points = [
    { lat: 36.8, lng: 10.18, capturedAt: '2026-03-22T15:00:00.000Z' },
    { lat: 36.801, lng: 10.181, capturedAt: '2026-03-22T15:00:10.000Z' }
  ];
  const result = await matchSegmentsWithOsrm(points, { routingEnabled: false, osrmEnabled: false });
  assert.equal(result.source, 'raw');
  assert.equal(result.segments.length, 1);
});

test('OSRM response is converted to segments', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    async json() {
      return {
        code: 'Ok',
        matchings: [{ geometry: { coordinates: [[10.18, 36.8], [10.181, 36.801]] } }],
        tracepoints: [{ location: [10.18, 36.8], name: 'A' }, { location: [10.181, 36.801], name: 'B' }]
      };
    }
  });
  try {
    const points = [
      { lat: 36.8, lng: 10.18, capturedAt: '2026-03-22T15:00:00.000Z' },
      { lat: 36.801, lng: 10.181, capturedAt: '2026-03-22T15:00:10.000Z' }
    ];
    const result = await matchSegmentsWithOsrm(points, {
      routingEnabled: true,
      routingProvider: 'osrm',
      osrmEnabled: true,
      osrmUrl: 'http://osrm:5000',
      osrmProfile: 'driving',
      osrmOverview: 'full'
    });
    assert.equal(result.source, 'osrm');
    assert.equal(result.segments[0][0].lat, 36.8);
    assert.equal(result.waypoints.length, 2);
  } finally {
    global.fetch = originalFetch;
  }
});

test('ORS routes pairs instead of forcing all points as waypoints', async () => {
  const originalFetch = global.fetch;
  const seenBodies = [];
  global.fetch = async (url, options) => {
    assert.match(String(url), /openrouteservice/);
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'demo-key');
    const body = JSON.parse(options.body);
    seenBodies.push(body.coordinates);
    const [start, end] = body.coordinates;
    return {
      ok: true,
      async json() {
        return {
          type: 'FeatureCollection',
          features: [{ geometry: { type: 'LineString', coordinates: [start, end] } }]
        };
      }
    };
  };
  try {
    const points = [
      { lat: 36.8, lng: 10.18, capturedAt: '2026-03-22T15:00:00.000Z' },
      { lat: 36.8012, lng: 10.1815, capturedAt: '2026-03-22T15:00:10.000Z' },
      { lat: 36.8026, lng: 10.183, capturedAt: '2026-03-22T15:00:20.000Z' }
    ];
    const result = await matchSegmentsWithOsrm(points, {
      routingEnabled: true,
      routingProvider: 'ors',
      routingBaseUrl: 'https://api.openrouteservice.org',
      orsApiKey: 'demo-key',
      orsProfile: 'driving-car'
    });
    assert.equal(result.source, 'ors');
    assert.equal(seenBodies.length, 2);
    assert.equal(seenBodies.every((coords) => coords.length === 2), true);
    assert.equal(result.segments[0].length >= 3, true);
  } finally {
    global.fetch = originalFetch;
  }
});

test('chunkPoints overlaps chunk boundaries', () => {
  const points = Array.from({ length: 60 }, (_, index) => ({ lat: 36.8 + index / 1000, lng: 10.18 + index / 1000 }));
  const chunks = chunkPoints(points, 10);
  assert.equal(chunks.length > 1, true);
  assert.deepEqual(chunks[0][chunks[0].length - 1], chunks[1][0]);
});
