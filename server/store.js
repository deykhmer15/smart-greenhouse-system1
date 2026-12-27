'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { hashPassword, verifyPassword } = require('./auth');

const MAX_HISTORY_POINTS = 60;
const DEFAULT_OFFLINE_TIMEOUT_MS = 15000;

/**
 * Create the greenhouse state store with optional JSON file persistence.
 * @param {{ dataDir?: string, adminUser?: string, adminPass?: string, offlineTimeoutMs?: number }} [options]
 */
function createStore(options = {}) {
  const dataDir = options.dataDir || path.join(__dirname, 'data');
  const stateFile = path.join(dataDir, 'state.json');
  const usersFile = path.join(dataDir, 'users.json');
  const offlineTimeoutMs = options.offlineTimeoutMs ?? DEFAULT_OFFLINE_TIMEOUT_MS;

  fs.mkdirSync(dataDir, { recursive: true });

  // Load or initialize users
  let users = {};
  if (fs.existsSync(usersFile)) {
    try {
      users = JSON.parse(fs.readFileSync(usersFile, 'utf8'));
    } catch {
      users = {};
    }
  }

  const defaultUser = options.adminUser || process.env.ADMIN_USER || 'admin';
  const defaultPass = options.adminPass || process.env.ADMIN_PASS || 'greenhouse123';
  if (!users[defaultUser]) {
    users[defaultUser] = {
      username: defaultUser,
      passwordHash: hashPassword(defaultPass),
      role: 'admin',
      createdAt: new Date().toISOString(),
    };
    fs.writeFileSync(usersFile, JSON.stringify(users, null, 2));
  }

  // Default telemetry and control state
  let state = {
    telemetry: {
      soilMoisture: null,
      temperature: null,
      humidity: null,
    },
    lastUpdate: null,
    controls: {
      mode: 'auto', // 'auto' | 'manual'
      pump: false,
      fan: false,
    },
    thresholds: {
      soilMoistureLow: 35, // % below which pump turns on in auto mode
      tempHigh: 30,        // °C above which fan turns on in auto mode
      humidityHigh: 85,    // % above which fan turns on in auto mode
    },
    history: [],
    deviceInfo: {
      id: 'esp32-greenhouse-01',
      ip: null,
    },
  };

  if (fs.existsSync(stateFile)) {
    try {
      const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      state = {
        ...state,
        ...saved,
        controls: { ...state.controls, ...(saved.controls || {}) },
        thresholds: { ...state.thresholds, ...(saved.thresholds || {}) },
        telemetry: { ...state.telemetry, ...(saved.telemetry || {}) },
        history: Array.isArray(saved.history) ? saved.history.slice(-MAX_HISTORY_POINTS) : [],
      };
    } catch {
      // Keep defaults if state file is corrupted
    }
  }

  function persistState() {
    try {
      fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
    } catch {
      // Ignore transient disk write errors
    }
  }

  function evaluateAutoControls() {
    if (state.controls.mode !== 'auto') return;
    const { soilMoisture, temperature, humidity } = state.telemetry;
    const { soilMoistureLow, tempHigh, humidityHigh } = state.thresholds;

    if (typeof soilMoisture === 'number') {
      state.controls.pump = soilMoisture < soilMoistureLow;
    }
    if (typeof temperature === 'number' || typeof humidity === 'number') {
      const overTemp = typeof temperature === 'number' && temperature > tempHigh;
      const overHumidity = typeof humidity === 'number' && humidity > humidityHigh;
      state.controls.fan = overTemp || overHumidity;
    }
  }

  function authenticateUser(username, password) {
    const user = users[username];
    if (!user) return null;
    if (!verifyPassword(password, user.passwordHash)) return null;
    return { username: user.username, role: user.role };
  }

  function isDeviceOnline(now = Date.now()) {
    if (!state.lastUpdate) return false;
    const lastMs = Date.parse(state.lastUpdate);
    if (Number.isNaN(lastMs)) return false;
    return now - lastMs <= offlineTimeoutMs;
  }

  function getStatusSnapshot(now = Date.now()) {
    return {
      deviceOnline: isDeviceOnline(now),
      lastUpdate: state.lastUpdate,
      telemetry: { ...state.telemetry },
      controls: { ...state.controls },
      thresholds: { ...state.thresholds },
      deviceInfo: { ...state.deviceInfo },
      history: state.history.slice(-MAX_HISTORY_POINTS),
    };
  }

  function recordTelemetry(payload, sourceIp = null) {
    const nowIso = new Date().toISOString();
    const soilMoisture = clampNumber(payload.soilMoisture, 0, 100);
    const temperature = clampNumber(payload.temperature, -40, 100);
    const humidity = clampNumber(payload.humidity, 0, 100);

    if (soilMoisture !== null) state.telemetry.soilMoisture = round1(soilMoisture);
    if (temperature !== null) state.telemetry.temperature = round1(temperature);
    if (humidity !== null) state.telemetry.humidity = round1(humidity);

    state.lastUpdate = nowIso;
    if (sourceIp) state.deviceInfo.ip = sourceIp;
    if (payload.deviceId) state.deviceInfo.id = String(payload.deviceId).slice(0, 64);

    evaluateAutoControls();

    state.history.push({
      timestamp: nowIso,
      soilMoisture: state.telemetry.soilMoisture,
      temperature: state.telemetry.temperature,
      humidity: state.telemetry.humidity,
      pump: state.controls.pump,
      fan: state.controls.fan,
    });
    if (state.history.length > MAX_HISTORY_POINTS) {
      state.history = state.history.slice(-MAX_HISTORY_POINTS);
    }

    persistState();
    return {
      mode: state.controls.mode,
      pump: state.controls.pump,
      fan: state.controls.fan,
      thresholds: { ...state.thresholds },
      serverTime: nowIso,
    };
  }

  function updateControls(updates) {
    if (updates.mode === 'auto' || updates.mode === 'manual') {
      state.controls.mode = updates.mode;
    }

    // Direct actuator toggle switches to manual mode if currently in auto
    const togglingPump = typeof updates.pump === 'boolean';
    const togglingFan = typeof updates.fan === 'boolean';
    if ((togglingPump || togglingFan) && updates.mode !== 'auto') {
      state.controls.mode = 'manual';
    }

    if (togglingPump) state.controls.pump = updates.pump;
    if (togglingFan) state.controls.fan = updates.fan;

    if (updates.thresholds && typeof updates.thresholds === 'object') {
      const { soilMoistureLow, tempHigh, humidityHigh } = updates.thresholds;
      const sm = clampNumber(soilMoistureLow, 5, 95);
      const th = clampNumber(tempHigh, 10, 60);
      const hh = clampNumber(humidityHigh, 20, 99);
      if (sm !== null) state.thresholds.soilMoistureLow = round1(sm);
      if (th !== null) state.thresholds.tempHigh = round1(th);
      if (hh !== null) state.thresholds.humidityHigh = round1(hh);
    }

    evaluateAutoControls();
    persistState();
    return getStatusSnapshot();
  }

  return {
    authenticateUser,
    getStatusSnapshot,
    recordTelemetry,
    updateControls,
  };
}

function clampNumber(val, min, max) {
  if (typeof val !== 'number' || Number.isNaN(val) || !Number.isFinite(val)) {
    return null;
  }
  return Math.min(max, Math.max(min, val));
}

function round1(val) {
  return Math.round(val * 10) / 10;
}

module.exports = {
  createStore,
};
