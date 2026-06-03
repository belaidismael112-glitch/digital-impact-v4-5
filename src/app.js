const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const { createConfig } = require('./config');
const {
  nowIso,
  helmetMiddleware,
  createIpDosGuard,
  createLoginGuard,
  hashPassword,
  verifyPassword,
  validatePassword,
  generateStrongPassword
} = require('./security');
const { createStore } = require('./store');
const { analyzeTrackPoint, haversineMeters } = require('./tracking');
const { matchSegmentsWithOsrm, buildDemoMatchedRoute } = require('./osrm');

async function createDigitalImpactApp({ rootDir = path.resolve(__dirname, '..'), envOverrides = null } = {}) {
  const envRestore = applyEnvOverrides(envOverrides);
  const config = createConfig({ rootDir });
  const store = await createStore({ config, dbFile: config.dbFile });
  const loginGuard = createLoginGuard({
    windowMs: config.loginWindowMs,
    maxFails: config.loginMaxFails
  });
  const ipDosGuard = createIpDosGuard({
    windowMs: config.ipRateWindowMs,
    max: config.ipRateMax
  });

  const startup = {
    setupMode: config.hasConfiguredAdminPassword ? 'configured' : 'generated',
    generatedAdminPassword: null,
    bootstrapAdminUsername: config.adminUsername
  };

  const socketToSession = new Map();
  const userToSockets = new Map();
  let io;

  function sanitizeText(value, max = 120, fallback = '') {
    const text = String(value ?? '').trim().replace(/\s+/g, ' ');
    return text ? text.slice(0, max) : fallback;
  }

  function sanitizeUsername(value) {
    return String(value ?? '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9._-]/g, '')
      .slice(0, 30);
  }

  function sanitizeStatus(value) {
    return ['active', 'pause', 'alert'].includes(value) ? value : 'active';
  }

  function ensureNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function sanitizeTelemetryNumber(value, min = -Infinity, max = Infinity) {
    const number = ensureNumber(value);
    return number !== null && number >= min && number <= max ? number : null;
  }

  function sanitizeSource(value) {
    const source = String(value ?? '').trim().toLowerCase();
    return ['gps', 'demo', 'osrm-demo', 'history'].includes(source) ? source : 'gps';
  }

  function isValidLat(value) {
    return Number.isFinite(value) && value >= -90 && value <= 90;
  }

  function isValidLng(value) {
    return Number.isFinite(value) && value >= -180 && value <= 180;
  }

  function uid(size = 12) {
    return crypto.randomBytes(size).toString('hex');
  }

  function getUserById(id) {
    return store.db.users.find((user) => user.id === id) || null;
  }

  function getUserByUsername(username) {
    const normalized = sanitizeUsername(username);
    return store.db.users.find((user) => user.username === normalized) || null;
  }

  function serializeUser(user) {
    if (!user) return null;
    return {
      id: user.id,
      fullName: user.fullName,
      username: user.username,
      role: user.role,
      deviceLabel: user.deviceLabel,
      isAdmin: Boolean(user.isAdmin),
      status: user.status,
      active: Boolean(user.active),
      lastSeenAt: user.lastSeenAt,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt || null,
      passwordChangedAt: user.passwordChangedAt || null,
      mustChangePassword: Boolean(user.mustChangePassword),
      live: {
        lat: user.live?.lat ?? null,
        lng: user.live?.lng ?? null,
        accuracy: user.live?.accuracy ?? null,
        speed: user.live?.speed ?? null,
        heading: user.live?.heading ?? null,
        battery: user.live?.battery ?? null,
        source: user.live?.source || 'gps',
        updatedAt: user.live?.updatedAt || null
      }
    };
  }

  function serializeUserPresence(user) {
    const serialized = serializeUser(user);
    if (!serialized) return null;
    return {
      ...serialized,
      live: {
        lat: null,
        lng: null,
        accuracy: null,
        speed: null,
        heading: null,
        battery: null,
        source: null,
        updatedAt: serialized.live.updatedAt
      }
    };
  }

  function createUser({ fullName, username, password, role, deviceLabel, isAdmin = false, mustChangePassword = false }) {
    const cleanUsername = sanitizeUsername(username);
    if (!cleanUsername) throw new Error('Identifiant invalide.');
    if (getUserByUsername(cleanUsername)) throw new Error('Cet identifiant existe déjà.');

    const passwordError = validatePassword(password, { isAdmin });
    if (passwordError) throw new Error(passwordError);

    const user = {
      id: uid(8),
      fullName: sanitizeText(fullName, 60, 'Agent'),
      username: cleanUsername,
      passwordHash: hashPassword(password),
      role: sanitizeText(role, 40, 'Agent terrain'),
      deviceLabel: sanitizeText(deviceLabel, 40, 'Terminal mobile'),
      isAdmin: Boolean(isAdmin),
      active: true,
      status: 'active',
      createdAt: nowIso(),
      lastSeenAt: null,
      lastLoginAt: null,
      passwordChangedAt: mustChangePassword ? null : nowIso(),
      mustChangePassword: Boolean(mustChangePassword),
      live: {
        lat: null,
        lng: null,
        accuracy: null,
        speed: null,
        heading: null,
        battery: null,
        source: 'gps',
        updatedAt: null
      }
    };

    store.db.users.push(user);
    store.writeDbNow();
    store.pushEvent('user', `Compte créé pour ${user.fullName}`, {
      username: user.username,
      isAdmin: user.isAdmin
    });
    return user;
  }

  function ensureAdminUser() {
    const admins = store.db.users.filter((user) => user.isAdmin);
    const bootstrapAdmin = admins.find((user) => user.username === config.adminUsername) || admins[0] || null;

    if (!bootstrapAdmin) {
      const initialPassword = config.hasConfiguredAdminPassword ? config.adminPassword : generateStrongPassword(18);
      const mustChangePassword = !config.hasConfiguredAdminPassword;
      const user = createUser({
        fullName: config.adminFullName,
        username: config.adminUsername,
        password: initialPassword,
        role: config.adminRole,
        deviceLabel: 'Poste de supervision',
        isAdmin: true,
        mustChangePassword
      });
      startup.generatedAdminPassword = mustChangePassword ? initialPassword : null;
      startup.setupMode = mustChangePassword ? 'generated' : 'configured';
      store.db.settings.security.bootstrapAdmin = {
        username: user.username,
        mode: startup.setupMode,
        createdAt: nowIso()
      };
      store.writeDbNow();
      return user;
    }

    if (config.forceBootstrapAdminSync && config.hasConfiguredAdminPassword && bootstrapAdmin.username === config.adminUsername) {
      bootstrapAdmin.passwordHash = hashPassword(config.adminPassword);
      bootstrapAdmin.passwordChangedAt = nowIso();
      bootstrapAdmin.mustChangePassword = false;
      startup.generatedAdminPassword = null;
      startup.setupMode = 'configured';
      store.db.settings.security.bootstrapAdmin = {
        username: bootstrapAdmin.username,
        mode: 'configured',
        forcedSyncAt: nowIso()
      };
      store.writeDbNow();
      return bootstrapAdmin;
    }

    if (!config.hasConfiguredAdminPassword && bootstrapAdmin.mustChangePassword) {
      const rotatedPassword = generateStrongPassword(18);
      bootstrapAdmin.passwordHash = hashPassword(rotatedPassword);
      bootstrapAdmin.passwordChangedAt = null;
      bootstrapAdmin.mustChangePassword = true;
      startup.generatedAdminPassword = rotatedPassword;
      startup.setupMode = 'generated';
      store.db.settings.security.bootstrapAdmin = {
        username: bootstrapAdmin.username,
        mode: 'generated',
        rotatedAt: nowIso()
      };
      store.writeDbNow();
      return bootstrapAdmin;
    }

    startup.setupMode = bootstrapAdmin.mustChangePassword ? 'generated' : (config.hasConfiguredAdminPassword ? 'configured' : 'manual');
    store.db.settings.security.bootstrapAdmin = {
      username: bootstrapAdmin.username,
      mode: startup.setupMode,
      updatedAt: nowIso()
    };
    store.writeDbNow();
    return bootstrapAdmin;
  }


  function ensureDefaultAgentUser() {
    const username = sanitizeUsername(config.defaultAgentUsername || 'user');
    const password = String(config.defaultAgentPassword || 'User12345!');
    if (!username || username === config.adminUsername) return null;

    let agent = getUserByUsername(username);
    if (!agent) {
      try {
        agent = createUser({
          fullName: config.defaultAgentFullName || 'Utilisateur agent',
          username,
          password,
          role: config.defaultAgentRole || 'Agent terrain',
          deviceLabel: config.defaultAgentDevice || 'Terminal mobile',
          isAdmin: false,
          mustChangePassword: false
        });
        store.db.settings.security.bootstrapAgent = {
          username: agent.username,
          mode: 'created',
          createdAt: nowIso()
        };
        store.writeDbNow();
        return agent;
      } catch (error) {
        store.pushEvent('security', `Bootstrap agent impossible: ${error.message}`, { username });
        return null;
      }
    }

    agent.fullName = sanitizeText(agent.fullName || config.defaultAgentFullName, 60, config.defaultAgentFullName || 'Utilisateur agent');
    agent.role = sanitizeText(agent.role || config.defaultAgentRole, 40, config.defaultAgentRole || 'Agent terrain');
    agent.deviceLabel = sanitizeText(agent.deviceLabel || config.defaultAgentDevice, 40, config.defaultAgentDevice || 'Terminal mobile');
    agent.isAdmin = false;
    agent.active = true;
    agent.status = agent.status === 'alert' ? 'active' : sanitizeStatus(agent.status || 'active');

    if (config.forceBootstrapAgentSync) {
      agent.passwordHash = hashPassword(password);
      agent.passwordChangedAt = nowIso();
      agent.mustChangePassword = false;
    }

    store.db.settings.security.bootstrapAgent = {
      username: agent.username,
      mode: config.forceBootstrapAgentSync ? 'synced' : 'existing',
      updatedAt: nowIso()
    };
    store.writeDbNow();
    return agent;
  }


  ensureAdminUser();
  ensureDefaultAgentUser();
  await store.waitForPendingWrites();

  function createSession(user) {
    const token = uid(24);
    const now = nowIso();
    const session = {
      token,
      userId: user.id,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: Date.now() + config.sessionTtlMs
    };

    store.db.sessions[token] = session;
    user.lastLoginAt = now;
    user.lastSeenAt = now;
    store.writeDbNow();
    return session;
  }

  function getSession(token) {
    if (!token) return null;
    const session = store.db.sessions[token];
    if (!session) return null;
    if (session.expiresAt && Date.now() > session.expiresAt) {
      delete store.db.sessions[token];
      store.writeDb();
      return null;
    }

    const user = getUserById(session.userId);
    if (!user || !user.active) return null;

    session.lastSeenAt = nowIso();
    user.lastSeenAt = session.lastSeenAt;
    store.writeDb();
    return { token, session, user };
  }

  function activeUserIds() {
    return new Set(
      [...userToSockets.entries()]
        .filter(([, sockets]) => sockets.size > 0)
        .map(([userId]) => userId)
    );
  }

  function publicUsersSnapshot() {
    const online = activeUserIds();
    return store.db.users
      .filter((user) => user.active)
      .map((user) => ({ ...serializeUser(user), online: online.has(user.id) }));
  }

  function publicUsersPresenceOnly() {
    const online = activeUserIds();
    return store.db.users
      .filter((user) => user.active)
      .map((user) => ({ ...serializeUserPresence(user), online: online.has(user.id) }));
  }

  function userHistory(userId, limit = 100) {
    return store.db.history.filter((entry) => entry.userId === userId).slice(-limit);
  }

  function currentRouteHistory(userId, limit = 150) {
    const trip = activeTripForUser(userId) || latestTripForUser(userId);
    if (trip?.id) {
      return store.db.history
        .filter((entry) => entry.userId === userId && entry.tripId === trip.id)
        .slice(-limit);
    }
    return userHistory(userId, limit);
  }

  function allTripSessions() {
    if (!Array.isArray(store.db.tripSessions)) store.db.tripSessions = [];
    return store.db.tripSessions;
  }

  function activeTripForUser(userId) {
    return allTripSessions().find((trip) => trip.userId === userId && trip.status === 'active') || null;
  }

  function latestTripForUser(userId) {
    return [...allTripSessions()].reverse().find((trip) => trip.userId === userId) || null;
  }

  function startTripForUser(user, firstPoint, source = 'gps') {
    const trip = {
      id: uid(8),
      userId: user.id,
      username: user.username,
      fullName: user.fullName,
      source,
      status: 'active',
      startedAt: firstPoint.capturedAt,
      endedAt: null,
      departure: { lat: firstPoint.lat, lng: firstPoint.lng, accuracy: firstPoint.accuracy, capturedAt: firstPoint.capturedAt },
      arrival: null,
      pointsCount: 0,
      ignoredPoints: 0,
      distanceMeters: 0,
      averageSpeedKmh: 0,
      gpsQuality: 100,
      lastPointAt: firstPoint.capturedAt,
      closeReason: null
    };
    allTripSessions().push(trip);
    store.pushEvent('tracking', `Départ trajet pour ${user.fullName}`, { username: user.username, tripId: trip.id });
    return trip;
  }

  function updateTripWithPoint(trip, entry, previousEntry) {
    if (!trip || !entry) return;
    const previousInTrip = previousEntry && previousEntry.tripId === trip.id ? previousEntry : null;
    if (previousInTrip) trip.distanceMeters += haversineMeters(previousInTrip, entry);
    trip.pointsCount += 1;
    trip.lastPointAt = entry.capturedAt;
    const durationSeconds = Math.max(1, (new Date(trip.lastPointAt) - new Date(trip.startedAt)) / 1000);
    trip.averageSpeedKmh = Number(((trip.distanceMeters / durationSeconds) * 3.6).toFixed(1));
    const total = trip.pointsCount + (trip.ignoredPoints || 0);
    trip.gpsQuality = total ? Math.round((trip.pointsCount / total) * 100) : 100;
  }

  function markIgnoredPoint(userId) {
    const trip = activeTripForUser(userId);
    if (trip) {
      trip.ignoredPoints = (trip.ignoredPoints || 0) + 1;
      const total = (trip.pointsCount || 0) + trip.ignoredPoints;
      trip.gpsQuality = total ? Math.round(((trip.pointsCount || 0) / total) * 100) : 100;
    }
  }

  function closeTripForUser(user, reason = 'pause') {
    const trip = activeTripForUser(user.id);
    if (!trip) return null;
    const last = [...store.db.history].reverse().find((entry) => entry.userId === user.id && entry.tripId === trip.id);
    trip.status = reason === 'logout' ? 'completed' : reason;
    trip.endedAt = last?.capturedAt || nowIso();
    trip.arrival = last ? { lat: last.lat, lng: last.lng, accuracy: last.accuracy, capturedAt: last.capturedAt } : trip.departure;
    trip.closeReason = reason;
    store.pushEvent('tracking', `Arrivée trajet pour ${user.fullName}`, { username: user.username, tripId: trip.id, reason });
    return trip;
  }

  function resetDemoDataForUser(user) {
    // A demo run must be isolated. Old demo trips/history are not operational
    // evidence; keeping them lets the map connect a new D to old points and
    // creates the false long diagonals seen in testing.
    const demoTripIds = new Set(allTripSessions()
      .filter((trip) => trip.userId === user.id && trip.source === 'demo')
      .map((trip) => trip.id));
    store.db.history = store.db.history.filter((entry) => !(entry.userId === user.id && (entry.source === 'demo' || demoTripIds.has(entry.tripId))));
    store.db.tripSessions = allTripSessions().filter((trip) => !(trip.userId === user.id && trip.source === 'demo'));
  }


  function clearRouteDataForUser(user, clearedBy = user) {
    const beforeHistory = store.db.history.length;
    const beforeTrips = allTripSessions().length;
    store.db.history = store.db.history.filter((entry) => entry.userId !== user.id);
    store.db.tripSessions = allTripSessions().filter((trip) => trip.userId !== user.id);
    const removedHistory = beforeHistory - store.db.history.length;
    const removedTrips = beforeTrips - store.db.tripSessions.length;
    store.pushEvent('tracking', `Trajet effacé pour ${user.fullName}`, {
      username: user.username,
      clearedBy: clearedBy.username,
      removedHistory,
      removedTrips
    });
    store.pruneDb();
    store.writeDb();
    const stats = statsSnapshot();
    io.to(`user:${user.id}`).emit('route:cleared', { userId: user.id, stats });
    io.to('admins').emit('route:cleared', { userId: user.id, users: publicUsersSnapshot(), stats });
    broadcastPresence();
    return { removedHistory, removedTrips, stats };
  }

  function routeMetaForTrip(trip) {
    if (!trip) return null;
    return {
      id: trip.id, status: trip.status, source: trip.source || 'gps', startedAt: trip.startedAt, endedAt: trip.endedAt,
      departure: trip.departure, arrival: trip.arrival, pointsCount: trip.pointsCount || 0,
      ignoredPoints: trip.ignoredPoints || 0, distanceMeters: Math.round(trip.distanceMeters || 0),
      averageSpeedKmh: Number(trip.averageSpeedKmh || 0), gpsQuality: trip.gpsQuality ?? 100,
      closeReason: trip.closeReason || null
    };
  }

  function enforceRouteTerminals(segments, tripMeta) {
    const clean = (Array.isArray(segments) ? segments : [])
      .map((segment) => (Array.isArray(segment) ? segment : [])
        .map((p) => ({ lat: Number(p.lat), lng: Number(p.lng), capturedAt: p.capturedAt || null }))
        .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)))
      .filter((segment) => segment.length);
    if (!clean.length || !tripMeta?.departure) return clean;
    const firstSegment = clean[0];
    const lastSegment = clean[clean.length - 1];
    const first = firstSegment[0];
    const dep = tripMeta.departure;
    if (haversineMeters(first, dep) > 3) firstSegment.unshift({ lat: dep.lat, lng: dep.lng, capturedAt: dep.capturedAt || tripMeta.startedAt || null });
    if (tripMeta.arrival && tripMeta.status && tripMeta.status !== 'active') {
      const arr = tripMeta.arrival;
      const last = lastSegment[lastSegment.length - 1];
      if (haversineMeters(last, arr) > 3) lastSegment.push({ lat: arr.lat, lng: arr.lng, capturedAt: arr.capturedAt || tripMeta.endedAt || null });
    }
    return clean;
  }

  async function buildRoutePayloadForUser(user) {
    const trip = activeTripForUser(user.id) || latestTripForUser(user.id);
    const history = trip
      ? store.db.history.filter((entry) => entry.userId === user.id && entry.tripId === trip.id).slice(-800)
      : userHistory(user.id, 300);
    const tripMeta = routeMetaForTrip(trip);

    // Demo GPS is deterministic and isolated. Admin and agent must see only
    // the points played in the current demo session: D -> current position while
    // active, then D -> A after completion. Do not call ORS/OSRM for demo and
    // do not replace current progress with old history or future geometry.
    if (tripMeta?.source === 'demo') {
      const demoHistory = history
        .filter((entry) => entry.source === 'demo')
        .sort((a, b) => new Date(a.capturedAt || 0) - new Date(b.capturedAt || 0))
        .map((entry) => ({ lat: entry.lat, lng: entry.lng, capturedAt: entry.capturedAt }));
      const fallbackDemo = demoHistory.length ? [demoHistory] : (await buildDemoMatchedRoute({ demoRequireRealRouter: false })).segments;
      const closed = tripMeta.status && tripMeta.status !== 'active';
      return {
        ok: true,
        user: serializeUser(user),
        historyCount: history.length,
        trip: tripMeta,
        route: {
          source: closed ? 'local-demo-completed' : 'local-demo-progress',
          segments: enforceRouteTerminals(fallbackDemo, tripMeta),
          waypoints: [],
          matched: false,
          fallback: false,
          message: closed
            ? 'Démo GPS terminée: trajet complet D -> A, sans routage externe.'
            : 'Démo GPS active: trajet affiché uniquement de D vers la position courante.'
        }
      };
    }

    // Active real trips must be operationally stable: D is the first saved point
    // and the path is the real received GPS trail. Routing providers are only
    // used after the trip is completed, when D/A are known and stable.
    if (tripMeta?.status === 'active') {
      const rawSegment = history.map((p) => ({ lat: p.lat, lng: p.lng, capturedAt: p.capturedAt }));
      return {
        ok: true,
        user: serializeUser(user),
        historyCount: history.length,
        trip: tripMeta,
        route: {
          source: 'raw-active',
          segments: enforceRouteTerminals([rawSegment], tripMeta),
          waypoints: [],
          matched: false,
          fallback: true,
          message: 'Trajet actif affiche en GPS brut pour garantir D fixe et ligne continue.'
        }
      };
    }

    const matched = await matchSegmentsWithOsrm(history, config);
    const safeSegments = enforceRouteTerminals(matched.segments, tripMeta);
    return {
      ok: true,
      user: serializeUser(user),
      historyCount: history.length,
      trip: tripMeta,
      route: {
        source: matched.source,
        segments: safeSegments,
        waypoints: matched.waypoints || [],
        matched: ['osrm','ors'].includes(matched.source),
        fallback: !['osrm','ors'].includes(matched.source),
        message: matched.message || null
      }
    };
  }


  function interpolatePointOnLeg(start, end, ratio) {
    const t = Math.min(1, Math.max(0, Number(ratio) || 0));
    return {
      lat: Number(start.lat) + (Number(end.lat) - Number(start.lat)) * t,
      lng: Number(start.lng) + (Number(end.lng) - Number(start.lng)) * t
    };
  }

  function bearingDegrees(start, end) {
    const lat1 = Number(start.lat) * Math.PI / 180;
    const lat2 = Number(end.lat) * Math.PI / 180;
    const dLng = (Number(end.lng) - Number(start.lng)) * Math.PI / 180;
    const y = Math.sin(dLng) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }

  function samplePlaybackPoints(segments) {
    const flat = (segments || [])
      .flatMap((segment) => Array.isArray(segment) ? segment : [])
      .map((point) => ({ lat: ensureNumber(point.lat), lng: ensureNumber(point.lng) }))
      .filter((point) => isValidLat(point.lat) && isValidLng(point.lng));
    if (flat.length <= 2) return flat.map((point) => ({ ...point, accuracy: 4, speed: 0.8, heading: 0, battery: 78 }));

    // Playback must advance along the route by distance, not by array index.
    // This keeps the demo vehicle on the drawn road path with a regular cadence
    // even if future route geometry has unevenly spaced points around corners.
    const totalLength = flat.reduce((sum, point, index) => index ? sum + haversineMeters(flat[index - 1], point) : 0, 0);
    const spacingMeters = Math.max(4, Math.min(9, totalLength / 145));
    const sampled = [flat[0]];
    let distanceTarget = spacingMeters;
    let walked = 0;

    for (let index = 1; index < flat.length; index += 1) {
      const start = flat[index - 1];
      const end = flat[index];
      const leg = haversineMeters(start, end);
      if (!Number.isFinite(leg) || leg <= 0) continue;
      while (walked + leg >= distanceTarget) {
        const ratio = (distanceTarget - walked) / leg;
        sampled.push(interpolatePointOnLeg(start, end, ratio));
        distanceTarget += spacingMeters;
      }
      walked += leg;
    }

    const last = flat[flat.length - 1];
    const tail = sampled[sampled.length - 1];
    if (!tail || haversineMeters(tail, last) > 1) sampled.push(last);

    return sampled.map((point, index, arr) => ({
      lat: point.lat,
      lng: point.lng,
      accuracy: 4,
      speed: index === 0 ? 0.8 : 3.2,
      heading: index < arr.length - 1 ? bearingDegrees(point, arr[index + 1]) : (index > 0 ? bearingDegrees(arr[index - 1], point) : 0),
      battery: 78
    }));
  }

  function statsSnapshot() {
    const online = activeUserIds();
    return {
      totalUsers: store.db.users.filter((user) => user.active).length,
      onlineUsers: online.size,
      adminUsers: store.db.users.filter((user) => user.isAdmin && user.active).length,
      historyPoints: store.db.history.length,
      alertUsers: store.db.users.filter((user) => user.status === 'alert' && user.active).length,
      latestEvent: store.db.events[store.db.events.length - 1] || null,
      unreadMessages: store.db.messages.filter((message) => !message.readAt).length,
      setupMode: startup.setupMode
    };
  }

  function csvForHistory(entries) {
    const columns = ['id', 'userId', 'username', 'fullName', 'lat', 'lng', 'accuracy', 'speed', 'heading', 'battery', 'source', 'status', 'capturedAt', 'tripId'];
    const escape = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
    return [
      columns.join(','),
      ...entries.map((row) => columns.map((key) => escape(row[key])).join(','))
    ].join('\n');
  }

  function serializeMessage(message, viewerId) {
    const fromUser = getUserById(message.fromUserId);
    return {
      id: message.id,
      kind: message.kind,
      severity: message.severity,
      fromUserId: message.fromUserId,
      fromFullName: fromUser?.fullName || message.fromFullName || 'Utilisateur',
      fromIsAdmin: Boolean(fromUser?.isAdmin),
      toUserId: message.toUserId,
      recipientType: message.recipientType,
      body: message.body,
      createdAt: message.createdAt,
      readAt: message.readAt || null,
      mine: message.fromUserId === viewerId
    };
  }

  function threadForUser(viewer) {
    const relevant = store.db.messages.filter((message) => {
      if (message.recipientType === 'all-agents') return true;
      if (message.recipientType === 'all-admins') return viewer.isAdmin;
      return message.fromUserId === viewer.id || message.toUserId === viewer.id;
    });

    const threads = new Map();
    relevant.forEach((message) => {
      let key = message.recipientType;
      let peerId = null;
      let label = message.recipientType === 'all-agents'
        ? 'Diffusion générale aux agents'
        : message.recipientType === 'all-admins'
          ? 'Canal superviseurs'
          : 'Conversation directe';

      if (message.recipientType === 'direct') {
        peerId = message.fromUserId === viewer.id ? message.toUserId : message.fromUserId;
        const peer = getUserById(peerId);
        key = `direct:${peerId}`;
        label = peer ? peer.fullName : 'Utilisateur';
      }

      const current = threads.get(key) || {
        key,
        peerId,
        label,
        lastMessageAt: message.createdAt,
        unread: 0,
        lastBody: message.body,
        kind: message.kind
      };

      if (new Date(message.createdAt) >= new Date(current.lastMessageAt || 0)) {
        current.lastMessageAt = message.createdAt;
        current.lastBody = message.body;
        current.kind = message.kind;
      }
      if (message.toUserId === viewer.id && !message.readAt) current.unread += 1;
      threads.set(key, current);
    });

    const bootstrapPeers = viewer.isAdmin
      ? store.db.users.filter((user) => !user.isAdmin && user.active && user.id !== viewer.id)
      : store.db.users.filter((user) => user.isAdmin && user.active && user.id !== viewer.id);

    bootstrapPeers.forEach((peer) => {
      const key = `direct:${peer.id}`;
      if (!threads.has(key)) {
        threads.set(key, {
          key,
          peerId: peer.id,
          label: peer.fullName,
          lastMessageAt: null,
          unread: 0,
          lastBody: 'Aucun message',
          kind: 'direct'
        });
      }
    });

    return [...threads.values()].sort((left, right) => new Date(right.lastMessageAt || 0) - new Date(left.lastMessageAt || 0));
  }

  function messagesForThread(viewer, threadKey, limit = 120) {
    let items = [];
    if (threadKey === 'all-agents') {
      items = store.db.messages.filter((message) => message.recipientType === 'all-agents');
    } else if (threadKey === 'all-admins') {
      if (!viewer.isAdmin) return [];
      items = store.db.messages.filter((message) => message.recipientType === 'all-admins');
    } else if (threadKey.startsWith('direct:')) {
      const peerId = threadKey.split(':')[1];
      items = store.db.messages.filter((message) => message.recipientType === 'direct'
        && ((message.fromUserId === viewer.id && message.toUserId === peerId)
          || (message.fromUserId === peerId && message.toUserId === viewer.id)));
    }

    items = items.slice(-limit);
    let changed = false;
    items.forEach((message) => {
      if (message.toUserId === viewer.id && !message.readAt) {
        message.readAt = nowIso();
        changed = true;
      }
    });
    if (changed) store.writeDb();
    return items.map((message) => serializeMessage(message, viewer.id));
  }

  function createMessage({ fromUser, toUserId = null, recipientType = 'direct', body, kind = 'direct', severity = 'normal' }) {
    const text = sanitizeText(body, 500, '');
    if (!text) throw new Error('Message vide.');

    const message = {
      id: uid(8),
      fromUserId: fromUser.id,
      toUserId,
      recipientType,
      body: text,
      kind,
      severity,
      createdAt: nowIso(),
      readAt: null
    };

    store.db.messages.push(message);
    store.pruneDb();
    store.writeDb();
    return message;
  }

  function criticalPayload(sourceUser, body, target = 'admins') {
    return {
      id: uid(8),
      sourceUser: serializeUser(sourceUser),
      body,
      target,
      createdAt: nowIso()
    };
  }

  function emitCriticalAlert(sourceUser, body, target = 'admins', toUserId = null) {
    const payload = criticalPayload(sourceUser, body, target);
    if (target === 'direct' && toUserId) {
      io.to(`user:${toUserId}`).emit('alert:critical', payload);
      io.to(`user:${sourceUser.id}`).emit('alert:critical', { ...payload, target: 'confirmation' });
      return;
    }
    if (target === 'agents') {
      io.to('agents').emit('alert:critical', payload);
      io.to('admins').emit('alert:critical', { ...payload, target: 'confirmation' });
      return;
    }
    if (target === 'all') {
      io.emit('alert:critical', payload);
      return;
    }
    io.to('admins').emit('alert:critical', payload);
  }

  function emitMessage(message) {
    const fromUser = getUserById(message.fromUserId);
    const payload = {
      message: {
        ...serializeMessage(message, null),
        fromUser: fromUser ? serializeUser(fromUser) : null,
        toUser: message.toUserId ? serializeUser(getUserById(message.toUserId)) : null
      },
      stats: statsSnapshot()
    };

    if (message.recipientType === 'direct') {
      io.to(`user:${message.fromUserId}`).emit('message:new', payload);
      io.to(`user:${message.toUserId}`).emit('message:new', payload);
      if (message.severity === 'critical') emitCriticalAlert(fromUser, message.body, 'direct', message.toUserId);
    } else if (message.recipientType === 'all-agents') {
      io.to('admins').emit('message:new', payload);
      io.to('agents').emit('message:new', payload);
      if (message.severity === 'critical') emitCriticalAlert(fromUser, message.body, 'agents');
    } else if (message.recipientType === 'all-admins') {
      io.to('admins').emit('message:new', payload);
      if (message.severity === 'critical') emitCriticalAlert(fromUser, message.body, 'admins');
    }
  }

  function addUserSocket(userId, socketId) {
    if (!userToSockets.has(userId)) userToSockets.set(userId, new Set());
    userToSockets.get(userId).add(socketId);
  }

  function removeUserSocket(userId, socketId) {
    const sockets = userToSockets.get(userId);
    if (!sockets) return;
    sockets.delete(socketId);
    if (sockets.size === 0) userToSockets.delete(userId);
  }

  function broadcastPresence() {
    const stats = statsSnapshot();
    io.to('admins').emit('presence:update', { users: publicUsersSnapshot(), stats });

    const presenceOnly = publicUsersPresenceOnly();
    const adminIds = new Set(store.db.users.filter((user) => user.isAdmin).map((user) => user.id));
    for (const [userId, sockets] of userToSockets.entries()) {
      if (sockets.size > 0 && !adminIds.has(userId)) {
        io.to(`user:${userId}`).emit('presence:update', { users: presenceOnly, stats });
      }
    }
  }

  function authMiddleware(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    const auth = token ? getSession(token) : null;
    if (!auth) {
      return res.status(401).json({ ok: false, message: 'Session expirée ou invalide. Veuillez vous reconnecter.' });
    }
    req.auth = auth;
    return next();
  }

  function adminMiddleware(req, res, next) {
    authMiddleware(req, res, () => {
      if (!req.auth.user.isAdmin) {
        return res.status(403).json({ ok: false, message: 'Accès administrateur requis.' });
      }
      return next();
    });
  }

  function originGuardMiddleware(req, res, next) {
    const origin = req.headers.origin;
    const referer = req.headers.referer;
    if (origin && !config.isAllowedOrigin(origin)) {
      return res.status(403).json({ ok: false, message: 'Origine non autorisée.' });
    }
    if (referer) {
      try {
        const refererOrigin = new URL(referer).origin;
        if (!config.isAllowedOrigin(refererOrigin)) {
          return res.status(403).json({ ok: false, message: 'Référent non autorisé.' });
        }
      } catch {
        return res.status(400).json({ ok: false, message: 'Référent invalide.' });
      }
    }
    return next();
  }

  const app = express();
  const server = http.createServer(app);
  io = new Server(server, {
    cors: {
      origin(origin, callback) {
        if (config.isAllowedOrigin(origin)) return callback(null, true);
        return callback(new Error('Origine non autorisée'));
      },
      methods: ['GET', 'POST', 'PATCH', 'DELETE']
    }
  });

  app.set('trust proxy', config.trustProxy ? 1 : false);
  app.disable('x-powered-by');
  app.use(helmetMiddleware());
  app.use(express.json({ limit: '512kb' }));
  app.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(ipDosGuard);
  app.use('/api', originGuardMiddleware);
  app.use(express.static(config.publicDir));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      app: config.appName,
      timestamp: nowIso(),
      stats: statsSnapshot(),
      accessMode: config.allowLanOrigins ? 'lan' : 'local-only',
      storage: config.dbDriver
    });
  });

  app.get('/api/bootstrap', (_req, res) => {
    res.json({
      ok: true,
      appName: config.appName,
      defaultAdminUsername: config.adminUsername,
      setupMode: startup.setupMode,
      loginHint: startup.generatedAdminPassword
        ? 'Mot de passe temporaire admin affiché dans la console du serveur. Changez-le dès la première connexion.'
        : 'Chaque agent utilise son identifiant et son mot de passe.'
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const username = sanitizeUsername(req.body?.username);
    const password = String(req.body?.password || '');

    const guard = loginGuard.check(username);
    if (guard.blocked) {
      return res.status(429).json({
        ok: false,
        message: `Compte verrouillé après trop d'échecs. Réessayez dans ${guard.waitMin} minute(s).`
      });
    }

    const user = getUserByUsername(username);
    if (!user || !user.active || !verifyPassword(password, user.passwordHash)) {
      const entry = loginGuard.recordFail(username);
      const failsLeft = Math.max(0, config.loginMaxFails - entry.fails);
      const hint = failsLeft > 0 && failsLeft <= 3
        ? ` (${failsLeft} tentative${failsLeft > 1 ? 's' : ''} restante${failsLeft > 1 ? 's' : ''})`
        : '';
      return res.status(401).json({ ok: false, message: `Identifiant ou mot de passe invalide.${hint}` });
    }

    loginGuard.reset(username);
    const session = createSession(user);
    store.pushEvent('session', `${user.fullName} a ouvert une session`, {
      username: user.username,
      isAdmin: user.isAdmin
    });

    return res.json({
      ok: true,
      token: session.token,
      expiresAt: session.expiresAt,
      profile: serializeUser(user),
      stats: statsSnapshot()
    });
  });

  app.post('/api/auth/change-password', authMiddleware, (req, res) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');

    if (!verifyPassword(currentPassword, req.auth.user.passwordHash)) {
      return res.status(400).json({ ok: false, message: 'Mot de passe actuel incorrect.' });
    }
    if (currentPassword === newPassword) {
      return res.status(400).json({ ok: false, message: 'Le nouveau mot de passe doit être différent de l\'ancien.' });
    }

    const passwordError = validatePassword(newPassword, { isAdmin: req.auth.user.isAdmin });
    if (passwordError) return res.status(400).json({ ok: false, message: passwordError });

    req.auth.user.passwordHash = hashPassword(newPassword);
    req.auth.user.passwordChangedAt = nowIso();
    req.auth.user.mustChangePassword = false;
    store.writeDbNow();
    store.pushEvent('security', `Mot de passe modifié pour ${req.auth.user.fullName}`, {
      username: req.auth.user.username,
      isAdmin: req.auth.user.isAdmin
    });

    return res.json({ ok: true, profile: serializeUser(req.auth.user) });
  });

  app.post('/api/auth/logout', authMiddleware, (req, res) => {
    closeTripForUser(req.auth.user, 'logout');
    delete store.db.sessions[req.auth.token];
    store.writeDbNow();
    store.pushEvent('session', `${req.auth.user.fullName} a fermé sa session`, {
      username: req.auth.user.username
    });
    return res.json({ ok: true });
  });

  app.get('/api/me', authMiddleware, (req, res) => {
    return res.json({
      ok: true,
      profile: serializeUser(req.auth.user),
      myHistory: currentRouteHistory(req.auth.user.id, 150),
      users: req.auth.user.isAdmin ? publicUsersSnapshot() : publicUsersPresenceOnly(),
      stats: statsSnapshot(),
      threads: threadForUser(req.auth.user),
      sessionExpiresAt: req.auth.session.expiresAt,
      security: {
        mustChangePassword: Boolean(req.auth.user.mustChangePassword),
        passwordMinLength: req.auth.user.isAdmin ? 10 : 8,
        setupMode: startup.setupMode
      }
    });
  });

  app.get('/api/demo/route', authMiddleware, async (_req, res) => {
    try {
      const demo = await buildDemoMatchedRoute(config);
      return res.json({
        ok: true,
        route: {
          source: demo.provider,
          matched: String(demo.provider || '').includes('osrm') || String(demo.provider || '').includes('ors'),
          fallback: Boolean(demo.fallback),
          message: demo.message || null,
          segments: demo.segments,
          playback: samplePlaybackPoints(demo.segments)
        }
      });
    } catch (error) {
      return res.status(503).json({ ok: false, message: error.message || 'Mode demo indisponible.' });
    }
  });

  app.get('/api/me/route', authMiddleware, async (req, res) => {
    return res.json(await buildRoutePayloadForUser(req.auth.user));
  });

  app.post('/api/me/route/clear', authMiddleware, (req, res) => {
    const result = clearRouteDataForUser(req.auth.user, req.auth.user);
    return res.json({ ok: true, message: 'Trajet effacé.', ...result });
  });

  app.get('/api/admin/route/:userId', adminMiddleware, async (req, res) => {
    const user = getUserById(req.params.userId);
    if (!user || !user.active) return res.status(404).json({ ok: false, message: 'Utilisateur introuvable.' });
    return res.json(await buildRoutePayloadForUser(user));
  });

  app.post('/api/admin/route/:userId/clear', adminMiddleware, (req, res) => {
    const user = getUserById(req.params.userId);
    if (!user || !user.active) return res.status(404).json({ ok: false, message: 'Utilisateur introuvable.' });
    const result = clearRouteDataForUser(user, req.auth.user);
    return res.json({ ok: true, message: 'Trajet effacé.', user: serializeUser(user), ...result });
  });

  app.get('/api/messages/threads', authMiddleware, (req, res) => {
    return res.json({ ok: true, threads: threadForUser(req.auth.user) });
  });

  app.get('/api/messages/thread/:key', authMiddleware, (req, res) => {
    return res.json({
      ok: true,
      messages: messagesForThread(req.auth.user, req.params.key, 120),
      threads: threadForUser(req.auth.user)
    });
  });

  app.post('/api/messages/direct', authMiddleware, (req, res) => {
    try {
      const toUserId = sanitizeText(req.body?.toUserId, 40, '');
      const toUser = getUserById(toUserId);
      if (!toUser || !toUser.active) {
        return res.status(404).json({ ok: false, message: 'Destinataire introuvable.' });
      }

      const message = createMessage({
        fromUser: req.auth.user,
        toUserId: toUser.id,
        recipientType: 'direct',
        body: req.body?.body,
        kind: 'direct',
        severity: req.body?.severity === 'critical' ? 'critical' : 'normal'
      });
      store.pushEvent('message', `Message direct envoyé par ${req.auth.user.fullName}`, { to: toUser.username });
      emitMessage(message);
      return res.json({ ok: true, message: serializeMessage(message, req.auth.user.id) });
    } catch (error) {
      return res.status(400).json({ ok: false, message: error.message || 'Message impossible.' });
    }
  });

  app.post('/api/messages/group', adminMiddleware, (req, res) => {
    try {
      const channel = req.body?.channel === 'all-admins' ? 'all-admins' : 'all-agents';
      const message = createMessage({
        fromUser: req.auth.user,
        recipientType: channel,
        body: req.body?.body,
        kind: 'broadcast',
        severity: req.body?.severity === 'critical' ? 'critical' : 'normal'
      });
      store.pushEvent('message', `Diffusion envoyée par ${req.auth.user.fullName}`, {
        channel,
        severity: message.severity
      });
      emitMessage(message);
      return res.json({ ok: true, message: serializeMessage(message, req.auth.user.id) });
    } catch (error) {
      return res.status(400).json({ ok: false, message: error.message || 'Diffusion impossible.' });
    }
  });

  app.post('/api/messages/critical-alert', authMiddleware, (req, res) => {
    try {
      const target = req.auth.user.isAdmin ? 'all-agents' : 'all-admins';
      const message = createMessage({
        fromUser: req.auth.user,
        recipientType: target,
        body: req.body?.body || 'Alerte critique déclenchée.',
        kind: 'alert',
        severity: 'critical'
      });
      store.pushEvent('alert', `Alerte critique émise par ${req.auth.user.fullName}`, {
        username: req.auth.user.username
      });
      emitMessage(message);
      return res.json({ ok: true, message: serializeMessage(message, req.auth.user.id) });
    } catch (error) {
      return res.status(400).json({ ok: false, message: error.message || 'Alerte impossible.' });
    }
  });

  app.get('/api/admin/overview', adminMiddleware, (_req, res) => {
    return res.json({
      ok: true,
      stats: statsSnapshot(),
      users: publicUsersSnapshot(),
      events: store.db.events.slice(-60).reverse(),
      history: store.db.history.slice(-150).reverse(),
      security: {
        setupMode: startup.setupMode,
        generatedPasswordPending: Boolean(startup.generatedAdminPassword)
      }
    });
  });

  app.post('/api/admin/users', adminMiddleware, (req, res) => {
    try {
      const user = createUser({
        fullName: req.body?.fullName,
        username: req.body?.username,
        password: req.body?.password,
        role: req.body?.role,
        deviceLabel: req.body?.deviceLabel,
        isAdmin: Boolean(req.body?.isAdmin)
      });
      io.emit('ops:refresh', { reason: 'user-created' });
      broadcastPresence();
      return res.json({ ok: true, user: serializeUser(user) });
    } catch (error) {
      return res.status(400).json({ ok: false, message: error.message || 'Création impossible.' });
    }
  });

  app.patch('/api/admin/users/:id', adminMiddleware, (req, res) => {
    const user = getUserById(req.params.id);
    if (!user) return res.status(404).json({ ok: false, message: 'Agent introuvable.' });

    if (typeof req.body?.active !== 'undefined' && !req.body.active && user.id === req.auth.user.id) {
      return res.status(400).json({ ok: false, message: 'Vous ne pouvez pas désactiver votre propre compte.' });
    }

    if (typeof req.body?.fullName !== 'undefined') user.fullName = sanitizeText(req.body.fullName, 60, user.fullName);
    if (typeof req.body?.role !== 'undefined') user.role = sanitizeText(req.body.role, 40, user.role);
    if (typeof req.body?.deviceLabel !== 'undefined') user.deviceLabel = sanitizeText(req.body.deviceLabel, 40, user.deviceLabel);
    if (typeof req.body?.status !== 'undefined') {
      const nextStatus = sanitizeStatus(req.body.status);
      if (user.status !== 'pause' && nextStatus === 'pause') closeTripForUser(user, 'admin-pause');
      user.status = nextStatus;
    }
    if (typeof req.body?.active !== 'undefined') user.active = Boolean(req.body.active);

    if (typeof req.body?.password === 'string' && req.body.password.trim()) {
      const password = req.body.password.trim();
      const passwordError = validatePassword(password, { isAdmin: user.isAdmin });
      if (passwordError) return res.status(400).json({ ok: false, message: passwordError });
      user.passwordHash = hashPassword(password);
      user.passwordChangedAt = nowIso();
      user.mustChangePassword = false;
    }

    store.writeDbNow();
    store.pushEvent('user', `Compte mis à jour pour ${user.fullName}`, { username: user.username });
    io.emit('ops:refresh', { reason: 'user-updated' });
    broadcastPresence();
    return res.json({ ok: true, user: serializeUser(user) });
  });

  app.delete('/api/admin/users/:id', adminMiddleware, (req, res) => {
    const user = getUserById(req.params.id);
    if (!user) return res.status(404).json({ ok: false, message: 'Agent introuvable.' });
    if (user.id === req.auth.user.id) {
      return res.status(400).json({ ok: false, message: 'Vous ne pouvez pas supprimer votre propre compte.' });
    }
    if (user.isAdmin && store.db.users.filter((entry) => entry.isAdmin && entry.active && entry.id !== user.id).length === 0) {
      return res.status(400).json({ ok: false, message: 'Au moins un superviseur actif doit être conservé.' });
    }

    Object.keys(store.db.sessions).forEach((token) => {
      if (store.db.sessions[token]?.userId === user.id) delete store.db.sessions[token];
    });
    userToSockets.delete(user.id);
    store.db.history = store.db.history.filter((entry) => entry.userId !== user.id);
    store.db.tripSessions = allTripSessions().filter((entry) => entry.userId !== user.id);
    store.db.messages = store.db.messages.filter((message) => message.fromUserId !== user.id && message.toUserId !== user.id);
    store.db.users = store.db.users.filter((entry) => entry.id !== user.id);
    store.writeDbNow();
    store.pushEvent('user', `Compte supprimé : ${user.fullName}`, { username: user.username });
    io.emit('ops:refresh', { reason: 'user-deleted' });
    broadcastPresence();
    return res.json({ ok: true });
  });

  app.get('/api/admin/export/users', adminMiddleware, (_req, res) => {
    const payload = store.db.users.map((user) => ({
      id: user.id,
      fullName: user.fullName,
      username: user.username,
      role: user.role,
      deviceLabel: user.deviceLabel,
      isAdmin: user.isAdmin,
      status: user.status,
      active: user.active,
      mustChangePassword: user.mustChangePassword,
      createdAt: user.createdAt,
      lastSeenAt: user.lastSeenAt,
      lastLoginAt: user.lastLoginAt,
      passwordChangedAt: user.passwordChangedAt,
      live: user.live
    }));
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="agents-export.json"');
    return res.send(JSON.stringify(payload, null, 2));
  });

  app.get('/api/admin/export/history.csv', adminMiddleware, (_req, res) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="tracking-history.csv"');
    return res.send(csvForHistory(store.db.history));
  });

  app.get('/api/admin/trips', adminMiddleware, (_req, res) => {
    return res.json({ ok: true, trips: allTripSessions().slice(-200).reverse().map(routeMetaForTrip) });
  });

  app.get('/api/me/trips', authMiddleware, (req, res) => {
    return res.json({ ok: true, trips: allTripSessions().filter((trip) => trip.userId === req.auth.user.id).slice(-50).reverse().map(routeMetaForTrip) });
  });

  io.on('connection', (socket) => {
    socket.on('auth:bind', ({ token } = {}) => {
      if (typeof token !== 'string') {
        return socket.emit('auth:error', { message: 'Token invalide.' });
      }

      const auth = getSession(token);
      if (!auth) {
        return socket.emit('auth:error', { message: 'Session expirée. Veuillez vous reconnecter.' });
      }

      socketToSession.set(socket.id, auth.token);
      addUserSocket(auth.user.id, socket.id);
      socket.join(`user:${auth.user.id}`);
      if (auth.user.isAdmin) socket.join('admins');
      else socket.join('agents');

      auth.user.lastSeenAt = nowIso();
      store.writeDb();
      broadcastPresence();
      return undefined;
    });

    socket.on('track:update', (payload = {}) => {
      const token = socketToSession.get(socket.id);
      const auth = token ? getSession(token) : null;
      if (!auth) return socket.emit('auth:error', { message: 'Session expirée.' });

      const lat = ensureNumber(payload.lat);
      const lng = ensureNumber(payload.lng);
      if (!isValidLat(lat) || !isValidLng(lng)) return undefined;

      const user = auth.user;
      const previousStatus = user.status;
      const source = sanitizeSource(payload.source);
      const isDemoSource = source === 'demo';
      const demoStart = isDemoSource && payload.demoStart === true;
      const demoEnd = isDemoSource && payload.demoEnd === true;
      const requestedStatus = sanitizeStatus(payload.status || user.status);
      // Demo GPS is a clean operational trip. Starting demo must never append to
      // an old live/history trip, otherwise the map draws a huge diagonal from
      // an earlier location to the new demo area. Previous demo points are
      // intentionally deleted before this run starts.
      if (demoStart) {
        closeTripForUser(user, 'demo-restart');
        resetDemoDataForUser(user);
      }

      const activeBeforeUpdate = activeTripForUser(user.id);
      if (!isDemoSource && activeBeforeUpdate?.source === 'demo') {
        // Browser GPS can still fire while demo is playing. Ignore it completely
        // so a real/old location cannot cut the demo trajet or move D/A.
        socket.emit('track:self', { user: serializeUser(user), stats: statsSnapshot(), ignored: 'demo-active' });
        return undefined;
      }

      user.status = demoEnd ? 'pause' : requestedStatus;
      user.live = {
        lat,
        lng,
        accuracy: sanitizeTelemetryNumber(payload.accuracy, 0, 5000),
        speed: sanitizeTelemetryNumber(payload.speed, 0, 90),
        heading: sanitizeTelemetryNumber(payload.heading, 0, 360),
        battery: sanitizeTelemetryNumber(payload.battery, 0, 100),
        source,
        updatedAt: nowIso()
      };
      user.lastSeenAt = user.live.updatedAt;

      let trip = activeTripForUser(user.id);
      if (!demoStart && previousStatus !== 'pause' && requestedStatus === 'pause' && !demoEnd) {
        closeTripForUser(user, 'pause');
        trip = null;
      }

      let previousEntry = null;
      if (!demoStart) {
        previousEntry = trip
          ? [...store.db.history].reverse().find((entry) => entry.userId === user.id && entry.tripId === trip.id) || null
          : [...store.db.history].reverse().find((entry) => entry.userId === user.id) || null;
      }
      const trackingDecision = analyzeTrackPoint(previousEntry, user.live, {
        // Demo GPS is an operational playback session. It must stay one continuous
        // trip from D to A; it must never restart D in the middle because of
        // routing geometry, ORS sampling, browser timer delay, or previous history.
        minMoveMeters: isDemoSource ? 0.05 : 1,
        maxJumpMeters: isDemoSource ? 120 : 500,
        maxAccuracyMeters: isDemoSource ? 50 : 80,
        maxSpeedMps: isDemoSource ? 250 : 55
      });
      if (isDemoSource && trip && trackingDecision.accept) {
        trackingDecision.startNewSegment = false;
        if (trackingDecision.reason === 'jump-cut') trackingDecision.reason = 'demo-continuous';
      }
      if (demoStart && trackingDecision.accept) {
        trackingDecision.startNewSegment = true;
      }

      const savePoint = (user.status !== 'pause' || demoEnd) && trackingDecision.accept;
      if (savePoint) {
        const entry = {
          id: uid(8),
          tripId: null,
          userId: user.id,
          username: user.username,
          fullName: user.fullName,
          lat,
          lng,
          accuracy: user.live.accuracy,
          speed: user.live.speed,
          heading: user.live.heading,
          battery: user.live.battery,
          source: user.live.source,
          status: user.status,
          capturedAt: user.live.updatedAt
        };
        if (!trip || trackingDecision.startNewSegment || previousStatus === 'pause') {
          if (trip && trackingDecision.startNewSegment) closeTripForUser(user, 'jump-cut');
          trip = startTripForUser(user, entry, user.live.source);
        }
        entry.tripId = trip.id;
        store.db.history.push(entry);
        updateTripWithPoint(trip, entry, previousEntry);
        if (demoEnd) {
          closeTripForUser(user, 'completed');
          user.status = 'pause';
        }
      } else if (!trackingDecision.accept) {
        markIgnoredPoint(user.id);
      }
      store.pruneDb();
      store.writeDb();

      if (user.status === 'alert' && previousStatus !== 'alert') {
        const now = Date.now();
        const lastAlert = user._lastAlertAt || 0;
        if (now - lastAlert > 60_000) {
          user._lastAlertAt = now;
          store.pushEvent('alert', `${user.fullName} est passé en alerte`, { username: user.username });
          emitCriticalAlert(user, `Alerte critique signalée par ${user.fullName}.`);
        }
      }

      const stats = statsSnapshot();
      io.to('admins').emit('track:broadcast', {
        user: serializeUser(user),
        users: publicUsersSnapshot(),
        stats
      });
      socket.emit('track:self', { user: serializeUser(user), stats });
      return undefined;
    });

    socket.on('disconnect', () => {
      const token = socketToSession.get(socket.id);
      socketToSession.delete(socket.id);
      if (token) {
        const auth = getSession(token);
        if (auth) {
          removeUserSocket(auth.user.id, socket.id);
          auth.user.lastSeenAt = nowIso();
          store.writeDb();
        }
      }
      broadcastPresence();
    });
  });

  app.get('*', (_req, res) => {
    res.sendFile(path.join(config.publicDir, 'index.html'));
  });

  store.pruneExpiredSessions();
  const sessionCleaner = setInterval(() => store.pruneExpiredSessions(), 30 * 60_000);
  sessionCleaner.unref?.();

  async function close() {
    clearInterval(sessionCleaner);
    ipDosGuard.close?.();
    loginGuard.close?.();
    await store.close();
    await new Promise((resolve) => {
      io.close(() => {
        if (server.listening) server.close(() => resolve());
        else resolve();
      });
    });
    envRestore();
  }

  return {
    app,
    server,
    io,
    config,
    store,
    startup,
    close
  };
}

function applyEnvOverrides(envOverrides) {
  if (!envOverrides || typeof envOverrides !== 'object') return () => {};
  const previous = new Map();
  for (const [key, value] of Object.entries(envOverrides)) {
    previous.set(key, process.env[key]);
    if (value === null || typeof value === 'undefined') delete process.env[key];
    else process.env[key] = String(value);
  }
  return () => {
    for (const [key, value] of previous.entries()) {
      if (typeof value === 'undefined') delete process.env[key];
      else process.env[key] = value;
    }
  };
}

module.exports = {
  createDigitalImpactApp
};
