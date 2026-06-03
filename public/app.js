/**
 * Digital Impact V4.5 — Frontend
 * Corrections v4.1:
 *  - Nom expéditeur correct dans les messages (fromFullName depuis le serveur)
 *  - Champs mot de passe type="password" partout
 *  - Cooldown 60s sur le bouton Alerte (anti-spam)
 *  - Nouvelle UI messagerie cohérente admin/agent
 *  - Avatars personnalisés par type de thread
 *  - Rendu messages propre avec date séparateur
 *  - Mise à jour admin fonctionnelle et claire
 */

const STORAGE_KEY = `digital-impact-v45-session:${window.location.origin}`;
const $ = (id) => document.getElementById(id);

const el = {
  authShell:    $('authShell'),    appShell:      $('appShell'),
  loginForm:    $('loginForm'),    usernameInput: $('usernameInput'),
  passwordInput:$('passwordInput'),loginHint:     $('loginHint'),
  defaultAdminLabel: $('defaultAdminLabel'),
  profileName:  $('profileName'), profileRole:   $('profileRole'),
  profileUsername:$('profileUsername'), profileDevice:$('profileDevice'),
  profileMode:  $('profileMode'), onlineCount:   $('onlineCount'),
  securityModeChip:$('securityModeChip'), securityBanner:$('securityBanner'),
  selfPasswordForm:$('selfPasswordForm'), currentPasswordInput:$('currentPasswordInput'),
  newPasswordInput:$('newPasswordInput'), confirmPasswordInput:$('confirmPasswordInput'),
  serverPill:   $('serverPill'),  followToggle:  $('followToggle'),
  motionToggle: $('motionToggle'),activeBtn:     $('activeBtn'),
  pauseBtn:     $('pauseBtn'),    alertBtn:      $('alertBtn'),
  recenterBtn:  $('recenterBtn'), exportRouteBtn:$('exportRouteBtn'),
  demoBtn:      $('demoBtn'),     clearRouteBtn: $('clearRouteBtn'), logoutBtn:     $('logoutBtn'),
  latValue:     $('latValue'),    lngValue:      $('lngValue'),
  accuracyValue:$('accuracyValue'),speedValue:   $('speedValue'),
  batteryValue: $('batteryValue'),statusValue:   $('statusValue'),
  sourceValue:  $('sourceValue'), telemetryNote: $('telemetryNote'),
  updatedAt:    $('updatedAt'),   historyCount:  $('historyCount'),
  historyList:  $('historyList'), modePill:      $('modePill'),
  kpiOnline:    $('kpiOnline'),   kpiHistory:    $('kpiHistory'),
  kpiAlerts:    $('kpiAlerts'),   presenceStamp: $('presenceStamp'),
  userList:     $('userList'),    adminModeChip: $('adminModeChip'),
  adminLocked:  $('adminLocked'), adminArea:     $('adminArea'),
  adminUsersValue: $('adminUsersValue'), adminHistoryValue: $('adminHistoryValue'),
  adminAlertValue: $('adminAlertValue'), adminLatestEventValue: $('adminLatestEventValue'),
  createAgentForm:   $('createAgentForm'),
  agentFullNameInput:$('agentFullNameInput'), agentUsernameInput:$('agentUsernameInput'),
  agentPasswordInput:$('agentPasswordInput'), agentRoleInput:   $('agentRoleInput'),
  agentDeviceInput:  $('agentDeviceInput'),   agentAdminInput:  $('agentAdminInput'),
  refreshAdminBtn:   $('refreshAdminBtn'),    exportUsersBtn:   $('exportUsersBtn'),
  exportHistoryBtn:  $('exportHistoryBtn'),   criticalAlertBtn: $('criticalAlertBtn'),
  broadcastInput:    $('broadcastInput'),     broadcastBtn:     $('broadcastBtn'),
  broadcastCriticalBtn:$('broadcastCriticalBtn'), broadcastChannelInput:$('broadcastChannelInput'),
  adminUserEditor:   $('adminUserEditor'),    adminEvents:      $('adminEvents'),
  toastStack:        $('toastStack'),
  threadList:        $('threadList'),         messageList:      $('messageList'),
  messageForm:       $('messageForm'),        messageInput:     $('messageInput'),
  sendMessageBtn:    $('sendMessageBtn'),     sendCriticalMessageBtn: $('sendCriticalMessageBtn'),
  chatTitle:         $('chatTitle'),          chatMeta:         $('chatMeta'),
  chatHeaderAvatar:  $('chatHeaderAvatar'),   chatStatusPill:   $('chatStatusPill'),
  composeHint:       $('composeHint'),        messageStatusPill:$('messageStatusPill'),
  criticalAlertBanner:$('criticalAlertBanner')
};

const state = {
  token: null, profile: null, users: [], stats: null, adminEvents: [], security: null,
  myHistory: [], threads: [], activeThread: null, messagesByThread: {},
  map: null, routeLine: null, routeHalo: null, routeStartMarker: null, routeEndMarker: null, selfMarker: null, peerMarkers: {},
  socket: null, watchId: null, currentStatus: 'active',
  followMe: true, enhancedMotion: true, demoTimer: null,
  routeSegments: [], routePoints: [], lastRoutePoint: null, batteryReader: null, criticalTimer: null,
  sessionExpiresAt: null, sessionCheckTimer: null, routeRefreshTimer: null, messageSyncTimer: null, sendingMessage: false,
  selectedRouteUserId: null, routeSource: 'raw', routeMessage: '', routeMatched: false, routeFitSignature: '', userMovedMap: false, lastSmartFitAt: 0, currentTrip: null, autoFitNextRoute: false, routeLockedDeparture: null, routeLockedTripId: null, demoVisual: null, demoActive: false,
  alertLastSentAt: 0  // cooldown anti-spam alerte
};

// ─── HTTP ──────────────────────────────────────────────────────────────────

function authHeaders(extra = {}) {
  return state.token ? { Authorization: `Bearer ${state.token}`, ...extra } : extra;
}

async function request(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...authHeaders(options.headers || {})
    }
  });
  const ct = res.headers.get('content-type') || '';
  const body = ct.includes('application/json') ? await res.json() : await res.text();
  if (res.status === 401 && state.token) {
    showToast('Session expirée. Reconnexion requise.', 'error');
    setTimeout(() => logout(true), 1200);
    throw new Error('Session expirée.');
  }
  if (!res.ok) throw new Error(body?.message || 'Erreur serveur.');
  return body;
}

// ─── UI helpers ────────────────────────────────────────────────────────────

function showToast(msg, kind = 'info') {
  const item = document.createElement('div');
  item.className = `toast ${kind}`;
  item.textContent = msg;
  el.toastStack.appendChild(item);
  setTimeout(() => item.classList.add('visible'), 10);
  setTimeout(() => { item.classList.remove('visible'); setTimeout(() => item.remove(), 220); }, 3500);
}

const fmtTime   = (v) => v ? new Date(v).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '—';
const fmtTimeSec= (v) => v ? new Date(v).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
const fmtDate   = (v) => v ? new Date(v).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long' }) : '';
function finiteNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
function fmtCoord(value, kind = 'coord') {
  const n = finiteNumber(value);
  if (n === null) return '—';
  if (kind === 'lat' && (n < -90 || n > 90)) return '—';
  if (kind === 'lng' && (n < -180 || n > 180)) return '—';
  return n.toFixed(5);
}
function fmtMeters(value) {
  const n = finiteNumber(value);
  return n !== null && n >= 0 ? `${Math.round(n)} m` : '—';
}
function fmtSpeed(value) {
  const n = finiteNumber(value);
  return n !== null && n >= 0 ? `${(n * 3.6).toFixed(1)} km/h` : '—';
}
function fmtBattery(value) {
  const n = finiteNumber(value);
  return n !== null && n >= 0 && n <= 100 ? `${Math.round(n)} %` : '—';
}
function fmtStatus(value) {
  const labels = { active: 'Actif', pause: 'Pause', alert: 'Alerte' };
  return labels[value] || '—';
}
function isFreshTelemetry(live, maxAgeMs = 2 * 60 * 1000) {
  const ms = live?.updatedAt ? new Date(live.updatedAt).getTime() : NaN;
  return Number.isFinite(ms) && Date.now() - ms <= maxAgeMs;
}
function fmtSource(value, fresh = true) {
  const labels = {
    gps: 'GPS réel',
    demo: 'Démo GPS (OSRM)',
    'osrm-demo': 'Démo GPS (OSRM)',
    history: 'Historique'
  };
  const label = labels[value] || '—';
  return label !== '—' && !fresh ? `${label} ancien` : label;
}
function telemetryNoteForSource(value, fresh = true) {
  if (!fresh) return 'Attention : dernière position enregistrée, pas une mesure GPS en direct. Lancez Actif ou Démo GPS pour actualiser.';
  if (value === 'demo' || value === 'osrm-demo') return 'Mode démo : position simulée sur une route OSRM réelle, destinée à la vidéo de démonstration.';
  if (value === 'gps') return 'GPS réel : latitude, longitude, précision et vitesse viennent de l’appareil.';
  if (value === 'history') return 'Historique : dernier point enregistré affiché.';
  return 'En attente de données GPS.';
}
const initials  = (name) => (name || '?').split(/\s+/).slice(0,2).map(p => p[0] || '').join('').toUpperCase() || '?';

function persistSession() {
  if (state.token) localStorage.setItem(STORAGE_KEY, JSON.stringify({ token: state.token, expiresAt: state.sessionExpiresAt }));
}
function clearSession() { localStorage.removeItem(STORAGE_KEY); }
function setUiForApp()   { el.authShell.classList.add('hidden'); el.appShell.classList.remove('hidden'); }
function setUiForLogin() { el.appShell.classList.add('hidden'); el.authShell.classList.remove('hidden'); }
function setServerOnline(ok) {
  el.serverPill.innerHTML = ok ? '<span class="pulse"></span>Serveur en ligne' : '⚠ Serveur indisponible';
}

function startSessionCheck() {
  if (state.sessionCheckTimer) clearInterval(state.sessionCheckTimer);
  state.sessionCheckTimer = setInterval(() => {
    if (!state.sessionExpiresAt) return;
    const msLeft = state.sessionExpiresAt - Date.now();
    if (msLeft <= 0) { showToast('Session expirée.', 'error'); logout(true); }
    else if (msLeft < 10 * 60 * 1000 && msLeft > 9.5 * 60 * 1000) {
      showToast('Session expire dans moins de 10 minutes.', 'info');
    }
  }, 60 * 1000);
}

// ─── Profile ───────────────────────────────────────────────────────────────

function applyProfile(profile) {
  state.profile = profile;
  el.profileName.textContent    = profile.fullName;
  el.profileRole.textContent    = profile.role;
  el.profileUsername.textContent= profile.username;
  el.profileDevice.textContent  = profile.deviceLabel || '—';
  el.profileMode.textContent    = profile.isAdmin ? 'Superviseur' : 'Standard';
  el.modePill.textContent       = profile.isAdmin ? 'Mode superviseur' : 'Mode standard';
  el.sendCriticalMessageBtn.classList.toggle('hidden', !profile.isAdmin);
}

function renderSecurity() {
  const mustChange = Boolean(state.profile?.mustChangePassword || state.security?.mustChangePassword);
  el.securityModeChip.textContent = mustChange
    ? 'Action requise'
    : (state.profile?.isAdmin ? 'Superviseur' : 'Standard');

  if (mustChange) {
    el.securityBanner.textContent = state.profile?.isAdmin
      ? "Mot de passe admin temporaire détecté. Changez-le maintenant pour sécuriser l'installation."
      : 'Votre mot de passe doit être changé avant de continuer normalement.';
    el.securityBanner.classList.remove('hidden');
  } else {
    el.securityBanner.classList.add('hidden');
    el.securityBanner.textContent = '';
  }
}

// ─── Map ───────────────────────────────────────────────────────────────────

function toRadians(value) { return (value * Math.PI) / 180; }
function haversineMeters(a, b) {
  if (!a || !b) return 0;
  const lat1 = Number(a.lat), lng1 = Number(a.lng), lat2 = Number(b.lat), lng2 = Number(b.lng);
  if (![lat1,lng1,lat2,lng2].every(Number.isFinite)) return 0;
  const earth = 6371000;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const aa = Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * (Math.sin(dLng / 2) ** 2);
  return earth * 2 * Math.atan2(Math.sqrt(aa), Math.sqrt(1 - aa));
}
function pointTime(point) {
  const raw = point?.capturedAt || point?.updatedAt || point?.ts || null;
  const ms = raw ? new Date(raw).getTime() : NaN;
  return Number.isFinite(ms) ? ms : null;
}
function analyzeRoutePoint(previousPoint, nextPoint, options = {}) {
  const { minMoveMeters = 1, maxJumpMeters = 300, maxSpeedMps = 75, maxAccuracyMeters = 250, duplicateWindowMs = 2000 } = options;
  if (!nextPoint || !Number.isFinite(nextPoint.lat) || !Number.isFinite(nextPoint.lng)) return { accept: false, startNewSegment: false, reason: 'invalid' };
  if (Number.isFinite(nextPoint.accuracy) && nextPoint.accuracy > maxAccuracyMeters) return { accept: false, startNewSegment: false, reason: 'accuracy' };
  if (!previousPoint) return { accept: true, startNewSegment: true, reason: 'first' };
  const distance = haversineMeters(previousPoint, nextPoint);
  const prevTime = pointTime(previousPoint);
  const nextTime = pointTime(nextPoint);
  const elapsedMs = Number.isFinite(prevTime) && Number.isFinite(nextTime) ? Math.max(0, nextTime - prevTime) : null;
  const speedMps = elapsedMs && elapsedMs > 0 ? distance / (elapsedMs / 1000) : 0;
  const sameCoords = Math.abs(previousPoint.lat - nextPoint.lat) < 1e-7 && Math.abs(previousPoint.lng - nextPoint.lng) < 1e-7;
  if (sameCoords && (elapsedMs === null || elapsedMs <= duplicateWindowMs)) return { accept: false, startNewSegment: false, reason: 'duplicate' };
  if (distance < minMoveMeters) return { accept: false, startNewSegment: false, reason: 'small-move' };
  if (distance > maxJumpMeters) return { accept: true, startNewSegment: true, reason: 'jump' };
  if (elapsedMs !== null && elapsedMs > 0 && speedMps > maxSpeedMps) return { accept: false, startNewSegment: false, reason: 'speed' };
  return { accept: true, startNewSegment: false, reason: 'ok' };
}
function rebuildRouteFromHistory(history) {
  const ordered = [...(history || [])].sort((a,b) => new Date(a.capturedAt || 0) - new Date(b.capturedAt || 0));
  state.routeSegments = [];
  state.routePoints = [];
  state.lastRoutePoint = null;
  ordered.forEach((point) => appendRoutePoint(point, { redraw: false, source: point.source || 'history' }));
  drawRoute();
}
function appendRoutePoint(point, { redraw = true, source = 'gps' } = {}) {
  const rules = source === 'demo'
    ? { maxJumpMeters: 260, maxSpeedMps: 25, maxAccuracyMeters: 20 }
    : { maxJumpMeters: 400, maxSpeedMps: 75, maxAccuracyMeters: 250 };
  const decision = analyzeRoutePoint(state.lastRoutePoint, point, rules);
  if (!decision.accept) return false;
  // Do not split the visible trajet. Even if a GPS/provider jump is detected,
  // keep one continuous production polyline from D to current/A. Bad points are
  // rejected above; accepted points remain connected.
  if (!state.routeSegments.length) state.routeSegments.push([]);
  const normalized = { lat: Number(point.lat), lng: Number(point.lng), capturedAt: point.capturedAt || point.updatedAt || new Date().toISOString() };
  const segment = state.routeSegments[0];
  segment.push(normalized);
  state.routePoints.push(normalized);
  state.lastRoutePoint = normalized;
  if (state.routePoints.length > 1200) {
    const trimmed = state.routePoints.slice(-1200);
    state.routeSegments = [trimmed.map((item) => ({ lat: item.lat, lng: item.lng, capturedAt: item.capturedAt }))];
    state.routePoints = trimmed;
    state.lastRoutePoint = trimmed[trimmed.length - 1] || null;
  }
  if (redraw) drawRoute();
  return true;
}

function initMap() {
  if (state.map) return;
  state.map = L.map('map', {
    zoomControl: true,
    preferCanvas: true,
    wheelDebounceTime: 35,
    zoomSnap: 0.25,
    zoomDelta: 0.5,
    maxZoom: 19,
    minZoom: 3
  }).setView([36.8065, 10.1815], 13);
  state.map.createPane('routeHaloPane');
  state.map.getPane('routeHaloPane').style.zIndex = 649;
  state.map.createPane('routeLinePane');
  state.map.getPane('routeLinePane').style.zIndex = 650;
  state.map.createPane('markerTopPane');
  state.map.getPane('markerTopPane').style.zIndex = 660;
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap',
    maxZoom: 19,
    updateWhenIdle: false,
    keepBuffer: 3
  }).addTo(state.map);
  state.routeHalo = L.polyline([], { pane: 'routeHaloPane', weight: 18, opacity: .95, color: '#ffffff', lineCap: 'round', lineJoin: 'round' }).addTo(state.map);
  state.routeLine = L.polyline([], { pane: 'routeLinePane', weight: 9, opacity: 1, color: '#ef4444', lineCap: 'round', lineJoin: 'round' }).addTo(state.map);

  state.map.on('dragstart zoomstart', () => { state.userMovedMap = true; });
  state.map.on('resize', () => { try { smartFitMap('resize', { force: false }); } catch (_) {} });

  const ActionControl = L.Control.extend({
    options: { position: 'topright' },
    onAdd: function() {
      const wrap = L.DomUtil.create('div', 'leaflet-control map-action-control');
      wrap.innerHTML = `
        <button type="button" data-map-action="fit-route">Trajet</button>
        <button type="button" data-map-action="fit-all">Tous</button>
        <button type="button" data-map-action="clear-route">Effacer</button>
        <button type="button" data-map-action="fullscreen">Plein écran</button>`;
      L.DomEvent.disableClickPropagation(wrap);
      L.DomEvent.disableScrollPropagation(wrap);
      wrap.addEventListener('click', (event) => {
        const action = event.target?.dataset?.mapAction;
        if (!action) return;
        if (action === 'fit-route') smartFitMap('manual-route', { force: true, includeMarkers: false });
        if (action === 'fit-all') smartFitMap('manual-all', { force: true, includeMarkers: true });
        if (action === 'clear-route') clearRoute().catch(e => showToast(e.message, 'error'));
        if (action === 'fullscreen') toggleMapFullscreen();
      });
      return wrap;
    }
  });
  state.map.addControl(new ActionControl());
  setTimeout(() => state.map.invalidateSize(), 80);
}

function markerPopup(user) {
  return `<strong>${user.fullName}</strong><br>${user.isAdmin ? 'Superviseur' : 'Agent'} · ${user.role}<br><small>${user.username}</small>`;
}

function updateMarker(user, isSelf) {
  if (!Number.isFinite(user.live?.lat) || !Number.isFinite(user.live?.lng)) return;
  const coords = [user.live.lat, user.live.lng];
  const icon   = L.divIcon({ className: isSelf ? 'marker-self' : 'marker-peer', html: '<span></span>', iconSize: [20,20], iconAnchor: [10,10] });
  if (isSelf) {
    if (!state.selfMarker) state.selfMarker = L.marker(coords, { icon, pane: 'markerTopPane' }).addTo(state.map);
    else state.selfMarker.setLatLng(coords);
    state.selfMarker.bindPopup(markerPopup(user));
  } else {
    if (!state.peerMarkers[user.id]) state.peerMarkers[user.id] = L.marker(coords, { icon, pane: 'markerTopPane' }).addTo(state.map);
    else state.peerMarkers[user.id].setLatLng(coords);
    state.peerMarkers[user.id].bindPopup(markerPopup(user));
  }
}

function syncMarkers() {
  const isAdmin = Boolean(state.profile?.isAdmin);
  const seen = new Set();
  state.users.forEach((user) => {
    if (user.id === state.profile?.id) {
      updateMarker(user, true);
    } else if (isAdmin && user.live?.lat != null) {
      seen.add(user.id);
      updateMarker(user, false);
    }
  });
  Object.keys(state.peerMarkers).forEach((id) => {
    if (!seen.has(id)) { state.map.removeLayer(state.peerMarkers[id]); delete state.peerMarkers[id]; }
  });
  // Production map rule: never change zoom just because markers refreshed.
  // Only explicit buttons (Trajet/Tous/Recentrer) or first route load can fit the map.
}

function normalizeContinuousRouteSegments(segments, options = {}) {
  // Production rule: the displayed trajet must be one complete, continuous line.
  // Routing providers may return several segments or a partial geometry; for the
  // map we flatten, dedupe and reconnect them so the user/admin never sees cuts.
  const injectTripTerminals = options.injectTripTerminals !== false;
  const flat = (Array.isArray(segments) ? segments : [])
    .flatMap((segment) => Array.isArray(segment) ? segment : [])
    .map((p) => ({
      lat: Number(p.lat),
      lng: Number(p.lng),
      capturedAt: p.capturedAt || p.updatedAt || null
    }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));

  if (!flat.length) return [];

  const cleaned = [];
  for (const point of flat) {
    const previous = cleaned[cleaned.length - 1];
    if (previous && Math.abs(previous.lat - point.lat) < 1e-7 && Math.abs(previous.lng - point.lng) < 1e-7) continue;
    cleaned.push(point);
  }

  const trip = injectTripTerminals ? (state.currentTrip || {}) : {};
  if (trip.departure && Number.isFinite(Number(trip.departure.lat)) && Number.isFinite(Number(trip.departure.lng))) {
    const dep = { lat: Number(trip.departure.lat), lng: Number(trip.departure.lng), capturedAt: trip.departure.capturedAt || trip.startedAt || null };
    const first = cleaned[0];
    if (!first || haversineMeters(first, dep) > 3) cleaned.unshift(dep);
  }

  const isClosed = trip.status && trip.status !== 'active';
  if (isClosed && trip.arrival && Number.isFinite(Number(trip.arrival.lat)) && Number.isFinite(Number(trip.arrival.lng))) {
    const arr = { lat: Number(trip.arrival.lat), lng: Number(trip.arrival.lng), capturedAt: trip.arrival.capturedAt || trip.endedAt || null };
    const last = cleaned[cleaned.length - 1];
    if (!last || haversineMeters(last, arr) > 3) cleaned.push(arr);
  }

  return cleaned.length ? [cleaned] : [];
}

function flatRouteLatLngs() {
  return normalizeContinuousRouteSegments(state.routeSegments)
    .flatMap(segment => segment.map(p => [p.lat, p.lng]));
}

function visibleMarkerLatLngs() {
  const points = [];
  if (state.selfMarker) {
    const pos = state.selfMarker.getLatLng();
    if (pos) points.push([pos.lat, pos.lng]);
  }
  Object.values(state.peerMarkers || {}).forEach((marker) => {
    const pos = marker.getLatLng();
    if (pos) points.push([pos.lat, pos.lng]);
  });
  return points;
}

function routeSignature(flat) {
  if (!flat.length) return '';
  const first = flat[0];
  const last = flat[flat.length - 1];
  return `${flat.length}:${first[0].toFixed(5)},${first[1].toFixed(5)}:${last[0].toFixed(5)},${last[1].toFixed(5)}`;
}

function smartFitMap(reason = 'auto', options = {}) {
  if (!state.map) return;
  const routePoints = flatRouteLatLngs();
  const includeMarkers = options.includeMarkers ?? (!routePoints.length || state.profile?.isAdmin);
  const points = includeMarkers ? routePoints.concat(visibleMarkerLatLngs()) : routePoints;
  if (!points.length) return;
  const bounds = L.latLngBounds(points);
  if (!bounds.isValid()) return;

  const force = Boolean(options.force);
  const signature = routeSignature(routePoints.length ? routePoints : points);
  const now = Date.now();
  const autoReason = ['route', 'demo', 'login', 'resize'].includes(reason);

  if (!force) {
    if (state.userMovedMap && !autoReason) return;
    if (signature && signature === state.routeFitSignature && now - state.lastSmartFitAt < 12000) return;
  }

  state.routeFitSignature = signature || state.routeFitSignature;
  state.lastSmartFitAt = now;
  const maxZoom = options.maxZoom || (routePoints.length > 1 ? 17 : 16);
  state.map.fitBounds(bounds.pad(options.pad ?? 0.22), { animate: false, maxZoom });
}

function toggleMapFullscreen() {
  const panel = document.querySelector('.map-panel');
  if (!panel || !state.map) return;
  panel.classList.toggle('map-fullscreen');
  document.body.classList.toggle('map-is-fullscreen', panel.classList.contains('map-fullscreen'));
  setTimeout(() => { state.map.invalidateSize(); smartFitMap('manual-all', { force: true, includeMarkers: true }); }, 120);
}

function routeTerminalLatLng(kind, flat) {
  const trip = state.currentTrip || {};
  let point = null;
  if (kind === 'start') {
    // Production invariant: D is the session departure only. It must never be
    // guessed from ORS geometry, current marker, target point, zoom, or refresh.
    point = trip.departure || state.routeLockedDeparture || null;
  } else {
    // Production invariant: A appears only after the trip is closed and only from
    // the saved trip arrival. Active trips use the moving device marker instead.
    point = (trip.status && trip.status !== 'active') ? (trip.arrival || null) : null;
  }
  if (!point || !Number.isFinite(Number(point.lat)) || !Number.isFinite(Number(point.lng))) return null;
  return [Number(point.lat), Number(point.lng)];
}

function drawRoute() {
  if (!state.routeLine || !state.routeHalo) return;
  state.routeSegments = normalizeContinuousRouteSegments(state.routeSegments);
  const latLngs = state.routeSegments
    .filter(segment => Array.isArray(segment) && segment.length)
    .map(segment => segment.map(p => [Number(p.lat), Number(p.lng)]).filter(([lat,lng]) => Number.isFinite(lat) && Number.isFinite(lng)));
  state.routeHalo.setLatLngs(latLngs);
  state.routeLine.setLatLngs(latLngs);

  const flat = latLngs.flat();
  if (state.routeStartMarker) { state.map.removeLayer(state.routeStartMarker); state.routeStartMarker = null; }
  if (state.routeEndMarker) { state.map.removeLayer(state.routeEndMarker); state.routeEndMarker = null; }
  if (flat.length) {
    const trip = state.currentTrip || {};
    const startLatLng = routeTerminalLatLng('start', flat);
    const endLatLng = routeTerminalLatLng('end', flat);
    if (startLatLng) {
      const startHtml = '<div class="route-terminal route-start">D</div>';
      state.routeStartMarker = L.marker(startLatLng, { pane: 'markerTopPane', icon: L.divIcon({ className: '', html: startHtml, iconSize: [28,28], iconAnchor: [14,14] }) }).addTo(state.map);
      state.routeStartMarker.bindTooltip(`Départ${trip?.startedAt ? ' · ' + new Date(trip.startedAt).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}) : ''}`);
    }
    // Arrival marker is only displayed when a trip is actually closed.
    // During an active trip the moving blue/green marker is the current position;
    // this prevents A/D from swapping or looking random while the agent moves.
    if (endLatLng && trip.status && trip.status !== 'active') {
      const endHtml = '<div class="route-terminal route-end">A</div>';
      state.routeEndMarker = L.marker(endLatLng, { pane: 'markerTopPane', icon: L.divIcon({ className: '', html: endHtml, iconSize: [28,28], iconAnchor: [14,14] }) }).addTo(state.map);
      const endTime = trip.endedAt || trip.arrival?.capturedAt;
      state.routeEndMarker.bindTooltip(`Arrivée${endTime ? ' · ' + new Date(endTime).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}) : ''}`);
    }
    if (state.autoFitNextRoute) {
      state.autoFitNextRoute = false;
      smartFitMap(state.demoTimer ? 'demo' : 'route', { force: true, includeMarkers: false, pad: 0.24 });
    }
  }
}


function clearRouteVisual() {
  stopDemo({ keepVisual: false });
  state.routeSegments = [];
  state.routePoints = [];
  state.lastRoutePoint = null;
  state.routeSource = 'raw';
  state.routeMessage = '';
  state.routeMatched = false;
  state.currentTrip = null;
  state.routeLockedDeparture = null;
  state.routeLockedTripId = null;
  state.demoVisual = null;
  state.demoActive = false;
  state.autoFitNextRoute = false;
  if (state.routeHalo) state.routeHalo.setLatLngs([]);
  if (state.routeLine) state.routeLine.setLatLngs([]);
  if (state.routeStartMarker) { state.map.removeLayer(state.routeStartMarker); state.routeStartMarker = null; }
  if (state.routeEndMarker) { state.map.removeLayer(state.routeEndMarker); state.routeEndMarker = null; }
}

async function clearRoute() {
  if (!state.token) return;
  const isAdmin = Boolean(state.profile?.isAdmin);
  const targetId = isAdmin && state.selectedRouteUserId && state.selectedRouteUserId !== state.profile?.id
    ? state.selectedRouteUserId
    : null;
  const url = targetId ? `/api/admin/route/${targetId}/clear` : '/api/me/route/clear';
  await request(url, { method: 'POST' });
  clearRouteVisual();
  if (!targetId) state.myHistory = [];
  await refreshAdmin().catch(() => {});
  updateHeaderKpis();
  showToast('Trajet effacé de la carte.', 'success');
}

async function loadDisplayedRoute() {
  if (!state.token) return;

  // While Démo GPS is playing, the visible trajectory is the planned local
  // playback route. Backend route refreshes are partial by definition and were
  // the source of cut lines, moving D markers, and target-like jumps.
  if (state.demoActive && state.demoVisual?.active) {
    state.currentTrip = state.demoVisual.trip;
    state.routeLockedDeparture = state.demoVisual.trip?.departure || state.routeLockedDeparture;
    drawRoute();
    return;
  }

  const isAdmin = Boolean(state.profile?.isAdmin);
  const selected = isAdmin && state.selectedRouteUserId && state.selectedRouteUserId !== state.profile?.id
    ? `/api/admin/route/${state.selectedRouteUserId}`
    : '/api/me/route';
  try {
    const body = await request(selected);
    state.routeSource = body.route?.source || 'raw';
    state.routeMessage = body.route?.message || '';
    state.routeMatched = Boolean(body.route?.matched || ['osrm','ors'].includes(body.route?.source));
    state.currentTrip = body.trip || null;
    if (state.currentTrip?.id && state.currentTrip.id !== state.routeLockedTripId) {
      state.routeLockedTripId = state.currentTrip.id;
      state.routeLockedDeparture = state.currentTrip.departure || null;
    } else if (state.currentTrip?.departure && !state.routeLockedDeparture) {
      state.routeLockedDeparture = state.currentTrip.departure;
    } else if (!state.currentTrip) {
      state.routeLockedTripId = null;
      state.routeLockedDeparture = null;
    }
    const nextSegments = Array.isArray(body.route?.segments) ? body.route.segments : [];
    if (nextSegments.length) {
      state.routeSegments = normalizeContinuousRouteSegments(nextSegments);
      drawRoute();
    } else {
      rebuildRouteFromHistory(state.myHistory);
    }
  } catch (error) {
    console.error(error);
    state.routeMessage = 'Trajet local affiche: service de routage externe indisponible.';
    rebuildRouteFromHistory(state.myHistory);
  }
}

function scheduleRouteReload(delay = 700) {
  if (!state.token) return;
  if (state.demoActive && state.demoVisual?.active) return;
  if (state.routeRefreshTimer) clearTimeout(state.routeRefreshTimer);
  state.routeRefreshTimer = setTimeout(() => {
    loadDisplayedRoute().catch((error) => console.error(error));
  }, delay);
}

// ─── Render: telemetry ─────────────────────────────────────────────────────

function updateTelemetry(user = {}) {
  const live = user.live || {};
  const source = live.source || 'gps';
  const hasLiveCoordinates = finiteNumber(live.lat) !== null && finiteNumber(live.lng) !== null;
  const fresh = !hasLiveCoordinates || isFreshTelemetry(live);
  el.latValue.textContent      = fmtCoord(live.lat, 'lat');
  el.lngValue.textContent      = fmtCoord(live.lng, 'lng');
  el.accuracyValue.textContent = fmtMeters(live.accuracy);
  el.speedValue.textContent    = fmtSpeed(live.speed);
  el.batteryValue.textContent  = fmtBattery(live.battery);
  el.statusValue.textContent   = fmtStatus(user.status || state.currentStatus || 'active');
  if (el.sourceValue) el.sourceValue.textContent = fmtSource(source, fresh);
  if (el.telemetryNote) el.telemetryNote.textContent = telemetryNoteForSource(source, fresh);
  el.updatedAt.textContent     = fmtTimeSec(live.updatedAt || user.lastSeenAt);
}

// ─── Render: history ───────────────────────────────────────────────────────

function renderHistory() {
  el.historyCount.textContent = `${state.myHistory.length} point${state.myHistory.length > 1 ? 's' : ''}`;
  el.historyList.innerHTML = '';
  const items = state.myHistory.slice(-8).reverse();
  if (!items.length) { el.historyList.innerHTML = '<div class="empty-state">Aucun point enregistré.</div>'; return; }
  items.forEach(item => {
    const row = document.createElement('div');
    row.className = 'history-item';
    row.innerHTML = `
      <div>
        <strong>${fmtCoord(item.lat)}, ${fmtCoord(item.lng)}</strong>
        <span>${escapeHtml(item.status)}</span>
      </div>
      <small>${fmtTimeSec(item.capturedAt)}</small>`;
    el.historyList.appendChild(row);
  });
}

// ─── Render: users ─────────────────────────────────────────────────────────

function renderUsers() {
  el.userList.innerHTML = '';
  if (!state.users.length) { el.userList.innerHTML = '<div class="empty-state">Aucun utilisateur.</div>'; return; }
  [...state.users]
    .sort((a,b) => Number(b.isAdmin) - Number(a.isAdmin) || a.fullName.localeCompare(b.fullName,'fr'))
    .forEach(user => {
      const row = document.createElement('div');
      row.className = `user-item${user.id === state.profile?.id ? ' self' : ''}`;
      const onlineDot = user.online
        ? '<span style="width:8px;height:8px;border-radius:50%;background:#22c55e;display:inline-block"></span>'
        : '<span style="width:8px;height:8px;border-radius:50%;background:#374151;display:inline-block"></span>';
      row.innerHTML = `
        <div class="avatar">${escapeHtml(initials(user.fullName))}</div>
        <div class="user-copy">
          <strong>${escapeHtml(user.fullName)}${user.id === state.profile?.id ? ' <span style="color:var(--accent);font-weight:500;font-size:.78rem">· Vous</span>' : ''}</strong>
          <span>${escapeHtml(user.username)} · ${escapeHtml(user.role)}</span>
        </div>
        <div class="user-meta">
          ${onlineDot}
          <span class="mini-pill" style="padding:4px 9px;font-size:.72rem">${escapeHtml(user.status)}</span>
        </div>`;
      row.addEventListener('click', () => {
        if (state.profile?.isAdmin) { state.selectedRouteUserId = user.id; state.userMovedMap = false; state.routeFitSignature = ''; state.autoFitNextRoute = true; loadDisplayedRoute().catch(e => showToast(e.message,'error')); }
        if (user.id !== state.profile?.id) activateThread(`direct:${user.id}`).catch(e => showToast(e.message,'error'));
      });
      el.userList.appendChild(row);
    });
}

// ─── Render: admin ─────────────────────────────────────────────────────────

function renderAdmin() {
  const isAdmin = Boolean(state.profile?.isAdmin);
  el.adminModeChip.textContent = isAdmin ? 'Mode superviseur' : 'Lecture seule';
  el.adminLocked.classList.toggle('hidden', isAdmin);
  el.adminArea.classList.toggle('hidden', !isAdmin);
  if (!isAdmin || !state.stats) return;

  el.adminUsersValue.textContent       = state.stats.totalUsers ?? 0;
  el.adminHistoryValue.textContent     = state.stats.historyPoints ?? 0;
  el.adminAlertValue.textContent       = state.stats.alertUsers ?? 0;
  el.adminLatestEventValue.textContent = state.stats.latestEvent?.type || '—';

  el.adminUserEditor.innerHTML = '';
  if (!state.users.length) {
    el.adminUserEditor.innerHTML = '<div class="empty-state">Aucun compte.</div>';
    return;
  }

  [...state.users]
    .sort((a,b) => Number(b.isAdmin)-Number(a.isAdmin) || a.fullName.localeCompare(b.fullName,'fr'))
    .forEach(user => {
      const card = document.createElement('div');
      card.className = 'edit-card';
      card.innerHTML = `
        <div class="edit-card-top">
          <div>
            <strong>${escapeHtml(user.fullName)}</strong>
            <span>${escapeHtml(user.username)} · ${user.isAdmin ? 'Superviseur' : 'Agent'} · ${user.active ? '✓ Actif' : '✗ Désactivé'}</span>
          </div>
          <span class="mini-pill" style="font-size:.74rem">${escapeHtml(user.status)}</span>
        </div>

        <div class="field-grid three">
          <label>
            <span>Nom complet</span>
            <input type="text" value="${escapeAttr(user.fullName)}" data-edit-fullname="${user.id}" />
          </label>
          <label>
            <span>Fonction</span>
            <input type="text" value="${escapeAttr(user.role)}" data-edit-role="${user.id}" />
          </label>
          <label>
            <span>Appareil</span>
            <input type="text" value="${escapeAttr(user.deviceLabel || '')}" data-edit-device="${user.id}" />
          </label>
        </div>

        <div class="edit-actions">
          <button class="btn btn-small btn-secondary" data-user-id="${user.id}" data-status="active">Actif</button>
          <button class="btn btn-small btn-secondary" data-user-id="${user.id}" data-status="pause">Pause</button>
          <button class="btn btn-small btn-alert"     data-user-id="${user.id}" data-status="alert">Alerte</button>
          <button class="btn btn-small btn-secondary" data-user-id="${user.id}" data-toggle="${user.active?'disable':'enable'}">${user.active?'Désactiver':'Réactiver'}</button>
        </div>

        <div class="edit-reset">
          <label>
            <span>Nouveau mot de passe</span>
            <input type="password" placeholder="Laisser vide pour ne pas changer" data-password-input="${user.id}" />
          </label>
          <button class="btn btn-small btn-secondary" style="align-self:flex-end" data-reset-id="${user.id}">Modifier</button>
        </div>

        <div class="edit-actions">
          <button class="btn btn-small btn-primary"   data-save-id="${user.id}">Enregistrer</button>
          <button class="btn btn-small btn-secondary" data-chat-id="${user.id}">Message</button>
          <button class="btn btn-small btn-secondary" style="grid-column:span 2;background:rgba(244,63,94,.12);border-color:rgba(244,63,94,.22);color:var(--danger)" data-delete-id="${user.id}">Supprimer le compte</button>
        </div>`;
      card.addEventListener('click', (event) => {
        if (event.target.closest('button') || event.target.closest('input')) return;
        state.selectedRouteUserId = user.id;
        state.userMovedMap = false;
        state.routeFitSignature = '';
        loadDisplayedRoute().catch(e => showToast(e.message,'error'));
      });
      el.adminUserEditor.appendChild(card);
    });

  // Journal
  el.adminEvents.innerHTML = state.adminEvents.length ? '' : '<div class="empty-state">Aucun événement récent.</div>';
  state.adminEvents.forEach(ev => {
    const row = document.createElement('div');
    row.className = 'event-item';
    row.innerHTML = `
      <div>
        <strong>${escapeHtml(ev.type)}</strong>
        <span>${escapeHtml(ev.message)}</span>
      </div>
      <small>${fmtTimeSec(ev.createdAt)}</small>`;
    el.adminEvents.appendChild(row);
  });
}

function updateHeaderKpis() {
  el.onlineCount.textContent  = String(state.stats?.onlineUsers ?? 0);
  el.kpiOnline.textContent    = String(state.stats?.onlineUsers ?? 0);
  el.kpiHistory.textContent   = String(state.stats?.historyPoints ?? 0);
  el.kpiAlerts.textContent    = String(state.stats?.alertUsers ?? 0);
  el.presenceStamp.textContent= `Mis à jour ${fmtTimeSec(new Date().toISOString())}`;
}

// ─── Messaging: thread helpers ─────────────────────────────────────────────

function threadInfo(thread) {
  const key = thread.key;
  if (key === 'all-agents') return { name: 'Diffusion — Tous les agents', sub: 'Canal général', avatarClass: 'broadcast', avatarText: 'AG' };
  if (key === 'all-admins') return { name: 'Canal Superviseurs',          sub: 'Supervision',   avatarClass: 'supervisor', avatarText: 'SP' };
  const peerId = key.replace('direct:', '');
  const peer   = state.users.find(u => u.id === peerId);
  return {
    name:        peer?.fullName || thread.label || 'Conversation',
    sub:         peer ? (peer.isAdmin ? 'Superviseur' : `Agent · ${peer.role}`) : 'Conversation directe',
    avatarClass: peer?.isAdmin ? 'supervisor' : '',
    avatarText:  initials(peer?.fullName || thread.label || '?')
  };
}

// ─── Render: threads ───────────────────────────────────────────────────────

function renderThreads() {
  // Keep the label
  el.threadList.innerHTML = '<div class="thread-sidebar-label">Conversations</div>';
  if (!state.threads.length) {
    el.threadList.insertAdjacentHTML('beforeend', '<div class="empty-state" style="margin:8px 0">Aucune conversation.</div>');
    return;
  }
  state.threads.forEach(thread => {
    const info    = threadInfo(thread);
    const isActive = thread.key === state.activeThread;
    const preview  = (thread.lastBody || 'Aucun message').trim().slice(0, 50);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `thread-btn${isActive ? ' active' : ''}`;
    btn.innerHTML = `
      <div class="t-avatar ${escapeAttr(info.avatarClass)}">${escapeHtml(info.avatarText)}</div>
      <div class="t-body">
        <span class="t-name">${escapeHtml(info.name)}</span>
        <span class="t-sub">${escapeHtml(info.sub)}</span>
        <span class="t-preview">${escapeHtml(preview)}</span>
      </div>
      <div class="t-side">
        <span class="t-time">${thread.lastMessageAt ? fmtTime(thread.lastMessageAt) : ''}</span>
        <span class="t-unread ${thread.unread ? '' : 'zero'}">${thread.unread || ''}</span>
      </div>`;
    btn.addEventListener('click', () => activateThread(thread.key).catch(e => showToast(e.message,'error')));
    el.threadList.appendChild(btn);
  });
}

// ─── Render: messages ──────────────────────────────────────────────────────

function renderMessages() {
  const list = state.messagesByThread[state.activeThread] || [];
  el.messageList.innerHTML = '';

  if (!state.activeThread) {
    el.messageList.innerHTML = '<div class="empty-state">Sélectionnez une conversation pour afficher les messages.</div>';
    el.chatTitle.textContent = 'Sélectionnez une conversation';
    el.chatMeta.textContent  = 'Aucun fil actif';
    el.chatHeaderAvatar.textContent = '—';
    el.chatStatusPill.textContent   = '—';
    return;
  }

  // Update header
  const threadObj = state.threads.find(t => t.key === state.activeThread);
  const info = threadInfo(threadObj || { key: state.activeThread });
  el.chatTitle.textContent = info.name;
  el.chatMeta.textContent  = info.sub;
  el.chatHeaderAvatar.textContent = info.avatarText;
  el.chatHeaderAvatar.className   = `chat-hdr-avatar${info.avatarClass ? ' t-avatar ' + info.avatarClass : ''}`;
  el.chatStatusPill.textContent   = 'Conversation active';

  const isDirect    = state.activeThread.startsWith('direct:');
  const isBroadcast = !isDirect;

  if (!list.length) {
    el.messageList.innerHTML = '<div class="empty-state">Aucun message dans ce fil.</div>';
    return;
  }

  let lastDate = null;
  let lastSenderId = null;

  list.forEach((msg, idx) => {
    const msgDate = msg.createdAt ? fmtDate(msg.createdAt) : '';

    // Date separator
    if (msgDate && msgDate !== lastDate) {
      lastDate = msgDate;
      lastSenderId = null;
      const sep = document.createElement('div');
      sep.className = 'msg-date-sep';
      sep.textContent = msgDate;
      el.messageList.appendChild(sep);
    }

    const isMine       = Boolean(msg.mine);
    const isCritical   = msg.severity === 'critical';
    const isNewSender  = msg.fromUserId !== lastSenderId;
    lastSenderId       = msg.fromUserId;

    // Sender name — use fromFullName from server (fix for "1" bug)
    const senderFromState = state.users.find(u => u.id === msg.fromUserId);
    const senderName = isMine
      ? 'Vous'
      : (msg.fromFullName || senderFromState?.fullName || 'Agent');

    const row = document.createElement('div');
    row.className = `msg-row${isMine ? ' mine' : ''}${isNewSender ? ' new-sender' : ''}`;

    // Avatar (only for incoming, first message of each sender group)
    const avatarHTML = !isMine
      ? `<div class="msg-av${!isNewSender ? ' invisible' : ''}">${escapeHtml(initials(senderName))}</div>`
      : `<div class="msg-av invisible"></div>`;

    // Show sender name if: group channel OR direct channel with multiple participants
    const showSender = isNewSender && (!isMine) && (isBroadcast || isDirect);

    row.innerHTML = `
      ${avatarHTML}
      <div class="msg-bubble${isMine ? '' : ''}${isCritical ? ' critical' : ''}">
        ${isCritical ? '<div class="msg-critical-badge">⚠ Alerte critique</div>' : ''}
        <div class="msg-meta">
          <span class="msg-sender">${showSender ? escapeHtml(senderName) : (isMine ? 'Vous' : '')}</span>
          <span class="msg-time">${fmtTime(msg.createdAt)}</span>
        </div>
        <div class="msg-body">${escapeHtml(msg.body)}</div>
      </div>`;

    el.messageList.appendChild(row);
  });

  // Scroll to bottom
  el.messageList.scrollTop = el.messageList.scrollHeight;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function escapeAttr(str) { return escapeHtml(str).replace(/`/g, '&#96;'); }

// ─── Critical visual ───────────────────────────────────────────────────────

function playCriticalSignal() {
  try {
    navigator.vibrate?.([350, 120, 350, 120, 650]);
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    const beep = (start, freq) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + start);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + 0.32);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + start);
      osc.stop(ctx.currentTime + start + 0.35);
    };
    beep(0, 780); beep(0.45, 980); beep(0.9, 780);
    setTimeout(() => ctx.close().catch(() => {}), 1800);
  } catch (_) {}
}

function closeCriticalVisual() {
  document.body.classList.remove('critical-mode');
  el.criticalAlertBanner.classList.add('hidden');
  el.criticalAlertBanner.textContent = '';
  clearTimeout(state.criticalTimer);
}

function triggerCriticalVisual(text) {
  document.body.classList.add('critical-mode');
  el.criticalAlertBanner.classList.remove('hidden');
  el.criticalAlertBanner.innerHTML = `
    <div class="critical-alert-title">⚠ ALERTE CRITIQUE</div>
    <div class="critical-alert-text">${escapeHtml(text || 'Alerte critique en cours')}</div>
    <div class="critical-alert-help">Urgence opérationnelle : arrêtez l'activité non nécessaire, lisez la consigne et confirmez.</div>
    <button id="criticalAcknowledgeBtn" class="critical-ack-btn" type="button">J'ai compris</button>
  `;
  playCriticalSignal();
  clearTimeout(state.criticalTimer);
  state.criticalTimer = setInterval(playCriticalSignal, 10000);
  document.getElementById('criticalAcknowledgeBtn')?.addEventListener('click', closeCriticalVisual, { once: true });
}

// ─── Socket ────────────────────────────────────────────────────────────────

function connectSocket() {
  if (state.socket) state.socket.disconnect();
  state.socket = io();

  state.socket.on('connect', () => {
    state.socket.emit('auth:bind', { token: state.token });
    refreshThreads().catch(() => {});
  });

  state.socket.on('auth:error', (payload) => {
    showToast(payload.message || 'Session expirée.', 'error');
    setTimeout(() => logout(true), 1200);
  });

  state.socket.on('presence:update', (payload) => {
    state.users = payload.users || [];
    state.stats = payload.stats || state.stats;
    renderUsers(); renderAdmin(); updateHeaderKpis(); syncMarkers();
    scheduleRouteReload(450);
  });

  // Admins only: full GPS positions of all agents
  state.socket.on('track:broadcast', (payload) => {
    state.stats = payload.stats || state.stats;
    state.users = payload.users || state.users;
    renderUsers(); renderAdmin(); updateHeaderKpis(); syncMarkers();
    scheduleRouteReload(350);
  });

  // Agent: own GPS data only
  state.socket.on('track:self', (payload) => {
    if (!payload.user) return;
    state.stats   = payload.stats || state.stats;
    state.profile = payload.user;
    updateTelemetry(payload.user);
    updateHeaderKpis();
    const idx = state.users.findIndex(u => u.id === payload.user.id);
    if (idx !== -1) state.users[idx] = { ...state.users[idx], ...payload.user };
    syncMarkers();
    scheduleRouteReload(250);
  });

  state.socket.on('ops:refresh', () => {
    refreshAdmin().catch(() => {});
    refreshThreads().catch(() => {});
  });

  state.socket.on('route:cleared', (payload = {}) => {
    const affected = payload.userId;
    if (!affected || affected === state.profile?.id || affected === state.selectedRouteUserId) {
      clearRouteVisual();
      if (affected === state.profile?.id) state.myHistory = [];
      showToast('Trajet effacé.', 'info');
    }
  });

  state.socket.on('message:new', async (payload) => {
    state.stats = payload.stats || state.stats;
    const msg = payload.message;
    const key = await syncAfterMessage(msg);
    if (msg?.severity === 'critical' && msg?.fromUserId !== state.profile?.id) {
      triggerCriticalVisual(`${msg.fromFullName || msg.fromUser?.fullName || 'Superviseur'} : ${String(msg.body || 'Alerte critique').slice(0, 120)}`);
    }
    if (msg?.fromUserId !== state.profile?.id) {
      showToast(`${msg.fromFullName || msg.fromUser?.fullName || 'Message reçu'} : ${String(msg.body || '').slice(0,40)}`, msg.severity === 'critical' ? 'error' : 'info');
    }
    if (key && state.activeThread === key) el.messageList.scrollTop = el.messageList.scrollHeight;
  });

  state.socket.on('alert:critical', (payload) => {
    triggerCriticalVisual(`${payload.sourceUser?.fullName || 'Superviseur'} : ${payload.body || 'Alerte critique reçue.'}`);
    showToast(payload.body || 'Alerte critique reçue.', 'error');
    refreshAdmin().catch(() => {});
    refreshThreads().catch(() => {});
  });
}

// ─── GPS Tracking ──────────────────────────────────────────────────────────

function emitTrack(position, source = 'gps', meta = {}) {
  if (!state.socket || !state.profile) return;
  if (source !== 'demo' && state.demoActive) return;
  const lat      = position.coords ? position.coords.latitude  : position.lat;
  const lng      = position.coords ? position.coords.longitude : position.lng;
  const accuracy = position.coords ? position.coords.accuracy  : position.accuracy;
  const speed    = position.coords ? position.coords.speed     : position.speed;
  const heading  = position.coords ? position.coords.heading   : position.heading;
  const battery  = position.battery ?? null;

  // Keep the visible trajectory complete during live/demo playback. For matched
  // routes we already draw provider geometry, but demo/current GPS points still
  // reinforce continuity and prevent a chopped visual route.
  if (!state.routeMatched && !(source === 'demo' && state.demoVisual?.active)) {
    appendRoutePoint({ lat, lng, accuracy, speed, heading, capturedAt: new Date().toISOString() }, { source });
  }

  if (state.selfMarker) state.selfMarker.setLatLng([lat, lng]);
  else if (Number.isFinite(lat) && Number.isFinite(lng)) {
    updateMarker({ ...state.profile, live: { ...(state.profile.live || {}), lat, lng } }, true);
  }
  if (source !== 'demo' && state.followMe && state.map && !state.userMovedMap) {
    state.map.panTo([lat, lng], { animate: state.enhancedMotion });
  }
  state.socket.emit('track:update', { lat, lng, accuracy, speed, heading, battery, status: state.currentStatus, source, ...meta });
  scheduleRouteReload(source === 'demo' ? 150 : 250);
}

function stopDemo(options = {}) {
  if (state.demoTimer) {
    clearInterval(state.demoTimer);
    state.demoTimer = null;
  }
  if (!options.keepVisual) {
    state.demoActive = false;
    if (state.demoVisual) state.demoVisual.active = false;
  }
}
async function runDemoRoute() {
  stopDemo();
  try {
    const data = await request('/api/demo/route');
    const playback = Array.isArray(data.route?.playback) ? data.route.playback : [];
    // Normalize the demo geometry without the currently displayed trip terminals.
    // Otherwise a previous GPS trip can be prepended before the demo starts and
    // the playback looks random instead of following only the selected street path.
    const plannedSegments = normalizeContinuousRouteSegments(
      Array.isArray(data.route?.segments) ? data.route.segments : [],
      { injectTripTerminals: false }
    );
    if (!playback.length || !plannedSegments.length) throw new Error('Simulation GPS indisponible.');

    // Demo mode must be isolated from real browser GPS. The watch is stopped and
    // emitTrack ignores non-demo points until the demo is completed. This is the
    // production fix for false diagonals between a real position and the demo road.
    stopTracking();
    state.demoActive = true;

    state.routeSource = data.route?.source || 'local-demo';
    state.routeMatched = Boolean(data.route?.matched && data.route?.source !== 'local-demo');
    const demoDeparture = playback[0] || plannedSegments.flat()[0] || null;
    const demoArrival = playback[playback.length - 1] || plannedSegments.flat().slice(-1)[0] || null;
    const demoTrip = {
      id: `demo-${Date.now()}`,
      status: 'active',
      startedAt: new Date().toISOString(),
      endedAt: null,
      departure: demoDeparture,
      arrival: null,
      source: 'demo'
    };
    state.demoVisual = {
      active: true,
      fullSegments: plannedSegments,
      played: demoDeparture ? [{ lat: demoDeparture.lat, lng: demoDeparture.lng, capturedAt: demoDeparture.capturedAt || new Date().toISOString() }] : [],
      playback,
      departure: demoDeparture,
      arrival: demoArrival,
      trip: demoTrip
    };
    state.routeSegments = state.demoVisual.played.length ? [state.demoVisual.played] : [];
    state.currentTrip = demoTrip;
    state.routeLockedDeparture = demoDeparture;
    state.routeLockedTripId = demoTrip.id;
    state.userMovedMap = false;
    state.routeFitSignature = '';
    state.autoFitNextRoute = true;
    state.currentStatus = 'active';
    drawRoute();

    let index = 0;
    emitTrack(playback[0], 'demo', { demoStart: true, demoRunId: demoTrip.id });
    index = 1;
    state.demoTimer = setInterval(() => {
      const point = playback[index];
      if (!point) return;
      const isLast = index >= playback.length - 1;
      state.demoVisual.played.push({ lat: point.lat, lng: point.lng, capturedAt: new Date().toISOString() });
      state.routeSegments = [state.demoVisual.played];
      drawRoute();
      emitTrack(point, 'demo', { demoRunId: demoTrip.id, demoEnd: isLast });
      index += 1;
      if (isLast) {
        state.currentStatus = 'pause';
        stopDemo({ keepVisual: true });
        state.demoActive = false;
        state.currentTrip = {
          ...demoTrip,
          status: 'completed',
          endedAt: new Date().toISOString(),
          arrival: demoArrival
        };
        state.demoVisual.active = false;
        state.demoVisual.trip = state.currentTrip;
        state.routeSegments = state.demoVisual.fullSegments;
        drawRoute();
        showToast('Démo GPS terminée : trajet complet conservé. GPS réel en pause.', 'success');
      }
    }, 1700);
    showToast('Démo GPS lancée en trajet local isolé et stable.', 'success');
  } catch (error) {
    state.demoActive = false;
    showToast(error.message || 'Mode démo indisponible.', 'error');
  }
}

function startTracking() {
  if (state.demoActive) return;
  stopTracking();
  if (!navigator.geolocation) { showToast('GPS non disponible. Utilisez le mode démo.', 'error'); return; }
  navigator.getBattery?.().then(b => { state.batteryReader = () => Math.round((b.level || 0) * 100); }).catch(() => { state.batteryReader = () => null; });
  state.watchId = navigator.geolocation.watchPosition(
    pos => emitTrack({ coords: pos.coords, battery: state.batteryReader ? state.batteryReader() : null }, 'gps'),
    err => showToast(`GPS : ${err.message}`, 'error'),
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 1500 }
  );
}
function stopTracking() { if (state.watchId !== null) { navigator.geolocation.clearWatch(state.watchId); state.watchId = null; } }


function flattenRouteSegments(segments = []) {
  return (Array.isArray(segments) ? segments : [])
    .flatMap((segment) => Array.isArray(segment) ? segment : [])
    .map((point) => ({
      lat: Number(point.lat),
      lng: Number(point.lng),
      accuracy: Number.isFinite(Number(point.accuracy)) ? Number(point.accuracy) : null,
      speed: Number.isFinite(Number(point.speed)) ? Number(point.speed) : null,
      heading: Number.isFinite(Number(point.heading)) ? Number(point.heading) : null,
      battery: Number.isFinite(Number(point.battery)) ? Number(point.battery) : null,
      capturedAt: point.capturedAt || point.updatedAt || null,
      source: point.source || null,
      status: point.status || null
    }))
    .filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng));
}

function routeDistanceMeters(points = []) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) total += haversineMeters(points[i - 1], points[i]);
  return total;
}

function csvValue(value) {
  if (value === null || typeof value === 'undefined') return '';
  const text = String(value).replace(/\r?\n/g, ' ');
  return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function buildRouteExportCsv(report) {
  const lines = [
    ['Rapport de trajet - Digital Impact V4.5'],
    ['Utilisateur', report.userFullName],
    ['Identifiant', report.username],
    ['Profil', report.userRole],
    ['Type de trajet', report.tripLabel],
    ['Source du tracé', report.sourceLabel],
    ['Date export', report.exportedAt],
    ['Départ', report.startedAt || 'Non disponible'],
    ['Arrivée', report.endedAt || 'Trajet en cours / non clôturé'],
    ['Nombre de points', report.points.length],
    ['Distance estimée', `${Math.round(report.distanceMeters)} m`],
    [],
    ['N°', 'Horodatage', 'Latitude', 'Longitude', 'Précision (m)', 'Vitesse (km/h)', 'Cap', 'Batterie (%)', 'Source', 'Statut']
  ];

  report.points.forEach((point, index) => {
    lines.push([
      index + 1,
      point.capturedAt || '',
      Number(point.lat).toFixed(6),
      Number(point.lng).toFixed(6),
      point.accuracy ?? '',
      Number.isFinite(point.speed) ? (Number(point.speed) * 3.6).toFixed(1) : '',
      point.heading ?? '',
      point.battery ?? '',
      point.source || report.routeSource || '',
      point.status || ''
    ]);
  });

  return `\ufeff${lines.map((line) => line.map(csvValue).join(';')).join('\r\n')}\r\n`;
}

function downloadTextFile(filename, content, type = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function buildCurrentRouteExport() {
  const isAdminTarget = Boolean(state.profile?.isAdmin && state.selectedRouteUserId && state.selectedRouteUserId !== state.profile?.id);
  const targetUser = isAdminTarget
    ? state.users.find((user) => user.id === state.selectedRouteUserId)
    : state.profile;
  const endpoint = isAdminTarget ? `/api/admin/route/${encodeURIComponent(state.selectedRouteUserId)}` : '/api/me/route';

  let apiRoute = null;
  try {
    apiRoute = await request(endpoint);
  } catch (error) {
    console.warn('Export trajet: route API indisponible, utilisation du trajet visible.', error);
  }

  const apiSegments = Array.isArray(apiRoute?.route?.segments) ? apiRoute.route.segments : [];
  const visibleSegments = state.demoVisual?.active
    ? [state.demoVisual.played || []]
    : (Array.isArray(state.routeSegments) ? state.routeSegments : []);
  const historySegments = state.myHistory?.length ? [state.myHistory] : [];
  const points = flattenRouteSegments(apiSegments).length
    ? flattenRouteSegments(apiSegments)
    : (flattenRouteSegments(visibleSegments).length ? flattenRouteSegments(visibleSegments) : flattenRouteSegments(historySegments));

  const trip = apiRoute?.trip || state.currentTrip || {};
  const route = apiRoute?.route || {};
  return {
    userFullName: targetUser?.fullName || state.profile?.fullName || 'Utilisateur',
    username: targetUser?.username || state.profile?.username || 'utilisateur',
    userRole: targetUser?.role || state.profile?.role || '',
    tripLabel: trip.source === 'demo' || state.demoVisual ? 'Démo GPS' : 'GPS terrain',
    sourceLabel: route.matched || String(route.source || state.routeSource || '').includes('osrm')
      ? 'Routage OSRM sur carte réelle'
      : 'Trajet GPS enregistré',
    routeSource: route.source || state.routeSource || '',
    startedAt: trip.startedAt || points[0]?.capturedAt || '',
    endedAt: trip.endedAt || points[points.length - 1]?.capturedAt || '',
    exportedAt: new Date().toLocaleString('fr-FR'),
    distanceMeters: routeDistanceMeters(points),
    points
  };
}

async function exportMyRoute() {
  try {
    showToast('Préparation du fichier trajet...', 'info');
    const report = await buildCurrentRouteExport();
    if (!report.points.length) {
      return showToast('Aucun trajet à exporter. Lancez la Démo GPS ou attendez le premier point GPS.', 'error');
    }
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const safeUser = String(report.username || 'utilisateur').replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'utilisateur';
    const filename = `${safeUser}-rapport-trajet-${stamp}.csv`;
    downloadTextFile(filename, buildRouteExportCsv(report), 'text/csv;charset=utf-8');
    showToast(`Export téléchargé : ${report.points.length} points, ${Math.round(report.distanceMeters)} m.`, 'success');
  } catch (error) {
    showToast(error.message || 'Export du trajet impossible.', 'error');
  }
}

async function exportAdminFile(path, filename) {
  const res = await fetch(path, { headers: authHeaders() });
  if (res.status === 401) { showToast('Session expirée.', 'error'); return; }
  if (!res.ok) throw new Error('Export impossible.');
  const blob = await res.blob();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob); link.download = filename;
  link.click(); URL.revokeObjectURL(link.href);
}

// ─── Messaging actions ─────────────────────────────────────────────────────

async function sendCurrentMessage(severity = 'normal') {
  if (state.sendingMessage) return;
  const body = el.messageInput.value.trim();
  if (!body)               return showToast('Saisissez un message.', 'error');
  if (!state.activeThread) return showToast('Sélectionnez une conversation.', 'error');

  state.sendingMessage = true;
  el.sendMessageBtn.disabled = true;
  el.sendCriticalMessageBtn.disabled = true;

  let response;
  try {
  if (state.activeThread === 'all-agents' || state.activeThread === 'all-admins') {
    if (!state.profile?.isAdmin) return showToast('Seul le superviseur peut diffuser.', 'error');
    response = await request('/api/messages/group', { method:'POST', body: JSON.stringify({ channel: state.activeThread, body, severity }) });
  } else {
    const peerId = state.activeThread.replace('direct:', '');
    response = await request('/api/messages/direct', { method:'POST', body: JSON.stringify({ toUserId: peerId, body, severity }) });
  }
  if (response?.message) await syncAfterMessage(response.message);
  el.messageInput.value = '';
  showToast('Message envoyé.', 'success');
  } finally {
    state.sendingMessage = false;
    el.sendMessageBtn.disabled = false;
    el.sendCriticalMessageBtn.disabled = !state.profile?.isAdmin;
  }
}

function stopMessagePolling() {
  if (state.messageSyncTimer) {
    clearInterval(state.messageSyncTimer);
    state.messageSyncTimer = null;
  }
}

function startMessagePolling() {
  stopMessagePolling();
  state.messageSyncTimer = setInterval(async () => {
    if (!state.token || document.hidden) return;
    try {
      if (state.activeThread) await activateThread(state.activeThread, false);
      else await refreshThreads();
    } catch {
      // Socket.IO is primary. Polling is only a silent fallback.
    }
  }, 2000);
}

// ─── Session lifecycle ─────────────────────────────────────────────────────

async function loadBootstrap() {
  try {
    const data = await request('/api/bootstrap');
    el.loginHint.textContent        = data.loginHint;
    el.defaultAdminLabel.textContent= data.defaultAdminUsername;
    setServerOnline(true);
  } catch { setServerOnline(false); }
}

async function restoreSession() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    if (parsed.expiresAt && Date.now() > parsed.expiresAt) { clearSession(); return; }
    state.token           = parsed.token;
    state.sessionExpiresAt= parsed.expiresAt;
    await refreshMe();
    setUiForApp(); initMap(); requestAnimationFrame(() => state.map.invalidateSize());
    connectSocket(); startTracking(); startSessionCheck(); startMessagePolling();
  } catch { clearSession(); state.token = null; }
}

async function login(username, password) {
  const data = await request('/api/auth/login', { method:'POST', body: JSON.stringify({ username, password }) });
  state.token            = data.token;
  state.sessionExpiresAt = data.expiresAt;
  persistSession();
  await refreshMe();
  setUiForApp(); initMap(); requestAnimationFrame(() => state.map.invalidateSize());
  connectSocket(); startTracking(); startSessionCheck(); startMessagePolling();
  showToast('Connexion réussie.', 'success');
  if (state.profile?.mustChangePassword) {
    showToast('Changement de mot de passe requis.', 'info');
  }
}

async function logout(forced = false) {
  stopTracking(); stopDemo();
  if (state.sessionCheckTimer) { clearInterval(state.sessionCheckTimer); state.sessionCheckTimer = null; }
  stopMessagePolling();
  if (state.socket) state.socket.disconnect();
  if (!forced && state.token) {
    try { await request('/api/auth/logout', { method:'POST' }); } catch {}
  }
  Object.assign(state, {
    token: null, profile: null, users: [], myHistory: [], stats: null,
    routeSegments: [], routePoints: [], lastRoutePoint: null, threads: [], messagesByThread: {}, activeThread: null,
    sessionExpiresAt: null, alertLastSentAt: 0, sendingMessage: false, security: null, routeRefreshTimer: null, routeMessage: '', routeSource: 'raw', routeMatched: false, currentTrip: null, autoFitNextRoute: false, routeLockedDeparture: null, routeLockedTripId: null, demoVisual: null, demoActive: false
  });
  clearSession();
  el.loginForm.reset();
  setUiForLogin();
}

async function refreshMe() {
  const data = await request('/api/me');
  applyProfile(data.profile);
  state.users     = data.users     || [];
  state.myHistory = data.myHistory || [];
  if (state.selectedRouteUserId === state.profile?.id) state.selectedRouteUserId = null;
  state.stats     = data.stats     || null;
  state.threads   = data.threads   || [];
  state.security  = data.security  || null;
  if (data.sessionExpiresAt) state.sessionExpiresAt = data.sessionExpiresAt;
  if (!state.demoActive) rebuildRouteFromHistory(state.myHistory);
  await loadDisplayedRoute();
  renderHistory(); renderUsers(); renderAdmin(); renderThreads(); renderSecurity();
  updateHeaderKpis();
  if (state.map) syncMarkers();
  updateTelemetry(data.profile);
  if (!state.activeThread && state.threads[0]) await activateThread(state.threads[0].key, false);
}

async function refreshAdmin() {
  if (!state.profile?.isAdmin) return;
  const data = await request('/api/admin/overview');
  state.stats      = data.stats;
  state.users      = data.users;
  state.adminEvents= data.events || [];
  renderUsers(); renderAdmin(); updateHeaderKpis(); syncMarkers();
}

async function refreshThreads() {
  const data = await request('/api/messages/threads');
  state.threads = data.threads || [];
  renderThreads();
}

function keyForMessage(msg) {
  if (!msg) return null;
  return msg.recipientType === 'direct'
    ? `direct:${msg.fromUserId === state.profile?.id ? msg.toUserId : msg.fromUserId}`
    : msg.recipientType;
}

function upsertRealtimeMessage(msg) {
  const key = keyForMessage(msg);
  if (!key) return null;
  const normalized = {
    ...msg,
    fromFullName: msg.fromFullName || msg.fromUser?.fullName || 'Utilisateur',
    mine: msg.fromUserId === state.profile?.id
  };
  if (!state.messagesByThread[key]) state.messagesByThread[key] = [];
  const list = state.messagesByThread[key];
  const index = list.findIndex(item => item.id === normalized.id);
  if (index === -1) list.push(normalized);
  else list[index] = { ...list[index], ...normalized };
  if (!state.activeThread) state.activeThread = key;
  return key;
}

async function syncAfterMessage(msg) {
  const key = upsertRealtimeMessage(msg);
  await refreshThreads();
  if (key && state.activeThread === key) {
    await activateThread(key, true);
  } else {
    renderThreads();
  }
  return key;
}

async function activateThread(key, doScroll = true) {
  state.activeThread = key;
  const data = await request(`/api/messages/thread/${encodeURIComponent(key)}`);
  state.messagesByThread[key] = data.messages || [];
  state.threads = data.threads || state.threads;
  renderThreads(); renderMessages();
  if (doScroll) el.messageList.scrollTop = el.messageList.scrollHeight;
}

// ─── UI event wiring ────────────────────────────────────────────────────────

function wireUi() {

  // Login
  el.loginForm.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = el.loginForm.querySelector('button[type="submit"]');
    const originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Connexion…';
    try {
      await login(el.usernameInput.value, el.passwordInput.value);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  });

  // Password show/hide toggle
  const togglePwdBtn = document.getElementById('togglePassword');
  if (togglePwdBtn) {
    togglePwdBtn.addEventListener('click', () => {
      const isHidden = el.passwordInput.type === 'password';
      el.passwordInput.type = isHidden ? 'text' : 'password';
      togglePwdBtn.textContent = isHidden ? '🙈' : '👁';
    });
  }

  // Toggles
  el.followToggle.addEventListener('change', () => { state.followMe = el.followToggle.checked; });
  el.motionToggle.addEventListener('change', () => {
    state.enhancedMotion = el.motionToggle.checked;
    document.body.classList.toggle('reduce-motion', !state.enhancedMotion);
  });

  // Status buttons
  el.activeBtn.addEventListener('click', () => {
    state.currentStatus = 'active';
    el.statusValue.textContent = fmtStatus('active');
    if (!state.demoActive && state.watchId === null) startTracking();
    if (state.profile?.live?.lat != null && !state.demoActive) emitTrack(state.profile.live, 'gps');
    showToast('Statut : Actif', 'success');
  });
  el.pauseBtn.addEventListener('click', () => {
    state.currentStatus = 'pause';
    el.statusValue.textContent = fmtStatus('pause');
    if (state.profile?.live?.lat != null && !state.demoActive) emitTrack(state.profile.live, 'gps');
    stopTracking();
    showToast('Statut : Pause - arrivée enregistrée', 'info');
  });

  // Alert button with cooldown anti-spam (60s)
  el.alertBtn.addEventListener('click', async () => {
    const now = Date.now();
    if (now - state.alertLastSentAt < 60000) {
      const remaining = Math.ceil((60000 - (now - state.alertLastSentAt)) / 1000);
      return showToast(`Alerte déjà envoyée. Attendez ${remaining}s.`, 'error');
    }
    state.currentStatus = 'alert';
    state.alertLastSentAt = now;
    el.statusValue.textContent = fmtStatus('alert');
    showToast('Statut : Alerte envoyée.', 'error');
    try {
      await request('/api/messages/critical-alert', {
        method: 'POST',
        body: JSON.stringify({ body: `Alerte critique signalée par ${state.profile.fullName}.` })
      });
    } catch (e) { showToast(e.message, 'error'); }
  });

  // Map controls
  el.recenterBtn.addEventListener('click', () => {
    const me = state.users.find(u => u.id === state.profile?.id);
    if (me?.live?.lat && me?.live?.lng) { state.userMovedMap = false; state.map.setView([me.live.lat, me.live.lng], 16, { animate: true }); }
  });
  el.demoBtn.addEventListener('click', runDemoRoute);
  el.clearRouteBtn?.addEventListener('click', () => clearRoute().catch(e => showToast(e.message, 'error')));
  el.exportRouteBtn.addEventListener('click', () => exportMyRoute());
  el.logoutBtn.addEventListener('click', () => logout(false));

  el.selfPasswordForm?.addEventListener('submit', async e => {
    e.preventDefault();
    const currentPassword = el.currentPasswordInput.value.trim();
    const newPassword = el.newPasswordInput.value.trim();
    const confirmPassword = el.confirmPasswordInput.value.trim();
    if (!currentPassword || !newPassword || !confirmPassword) {
      return showToast('Complétez les trois champs de mot de passe.', 'error');
    }
    if (newPassword !== confirmPassword) {
      return showToast('La confirmation du mot de passe ne correspond pas.', 'error');
    }
    try {
      await request('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword })
      });
      el.selfPasswordForm.reset();
      await refreshMe();
      showToast('Mot de passe mis à jour.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Create agent form
  el.createAgentForm?.addEventListener('submit', async e => {
    e.preventDefault();
    const payload = {
      fullName:    el.agentFullNameInput.value.trim(),
      username:    el.agentUsernameInput.value.trim(),
      password:    el.agentPasswordInput.value.trim(),
      role:        el.agentRoleInput.value.trim()   || 'Agent terrain',
      deviceLabel: el.agentDeviceInput.value.trim() || 'Terminal mobile',
      isAdmin:     el.agentAdminInput.checked
    };
    if (!payload.fullName || !payload.username || !payload.password) {
      return showToast("Complétez le nom, l'identifiant et le mot de passe.", 'error');
    }
    try {
      await request('/api/admin/users', { method:'POST', body: JSON.stringify(payload) });
      el.createAgentForm.reset();
      await refreshAdmin(); await refreshThreads();
      showToast(`Compte créé pour ${payload.fullName}.`, 'success');
    } catch (err) { showToast(err.message, 'error'); }
  });

  // Admin controls
  el.refreshAdminBtn?.addEventListener('click', () => refreshAdmin().catch(e => showToast(e.message,'error')));
  el.exportUsersBtn?.addEventListener('click',  () => exportAdminFile('/api/admin/export/users','agents-export.json').catch(e => showToast(e.message,'error')));
  el.exportHistoryBtn?.addEventListener('click',() => exportAdminFile('/api/admin/export/history.csv','tracking-history.csv').catch(e => showToast(e.message,'error')));

  el.broadcastBtn?.addEventListener('click', async () => {
    const body = el.broadcastInput.value.trim();
    if (!body) return showToast('Saisissez un message à diffuser.', 'error');
    try {
      const response = await request('/api/messages/group', { method:'POST', body: JSON.stringify({ channel: el.broadcastChannelInput.value, body }) });
      if (response?.message) await syncAfterMessage(response.message);
      el.broadcastInput.value = '';
      showToast('Diffusion envoyée.', 'success');
    } catch (e) { showToast(e.message,'error'); }
  });

  el.broadcastCriticalBtn?.addEventListener('click', async () => {
    const body = el.broadcastInput.value.trim() || 'Diffusion critique.';
    try {
      const response = await request('/api/messages/group', { method:'POST', body: JSON.stringify({ channel: el.broadcastChannelInput.value, body, severity: 'critical' }) });
      if (response?.message) await syncAfterMessage(response.message);
      el.broadcastInput.value = '';
      showToast('Diffusion critique envoyée.', 'success');
    } catch (e) { showToast(e.message,'error'); }
  });

  el.criticalAlertBtn?.addEventListener('click', async () => {
    try {
      const body = 'Alerte critique déclenchée par le superviseur. Consultez immédiatement la conversation.';
      const response = await request('/api/messages/critical-alert', { method:'POST', body: JSON.stringify({ body }) });
      if (response?.message) await syncAfterMessage(response.message);
      showToast('Alerte critique envoyée.', 'success');
    } catch (e) { showToast(e.message,'error'); }
  });

  // Admin user editor (event delegation)
  el.adminUserEditor?.addEventListener('click', async e => {
    const t = e.target.closest('[data-status],[data-user-id],[data-toggle],[data-reset-id],[data-save-id],[data-delete-id],[data-chat-id]');
    if (!t) return;
    const status  = t.dataset.status;
    const userId  = t.dataset.userId;
    const toggle  = t.dataset.toggle;
    const resetId = t.dataset.resetId;
    const saveId  = t.dataset.saveId;
    const deleteId= t.dataset.deleteId;
    const chatId  = t.dataset.chatId;
    try {
      if (chatId)    { await activateThread(`direct:${chatId}`); return; }
      if (status && userId)  await request(`/api/admin/users/${userId}`,  { method:'PATCH', body: JSON.stringify({ status }) });
      else if (toggle && userId) await request(`/api/admin/users/${userId}`, { method:'PATCH', body: JSON.stringify({ active: toggle === 'enable' }) });
      else if (resetId) {
        const input = el.adminUserEditor.querySelector(`[data-password-input="${resetId}"]`);
        const pwd   = input?.value.trim();
        if (!pwd) return showToast('Saisissez un nouveau mot de passe.', 'error');
        await request(`/api/admin/users/${resetId}`, { method:'PATCH', body: JSON.stringify({ password: pwd }) });
        input.value = '';
        showToast('Mot de passe modifié.', 'success');
        return;
      }
      else if (saveId) {
        const fullName    = el.adminUserEditor.querySelector(`[data-edit-fullname="${saveId}"]`)?.value?.trim() || '';
        const role        = el.adminUserEditor.querySelector(`[data-edit-role="${saveId}"]`)?.value?.trim()     || '';
        const deviceLabel = el.adminUserEditor.querySelector(`[data-edit-device="${saveId}"]`)?.value?.trim()   || '';
        if (!fullName) return showToast('Le nom complet est requis.', 'error');
        await request(`/api/admin/users/${saveId}`, { method:'PATCH', body: JSON.stringify({ fullName, role, deviceLabel }) });
      }
      else if (deleteId) {
        const targetUser = state.users.find(u => u.id === deleteId);
        if (!window.confirm(`Supprimer définitivement le compte de ${targetUser?.fullName || 'cet agent'} ?`)) return;
        await request(`/api/admin/users/${deleteId}`, { method:'DELETE' });
      }
      await refreshAdmin(); await refreshThreads();
      showToast('Mise à jour effectuée.', 'success');
    } catch (err) { showToast(err.message, 'error'); }
  });

  // Message form
  el.messageForm.addEventListener('submit', async e => {
    e.preventDefault();
    try { await sendCurrentMessage('normal'); } catch (e) { showToast(e.message, 'error'); }
  });

  el.sendCriticalMessageBtn.addEventListener('click', async () => {
    try { await sendCurrentMessage('critical'); } catch (e) { showToast(e.message, 'error'); }
  });

  // Ctrl+Enter to send message
  el.messageInput.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      sendCurrentMessage('normal').catch(err => showToast(err.message, 'error'));
    }
  });
}

// ─── Animated background ───────────────────────────────────────────────────

function initBackground() {
  const canvas = $('starfield');
  const ctx    = canvas.getContext('2d');
  const stars  = [];
  const resize = () => { canvas.width = innerWidth; canvas.height = innerHeight; };
  const reset  = s => { s.x = Math.random()*canvas.width; s.y = Math.random()*canvas.height; s.z = Math.random()*.6+.2; s.r = Math.random()*1.5+.3; };
  resize(); window.addEventListener('resize', resize);
  for (let i = 0; i < 80; i++) { const s = {}; reset(s); stars.push(s); }
  const tick = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    stars.forEach(s => {
      s.y += .07 * s.z;
      if (s.y > canvas.height + 6) reset(s);
      ctx.beginPath();
      ctx.fillStyle = `rgba(255,255,255,${.3+s.z*.38})`;
      ctx.arc(s.x, s.y, s.r, 0, Math.PI*2); ctx.fill();
    });
    requestAnimationFrame(tick);
  };
  tick();
  document.addEventListener('pointermove', e => {
    document.documentElement.style.setProperty('--mx', `${((e.clientX/innerWidth)-.5)*5}deg`);
    document.documentElement.style.setProperty('--my', `${((e.clientY/innerHeight)-.5)*-4}deg`);
  });
}

// ─── Boot ──────────────────────────────────────────────────────────────────

wireUi();
loadBootstrap().catch(() => {});
restoreSession().catch(() => {});
initBackground();
