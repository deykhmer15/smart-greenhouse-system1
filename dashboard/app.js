'use strict';

const ARC_LENGTH = 141.37; // Half-circle arc length for r=45

const els = {
  loginView: document.getElementById('login-view'),
  dashboardView: document.getElementById('dashboard-view'),
  loginForm: document.getElementById('login-form'),
  loginError: document.getElementById('login-error'),
  usernameInput: document.getElementById('username'),
  passwordInput: document.getElementById('password'),
  logoutBtn: document.getElementById('logout-btn'),
  currentUser: document.getElementById('current-user'),
  simToggleBtn: document.getElementById('sim-toggle-btn'),

  deviceStatusPill: document.getElementById('device-status-pill'),
  deviceStatusText: document.getElementById('device-status-text'),
  lastUpdateTime: document.getElementById('last-update-time'),
  lastUpdateAgo: document.getElementById('last-update-ago'),

  moistureVal: document.getElementById('moisture-val'),
  moistureArc: document.getElementById('moisture-arc'),
  moistureBadge: document.getElementById('moisture-badge'),
  tempVal: document.getElementById('temp-val'),
  tempArc: document.getElementById('temp-arc'),
  tempBadge: document.getElementById('temp-badge'),
  humidityVal: document.getElementById('humidity-val'),
  humidityArc: document.getElementById('humidity-arc'),
  humidityBadge: document.getElementById('humidity-badge'),
  moistureMeterFill: document.getElementById('moisture-meter-fill'),
  tempMeterFill: document.getElementById('temp-meter-fill'),
  humidityMeterFill: document.getElementById('humidity-meter-fill'),
  alertsList: document.getElementById('alerts-list'),
  alertCount: document.getElementById('alert-count'),
  featureModeLabel: document.getElementById('feature-mode-label'),
  featureDeviceLabel: document.getElementById('feature-device-label'),

  threshMoistureLabel: document.getElementById('thresh-moisture-label'),
  threshTempLabel: document.getElementById('thresh-temp-label'),
  threshHumidityLabel: document.getElementById('thresh-humidity-label'),

  modePill: document.getElementById('mode-pill'),
  modeAutoBtn: document.getElementById('mode-auto-btn'),
  modeManualBtn: document.getElementById('mode-manual-btn'),
  pumpToggle: document.getElementById('pump-toggle'),
  fanToggle: document.getElementById('fan-toggle'),
  pumpStatusText: document.getElementById('pump-status-text'),
  fanStatusText: document.getElementById('fan-status-text'),

  thresholdsForm: document.getElementById('thresholds-form'),
  inputSoilLow: document.getElementById('input-soil-low'),
  inputTempHigh: document.getElementById('input-temp-high'),
  inputHumidityHigh: document.getElementById('input-humidity-high'),
  thresholdSavedMsg: document.getElementById('threshold-saved-msg'),

  historyChart: document.getElementById('history-chart'),
  chartEmpty: document.getElementById('chart-empty'),
};

let pollTimer = null;
let lastSnapshot = null;
let thresholdsInitialized = false;

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function showLogin(errorMsg = '') {
  stopPolling();
  thresholdsInitialized = false;
  els.dashboardView.classList.add('hidden');
  els.loginView.classList.remove('hidden');
  if (errorMsg) {
    els.loginError.textContent = errorMsg;
    els.loginError.classList.remove('hidden');
  } else {
    els.loginError.classList.add('hidden');
  }
}

function showDashboard(username) {
  els.currentUser.textContent = username;
  els.loginView.classList.add('hidden');
  els.dashboardView.classList.remove('hidden');
  fetchStatus();
  startPolling();
}

function startPolling() {
  stopPolling();
  pollTimer = setInterval(fetchStatus, 2500);
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

async function fetchStatus() {
  try {
    const data = await apiFetch('/api/status');
    lastSnapshot = data;
    renderStatus(data);
  } catch (err) {
    if (err.status === 401) {
      showLogin('Session expired. Please sign in again.');
    }
  }
}

function setGauge(arcEl, value, min, max) {
  if (typeof value !== 'number') {
    arcEl.style.strokeDashoffset = ARC_LENGTH;
    return;
  }
  const ratio = Math.min(1, Math.max(0, (value - min) / (max - min)));
  arcEl.style.strokeDashoffset = ARC_LENGTH * (1 - ratio);
}

function setBadge(el, text, kind) {
  el.textContent = text;
  el.className = `badge ${kind}`;
}

function formatAgo(isoString) {
  if (!isoString) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(isoString)) / 1000));
  if (diffSec < 5) return '(just now)';
  if (diffSec < 60) return `(${diffSec}s ago)`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `(${diffMin}m ago)`;
  return `(${Math.floor(diffMin / 60)}h ago)`;
}

function renderStatus(data) {
  // Connection status
  if (data.deviceOnline) {
    els.deviceStatusPill.className = 'status-pill online';
    els.deviceStatusText.textContent = 'ESP32 Online';
  } else {
    els.deviceStatusPill.className = 'status-pill offline';
    els.deviceStatusText.textContent = 'ESP32 Offline';
  }

  // Last update timestamp
  if (data.lastUpdate) {
    els.lastUpdateTime.textContent = new Date(data.lastUpdate).toLocaleTimeString();
    els.lastUpdateAgo.textContent = formatAgo(data.lastUpdate);
  } else {
    els.lastUpdateTime.textContent = 'Never';
    els.lastUpdateAgo.textContent = '';
  }

  // Simulator button
  els.simToggleBtn.textContent = data.simulatorRunning ? 'Stop ESP32 Simulator' : 'Start ESP32 Simulator';

  // Sensor readouts
  const { soilMoisture, temperature, humidity } = data.telemetry;
  const { soilMoistureLow, tempHigh, humidityHigh } = data.thresholds;

  els.moistureVal.textContent = soilMoisture ?? '--';
  setGauge(els.moistureArc, soilMoisture, 0, 100);
  if (els.moistureMeterFill) els.moistureMeterFill.style.width = `${typeof soilMoisture === 'number' ? Math.max(0, Math.min(100, soilMoisture)) : 0}%`;
  if (soilMoisture === null) {
    setBadge(els.moistureBadge, 'Waiting', 'neutral');
  } else if (soilMoisture < soilMoistureLow) {
    setBadge(els.moistureBadge, 'Dry · Needs Water', 'alert');
  } else {
    setBadge(els.moistureBadge, 'Optimal', 'good');
  }

  els.tempVal.textContent = temperature ?? '--';
  setGauge(els.tempArc, temperature, 0, 50);
  if (els.tempMeterFill) els.tempMeterFill.style.width = `${typeof temperature === 'number' ? Math.max(0, Math.min(100, temperature / 50 * 100)) : 0}%`;
  if (temperature === null) {
    setBadge(els.tempBadge, 'Waiting', 'neutral');
  } else if (temperature > tempHigh) {
    setBadge(els.tempBadge, 'Warm · Cooling', 'warn');
  } else {
    setBadge(els.tempBadge, 'Normal', 'good');
  }

  els.humidityVal.textContent = humidity ?? '--';
  setGauge(els.humidityArc, humidity, 0, 100);
  if (els.humidityMeterFill) els.humidityMeterFill.style.width = `${typeof humidity === 'number' ? Math.max(0, Math.min(100, humidity)) : 0}%`;
  if (humidity === null) {
    setBadge(els.humidityBadge, 'Waiting', 'neutral');
  } else if (humidity > humidityHigh) {
    setBadge(els.humidityBadge, 'High Humidity', 'warn');
  } else {
    setBadge(els.humidityBadge, 'Balanced', 'good');
  }

  // Threshold labels & form values
  els.threshMoistureLabel.textContent = soilMoistureLow;
  els.threshTempLabel.textContent = tempHigh;
  els.threshHumidityLabel.textContent = humidityHigh;

  if (!thresholdsInitialized) {
    els.inputSoilLow.value = soilMoistureLow;
    els.inputTempHigh.value = tempHigh;
    els.inputHumidityHigh.value = humidityHigh;
    thresholdsInitialized = true;
  }

  // Controls
  const isAuto = data.controls.mode === 'auto';
  els.modePill.textContent = isAuto ? 'AUTO MODE' : 'MANUAL MODE';
  els.modePill.className = `badge ${isAuto ? 'info' : 'warn'}`;
  els.modeAutoBtn.classList.toggle('active', isAuto);
  els.modeManualBtn.classList.toggle('active', !isAuto);

  els.pumpToggle.checked = Boolean(data.controls.pump);
  els.pumpStatusText.textContent = data.controls.pump ? 'ON · Watering active' : 'OFF · Standby';

  els.fanToggle.checked = Boolean(data.controls.fan);
  els.fanStatusText.textContent = data.controls.fan ? 'ON · Ventilation active' : 'OFF · Standby';

  if (els.featureModeLabel) els.featureModeLabel.textContent = isAuto ? 'Auto mode' : 'Manual mode';
  if (els.featureDeviceLabel) els.featureDeviceLabel.textContent = data.deviceOnline ? 'ESP32 online' : 'ESP32 offline';

  renderAlerts(data);
  renderChart(data.history || []);
}

function renderAlerts(data) {
  if (!els.alertsList || !els.alertCount) return;

  const telemetry = data.telemetry || {};
  const thresholds = data.thresholds || {};
  const alerts = [];

  if (!data.deviceOnline) {
    alerts.push({ kind: 'critical-alert', symbol: '!', message: 'ESP32 is offline or has no recent data', level: 'DEVICE' });
  }
  if (typeof telemetry.soilMoisture === 'number' && telemetry.soilMoisture < thresholds.soilMoistureLow) {
    alerts.push({ kind: 'warning-alert', symbol: '!', message: 'Soil moisture is below the pump threshold', level: 'SOIL' });
  }
  if (typeof telemetry.temperature === 'number' && telemetry.temperature > thresholds.tempHigh) {
    alerts.push({ kind: 'warning-alert', symbol: '!', message: 'Temperature is above the fan threshold', level: 'TEMP' });
  }
  if (typeof telemetry.humidity === 'number' && telemetry.humidity > thresholds.humidityHigh) {
    alerts.push({ kind: 'warning-alert', symbol: '!', message: 'Air humidity is above the fan threshold', level: 'HUMIDITY' });
  }

  if (!alerts.length) {
    alerts.push({ kind: 'good-alert', symbol: '✓', message: 'No active alerts. Conditions are within configured thresholds.', level: 'OK' });
  }

  els.alertCount.textContent = alerts.length;
  els.alertsList.innerHTML = alerts.map((alert) =>
    `<li class="alert-row ${alert.kind}"><span class="alert-symbol" aria-hidden="true">${alert.symbol}</span><span>${alert.message}</span><small>${alert.level}</small></li>`
  ).join('');
}

function renderChart(history) {
  const svg = els.historyChart;
  if (!history.length) {
    svg.innerHTML = '';
    els.chartEmpty.classList.remove('hidden');
    return;
  }
  els.chartEmpty.classList.add('hidden');

  const W = 800;
  const H = 220;
  const pad = 16;

  // Horizontal grid lines at 25%, 50%, 75%
  const grid = [0.25, 0.5, 0.75]
    .map((f) => {
      const y = pad + (H - 2 * pad) * (1 - f);
      return `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="#1f3228" stroke-width="1" />`;
    })
    .join('');

  function buildPolyline(key, min, max, color) {
    const pts = history
      .map((pt, idx) => {
        const val = pt[key];
        if (typeof val !== 'number') return null;
        const x = history.length === 1 ? W / 2 : (idx / (history.length - 1)) * (W - 2 * pad) + pad;
        const norm = Math.min(1, Math.max(0, (val - min) / (max - min)));
        const y = H - pad - norm * (H - 2 * pad);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .filter(Boolean);
    if (pts.length < 2) return '';
    return `<polyline fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${pts.join(' ')}" />`;
  }

  svg.innerHTML =
    grid +
    buildPolyline('soilMoisture', 0, 100, '#34d399') +
    buildPolyline('temperature', 0, 50, '#fbbf24') +
    buildPolyline('humidity', 0, 100, '#38bdf8');
}

async function sendControls(payload) {
  try {
    const data = await apiFetch('/api/controls', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    lastSnapshot = data;
    renderStatus(data);
  } catch (err) {
    if (err.status === 401) showLogin('Session expired. Please sign in again.');
  }
}

// Event Listeners
els.loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.loginError.classList.add('hidden');
  try {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username: els.usernameInput.value.trim(),
        password: els.passwordInput.value,
      }),
    });
    els.passwordInput.value = '';
    showDashboard(data.user.username);
  } catch (err) {
    els.loginError.textContent = err.message || 'Login failed';
    els.loginError.classList.remove('hidden');
  }
});

els.logoutBtn.addEventListener('click', async () => {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } finally {
    showLogin();
  }
});

els.modeAutoBtn.addEventListener('click', () => sendControls({ mode: 'auto' }));
els.modeManualBtn.addEventListener('click', () => sendControls({ mode: 'manual' }));
els.pumpToggle.addEventListener('change', (e) => sendControls({ pump: e.target.checked }));
els.fanToggle.addEventListener('change', (e) => sendControls({ fan: e.target.checked }));

els.thresholdsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  await sendControls({
    thresholds: {
      soilMoistureLow: Number(els.inputSoilLow.value),
      tempHigh: Number(els.inputTempHigh.value),
      humidityHigh: Number(els.inputHumidityHigh.value),
    },
  });
  els.thresholdSavedMsg.textContent = 'Saved!';
  setTimeout(() => {
    els.thresholdSavedMsg.textContent = '';
  }, 2000);
});

els.simToggleBtn.addEventListener('click', async () => {
  const enable = !(lastSnapshot && lastSnapshot.simulatorRunning);
  try {
    const data = await apiFetch('/api/simulator/toggle', {
      method: 'POST',
      body: JSON.stringify({ enabled: enable }),
    });
    lastSnapshot = data;
    renderStatus(data);
  } catch (err) {
    if (err.status === 401) showLogin('Session expired. Please sign in again.');
  }
});

// Check existing session on startup
(async function init() {
  if (window.location.protocol === 'file:') {
    showLogin('Opened as a local file. Start the server (node server/server.js) and open http://localhost:3000 instead.');
    return;
  }
  try {
    const data = await apiFetch('/api/auth/me');
    showDashboard(data.user.username);
  } catch {
    showLogin();
  }
})();
