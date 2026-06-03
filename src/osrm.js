const { buildRouteSegments, haversineMeters } = require('./tracking');

function trimSlash(value) {
  return String(value || '').replace(/\/$/, '');
}

function encodeCoords(points = []) {
  return points.map((p) => `${Number(p.lng).toFixed(6)},${Number(p.lat).toFixed(6)}`).join(';');
}

function buildRepeatedParam(value, count) {
  const items = String(value || '').split(';').filter(Boolean);
  if (!items.length) return '';
  if (items.length >= count) return items.slice(0, count).join(';');
  return Array.from({ length: count }, (_, i) => items[Math.min(i, items.length - 1)]).join(';');
}

function chunkPoints(points, maxChunkSize = 50) {
  if (!Array.isArray(points) || points.length <= maxChunkSize) return [points || []];
  const chunks = [];
  let index = 0;
  while (index < points.length) {
    const slice = points.slice(index, index + maxChunkSize);
    if (chunks.length && slice.length) {
      const previousLast = chunks[chunks.length - 1][chunks[chunks.length - 1].length - 1];
      if (previousLast && slice[0] && (previousLast.lat !== slice[0].lat || previousLast.lng !== slice[0].lng)) {
        slice.unshift(previousLast);
      }
    }
    chunks.push(slice);
    index += maxChunkSize - 1;
  }
  return chunks;
}

function simplifySegmentForRouting(segment, options = {}) {
  const minAnchorDistance = Number(options.minAnchorDistanceMeters || 65);
  const maxAnchors = Number(options.maxAnchorsPerSegment || 10);
  if (!Array.isArray(segment) || segment.length <= 2) return segment || [];

  const simplified = [segment[0]];
  let lastKept = segment[0];
  for (let index = 1; index < segment.length - 1; index += 1) {
    const point = segment[index];
    if (haversineMeters(lastKept, point) >= minAnchorDistance) {
      simplified.push(point);
      lastKept = point;
    }
  }
  const lastPoint = segment[segment.length - 1];
  if (simplified[simplified.length - 1] !== lastPoint) simplified.push(lastPoint);

  if (simplified.length <= maxAnchors) return simplified;
  const sampled = [simplified[0]];
  const step = (simplified.length - 1) / (maxAnchors - 1);
  for (let i = 1; i < maxAnchors - 1; i += 1) {
    sampled.push(simplified[Math.round(i * step)]);
  }
  sampled.push(simplified[simplified.length - 1]);
  return sampled;
}

function dedupeSegment(segment = []) {
  const out = [];
  for (const point of segment) {
    const prev = out[out.length - 1];
    if (!prev || Math.abs(prev.lat - point.lat) > 1e-7 || Math.abs(prev.lng - point.lng) > 1e-7) out.push(point);
  }
  return out;
}

function dedupeJoinedSegments(segments) {
  return segments.map((segment) => dedupeSegment(segment)).filter((segment) => segment.length);
}

const routeCache = new Map();
const ROUTE_CACHE_TTL_MS = 10 * 60 * 1000;

function routeCacheKey(provider, profile, points = []) {
  return [provider, profile || '', points.map((p) => `${Number(p.lat).toFixed(5)},${Number(p.lng).toFixed(5)}`).join('|')].join('::');
}

function getCachedRoute(key) {
  const hit = routeCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.createdAt > ROUTE_CACHE_TTL_MS) {
    routeCache.delete(key);
    return null;
  }
  return hit.segments;
}

function setCachedRoute(key, segments) {
  routeCache.set(key, { createdAt: Date.now(), segments });
  if (routeCache.size > 300) {
    const first = routeCache.keys().next().value;
    if (first) routeCache.delete(first);
  }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function matchSegmentsWithOsrm(points, config) {
  const list = Array.isArray(points) ? points : [];
  const isDemoHistory = list.length > 0 && list.every((point) => point && point.source === 'demo');
  const rawSegments = buildRouteSegments(list, isDemoHistory
    ? { minMoveMeters: 0.05, maxJumpMeters: 10000, maxSpeedMps: 250, maxAccuracyMeters: 50 }
    : {});
  const fallback = {
    ok: false,
    source: 'raw',
    provider: 'raw',
    segments: rawSegments,
    waypoints: [],
    message: config.routingEnabled ? 'Service de routage indisponible.' : 'Routage désactivé.'
  };

  if (!config.routingEnabled) return fallback;
  if (!rawSegments.length) return { ok: true, source: 'raw', provider: 'raw', segments: [], waypoints: [] };

  if (config.routingProvider === 'ors') {
    return matchSegmentsWithOrs(rawSegments, config, fallback);
  }
  return matchSegmentsWithOsrmProvider(rawSegments, config, fallback);
}

async function matchSegmentsWithOsrmProvider(segments, config, fallback) {
  const matchedSegments = [];
  const waypoints = [];

  for (const rawSegment of segments) {
    const segment = simplifySegmentForRouting(rawSegment, config);
    if (segment.length < 2) {
      matchedSegments.push(segment.map((p) => ({ lat: p.lat, lng: p.lng, capturedAt: p.capturedAt || null })));
      continue;
    }
    const params = new URLSearchParams({
      overview: config.osrmOverview || 'full',
      geometries: 'geojson',
      gaps: 'split',
      tidy: 'true',
      annotations: 'false'
    });
    if (config.osrmRadiuses) params.set('radiuses', buildRepeatedParam(config.osrmRadiuses, segment.length));
    if (config.osrmApproaches) params.set('approaches', buildRepeatedParam(config.osrmApproaches, segment.length));
    const url = `${trimSlash(config.osrmUrl)}/match/v1/${config.osrmProfile || 'driving'}/${encodeCoords(segment)}?${params.toString()}`;
    try {
      const response = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = await response.json();
      if (body.code !== 'Ok' || !Array.isArray(body.matchings) || !body.matchings.length) throw new Error(body.code || 'NoMatch');
      for (const matching of body.matchings) {
        const coords = matching?.geometry?.coordinates || [];
        if (coords.length) matchedSegments.push(coords.map(([lng, lat]) => ({ lat, lng })));
      }
      for (const waypoint of body.tracepoints || []) {
        if (Array.isArray(waypoint?.location)) waypoints.push({ lng: waypoint.location[0], lat: waypoint.location[1], name: waypoint.name || '' });
      }
    } catch (error) {
      return { ...fallback, segments, provider: 'osrm', message: error.message || String(error) };
    }
  }

  return { ok: true, source: 'osrm', provider: 'osrm', segments: dedupeJoinedSegments(matchedSegments), waypoints };
}

async function requestOrsRoute(points, config) {
  const profile = config.orsProfile || 'driving-car';
  const key = routeCacheKey('ors', profile, points);
  const cached = getCachedRoute(key);
  if (cached) return cached.map((p) => ({ ...p }));

  const url = `${trimSlash(config.routingBaseUrl || 'https://api.openrouteservice.org')}/v2/directions/${profile}/geojson`;
  const response = await fetchWithTimeout(url, {
    method: 'POST',
    headers: {
      Accept: 'application/json, application/geo+json, application/geojson',
      Authorization: String(config.orsApiKey || '').trim(),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      coordinates: points.map((point) => [Number(point.lng), Number(point.lat)]),
      preference: 'recommended',
      instructions: false,
      elevation: false,
      geometry_simplify: false,
      continue_straight: false
    })
  }, Number(config.routingTimeoutMs || 12000));
  if (!response.ok) {
    const code = response.status;
    const msg = code === 429 ? 'ORS quota/rate limit atteint' : `ORS HTTP ${code}`;
    throw new Error(msg);
  }
  const body = await response.json();
  const feature = Array.isArray(body?.features) ? body.features[0] : null;
  const coords = feature?.geometry?.coordinates || [];
  if (!coords.length) throw new Error('ORS route vide');
  const route = coords.map(([lng, lat]) => ({ lat, lng }));
  setCachedRoute(key, route);
  return route.map((p) => ({ ...p }));
}


function ensureRouteTerminals(route, start, end) {
  const out = dedupeSegment(Array.isArray(route) ? route.map((p) => ({ lat: Number(p.lat), lng: Number(p.lng) })) : []);
  if (!out.length) return [];
  const first = out[0];
  const last = out[out.length - 1];
  if (start && haversineMeters(first, start) > 3) out.unshift({ lat: Number(start.lat), lng: Number(start.lng), capturedAt: start.capturedAt || null });
  if (end && haversineMeters(last, end) > 3) out.push({ lat: Number(end.lat), lng: Number(end.lng), capturedAt: end.capturedAt || null });
  return dedupeSegment(out);
}

async function routePairwiseWithOrs(segment, config) {
  const minPairDistance = Number(config.minPairDistanceMeters || 12);
  const matched = [];
  for (let index = 0; index < segment.length - 1; index += 1) {
    const start = segment[index];
    const end = segment[index + 1];
    if (haversineMeters(start, end) < minPairDistance) continue;
    const coords = await requestOrsRoute([start, end], config);
    if (!coords.length) continue;
    if (matched.length) {
      const first = coords[0];
      const last = matched[matched.length - 1];
      if (last && Math.abs(last.lat - first.lat) < 1e-7 && Math.abs(last.lng - first.lng) < 1e-7) {
        matched.push(...coords.slice(1));
      } else {
        matched.push(...coords);
      }
    } else {
      matched.push(...coords);
    }
  }
  return dedupeSegment(matched);
}

async function matchSegmentsWithOrs(segments, config, fallback) {
  const apiKey = String(config.orsApiKey || '').trim();
  if (!apiKey) return { ...fallback, provider: 'ors', message: 'ORS_API_KEY manquante.' };

  const matchedSegments = [];
  for (const rawSegment of segments) {
    const segment = simplifySegmentForRouting(rawSegment, config);
    if (segment.length < 2) {
      matchedSegments.push(segment.map((p) => ({ lat: p.lat, lng: p.lng, capturedAt: p.capturedAt || null })));
      continue;
    }

    try {
      const coords = await routePairwiseWithOrs(segment, config);
      if (coords.length >= 2) {
        const fixed = ensureRouteTerminals(coords, segment[0], segment[segment.length - 1]);
        matchedSegments.push(fixed);
      }
      else matchedSegments.push(segment.map((p) => ({ lat: p.lat, lng: p.lng, capturedAt: p.capturedAt || null })));
    } catch (error) {
      return { ...fallback, segments, provider: 'ors', message: error.message || String(error) };
    }
  }

  return { ok: true, source: 'ors', provider: 'ors', segments: dedupeJoinedSegments(matchedSegments), waypoints: [] };
}

async function requestOsrmRoute(points, config = {}) {
  const profile = config.osrmProfile || 'driving';
  const key = routeCacheKey('osrm-route', profile, points);
  const cached = getCachedRoute(key);
  if (cached) return cached.map((p) => ({ ...p }));

  const url = `${trimSlash(config.osrmUrl)}/route/v1/${profile}/${encodeCoords(points)}?overview=${encodeURIComponent(config.osrmOverview || 'full')}&geometries=geojson&steps=false&annotations=false&continue_straight=false`;
  const response = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, Number(config.routingTimeoutMs || 12000));
  if (!response.ok) throw new Error(`OSRM HTTP ${response.status}`);
  const body = await response.json();
  if (body?.code && body.code !== 'Ok') throw new Error(`OSRM ${body.code}`);
  const coords = body?.routes?.[0]?.geometry?.coordinates || [];
  if (!coords.length) throw new Error('OSRM geometry vide');
  const route = coords.map(([lng, lat]) => ({ lat, lng }));
  setCachedRoute(key, route);
  return route.map((p) => ({ ...p }));
}


function densifySegment(anchors, metersStep = 18) {
  const points = [];
  for (let i = 0; i < anchors.length - 1; i += 1) {
    const a = anchors[i];
    const b = anchors[i + 1];
    const distance = Math.max(1, haversineMeters(a, b));
    const steps = Math.max(2, Math.ceil(distance / metersStep));
    for (let j = 0; j <= steps; j += 1) {
      if (i > 0 && j === 0) continue;
      const t = j / steps;
      points.push({
        lat: a.lat + (b.lat - a.lat) * t,
        lng: a.lng + (b.lng - a.lng) * t
      });
    }
  }
  return dedupeSegment(points);
}

function buildLocalDemoRoute(anchors) {
  return [densifySegment(anchors, 0.8)];
}

function routeLengthMeters(segment = []) {
  let total = 0;
  for (let i = 1; i < segment.length; i += 1) total += haversineMeters(segment[i - 1], segment[i]);
  return total;
}

function routeBoundsSpanMeters(segment = []) {
  if (!segment.length) return 0;
  const lats = segment.map((p) => Number(p.lat));
  const lngs = segment.map((p) => Number(p.lng));
  const sw = { lat: Math.min(...lats), lng: Math.min(...lngs) };
  const ne = { lat: Math.max(...lats), lng: Math.max(...lngs) };
  return haversineMeters(sw, ne);
}

function validateDemoRoute(route, anchors) {
  if (!Array.isArray(route) || route.length < 2) return false;
  const rawLength = routeLengthMeters(anchors);
  const routeLength = routeLengthMeters(route);
  if (!Number.isFinite(routeLength) || routeLength < 50) return false;
  if (rawLength > 0 && routeLength > rawLength * 3.8) return false;
  if (routeBoundsSpanMeters(route) > 4500) return false;
  if (haversineMeters(route[0], anchors[0]) > 60) return false;
  if (haversineMeters(route[route.length - 1], anchors[anchors.length - 1]) > 60) return false;
  return true;
}

const DEMO_ROUTE_WAYPOINTS = Object.freeze([
  // Demo terminals and vias are intentionally only approximate. The backend
  // must send them to a real OSRM/ORS road graph, then display the returned
  // snapped geometry. A vehicle demo must never be a hand-drawn polyline across
  // buildings. If the router is unavailable, the demo fails instead of lying.
  { lat: 36.805168312, lng: 10.181597397 }, // near Rue de Marseille / Rue du Luxembourg
  { lat: 36.805849106, lng: 10.181493402 }, // Rue de Marseille -> Rue El Fath junction
  { lat: 36.805996039, lng: 10.183321194 }  // Rue El Fath arrival area
]);

// Manual anchors are kept only for offline unit tests/fallback. Production demo
// uses DEMO_ROUTE_WAYPOINTS with a real router, not this manual polyline.
const DEMO_ROUTE_ANCHORS = Object.freeze([
  { lat: 36.805168312, lng: 10.181597397 },
  { lat: 36.805334838, lng: 10.181572187 },
  { lat: 36.805542994, lng: 10.181540673 },
  { lat: 36.805763395, lng: 10.181509159 },
  { lat: 36.805849106, lng: 10.181493402 },
  { lat: 36.805885839, lng: 10.181934593 },
  { lat: 36.805922572, lng: 10.182375784 },
  { lat: 36.805959305, lng: 10.182848489 },
  { lat: 36.805996039, lng: 10.183321194 }
]);

async function buildDemoMatchedRoute(config = {}) {
  const requireRealRouter = config.demoRequireRealRouter !== false && config.routingEnabled !== false;
  const demoOsrmUrl = config.demoOsrmUrl || config.osrmUrl || 'https://router.project-osrm.org';
  const demoOsrmProfile = config.demoOsrmProfile || config.osrmProfile || 'driving';
  const demoTimeoutMs = Number(config.demoRoutingTimeoutMs || config.routingTimeoutMs || 12000);

  try {
    const route = await requestOsrmRoute(DEMO_ROUTE_WAYPOINTS, {
      ...config,
      osrmUrl: demoOsrmUrl,
      osrmProfile: demoOsrmProfile,
      osrmOverview: 'full',
      routingTimeoutMs: demoTimeoutMs
    });
    const segments = [dedupeSegment(route)];
    if (!validateDemoRoute(segments[0], DEMO_ROUTE_WAYPOINTS)) throw new Error('OSRM route invalide pour la zone demo');
    return {
      provider: 'osrm-demo',
      segments,
      fallback: false,
      message: 'Demo GPS calculée sur le graphe routier OSRM: le trajet suit les rues réelles de la carte.'
    };
  } catch (error) {
    if (!requireRealRouter || config.demoAllowManualFallback === true) {
      const segments = buildLocalDemoRoute(DEMO_ROUTE_ANCHORS);
      return {
        provider: 'local-demo',
        segments,
        fallback: true,
        message: `Fallback manuel utilisé uniquement en test/offline: ${error.message || error}`
      };
    }
    const detail = error?.message || String(error);
    throw new Error(`Routage réel indisponible pour la démo GPS (${detail}). Configure DEMO_OSRM_URL vers un OSRM local/public ou ORS_API_KEY; aucun faux trajet ne sera dessiné sur les bâtiments.`);
  }
}

module.exports = { matchSegmentsWithOsrm, chunkPoints, simplifySegmentForRouting, requestOrsRoute, routePairwiseWithOrs, requestOsrmRoute, buildDemoMatchedRoute, buildLocalDemoRoute, DEMO_ROUTE_ANCHORS, DEMO_ROUTE_WAYPOINTS, routeLengthMeters };
