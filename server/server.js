'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createSessionManager } = require('./auth');
const { createStore } = require('./store');

const DEFAULT_PORT = Number(process.env.PORT) || 3000;
const DEFAULT_DEVICE_KEY = process.env.DEVICE_API_KEY || 'esp32-greenhouse-key-2026';
const DASHBOARD_DIR = path.resolve(__dirname, '..', 'dashboard');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, statusCode, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(res, reqPath) {
  const cleanPath = reqPath === '/' ? '/index.html' : reqPath;
  const safePath = path.normalize(cleanPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(DASHBOARD_DIR, safePath);

  if (!fullPath.startsWith(DASHBOARD_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(fullPath, (err, content) => {
    if (err) {
      res.writeHead(err.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(err.code === 'ENOENT' ? 'Not Found' : 'Internal Server Error');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
}

/**
 * Create the HTTP server and associated store/simulator.
 */
function createAppServer(options = {}) {
  const store = createStore(options.storeOptions);
  const sessions = createSessionManager(options.sessionOptions);
  const deviceApiKey = options.deviceApiKey || DEFAULT_DEVICE_KEY;

  // Optional built-in ESP32 simulator for testing without hardware
  let simulatorTimer = null;
  let simState = {
    soilMoisture: 42.0,
    temperature: 26.4,
    humidity: 61.0,
  };

  function stepSimulator() {
    const snap = store.getStatusSnapshot();
    const { pump, fan } = snap.controls;

    // Realistic plant box physics
    simState.soilMoisture += pump ? 2.4 : -0.45 + (Math.random() - 0.5) * 0.3;
    simState.temperature += fan ? -0.35 : 0.15 + (Math.random() - 0.5) * 0.2;
    simState.humidity += (pump ? 0.6 : -0.1) + (fan ? -0.4 : 0.15) + (Math.random() - 0.5) * 0.3;

    simState.soilMoisture = Math.min(92, Math.max(12, Math.round(simState.soilMoisture * 10) / 10));
    simState.temperature = Math.min(38, Math.max(18, Math.round(simState.temperature * 10) / 10));
    simState.humidity = Math.min(95, Math.max(30, Math.round(simState.humidity * 10) / 10));

    store.recordTelemetry(
      {
        deviceId: 'esp32-simulator',
        soilMoisture: simState.soilMoisture,
        temperature: simState.temperature,
        humidity: simState.humidity,
      },
      '127.0.0.1 (sim)'
    );
  }

  function startSimulator() {
    if (simulatorTimer) return;
    stepSimulator();
    simulatorTimer = setInterval(stepSimulator, 3000);
    if (simulatorTimer.unref) simulatorTimer.unref();
  }

  function stopSimulator() {
    if (!simulatorTimer) return;
    clearInterval(simulatorTimer);
    simulatorTimer = null;
  }

  function isDeviceAuthorized(req, body = {}) {
    const headerKey = req.headers['x-device-key'];
    const urlObj = new URL(req.url, 'http://localhost');
    const queryKey = urlObj.searchParams.get('deviceKey');
    const provided = headerKey || queryKey || body.deviceKey;
    return provided === deviceApiKey;
  }

  const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url, 'http://localhost');
    const pathname = urlObj.pathname;
    const method = req.method.toUpperCase();

    try {
      // --- Authentication Routes ---
      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const username = typeof body.username === 'string' ? body.username.trim() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const user = store.authenticateUser(username, password);
        if (!user) {
          return sendJson(res, 401, { error: 'Invalid username or password' });
        }
        const { token, expiresAt } = sessions.createSession(user.username);
        return sendJson(
          res,
          200,
          { user, expiresAt },
          { 'Set-Cookie': sessions.buildSetCookieHeader(token) }
        );
      }

      if (method === 'POST' && pathname === '/api/auth/logout') {
        sessions.destroySession(req);
        return sendJson(
          res,
          200,
          { ok: true },
          { 'Set-Cookie': sessions.buildClearCookieHeader() }
        );
      }

      if (method === 'GET' && pathname === '/api/auth/me') {
        const session = sessions.getSession(req);
        if (!session) {
          return sendJson(res, 401, { error: 'Not authenticated' });
        }
        return sendJson(res, 200, { user: { username: session.username } });
      }

      // --- ESP32 Device Routes (authenticated by X-Device-Key) ---
      if (method === 'POST' && pathname === '/api/device/telemetry') {
        const body = await readJsonBody(req);
        if (!isDeviceAuthorized(req, body)) {
          return sendJson(res, 401, { error: 'Invalid or missing device API key' });
        }
        const remoteIp = req.socket?.remoteAddress || null;
        const commands = store.recordTelemetry(body, remoteIp);
        return sendJson(res, 200, commands);
      }

      if (method === 'GET' && pathname === '/api/device/commands') {
        if (!isDeviceAuthorized(req)) {
          return sendJson(res, 401, { error: 'Invalid or missing device API key' });
        }
        const snap = store.getStatusSnapshot();
        return sendJson(res, 200, {
          mode: snap.controls.mode,
          pump: snap.controls.pump,
          fan: snap.controls.fan,
          thresholds: snap.thresholds,
          serverTime: new Date().toISOString(),
        });
      }

      // --- Protected Dashboard Routes (require user session) ---
      if (pathname.startsWith('/api/')) {
        const session = sessions.getSession(req);
        if (!session) {
          return sendJson(res, 401, { error: 'Authentication required' });
        }

        if (method === 'GET' && pathname === '/api/status') {
          const snapshot = store.getStatusSnapshot();
          return sendJson(res, 200, {
            ...snapshot,
            simulatorRunning: Boolean(simulatorTimer),
            user: { username: session.username },
          });
        }

        if (method === 'POST' && pathname === '/api/controls') {
          const body = await readJsonBody(req);
          const snapshot = store.updateControls(body);
          return sendJson(res, 200, {
            ...snapshot,
            simulatorRunning: Boolean(simulatorTimer),
          });
        }

        if (method === 'POST' && pathname === '/api/simulator/toggle') {
          const body = await readJsonBody(req);
          const shouldRun = typeof body.enabled === 'boolean' ? body.enabled : !simulatorTimer;
          if (shouldRun) {
            startSimulator();
          } else {
            stopSimulator();
          }
          return sendJson(res, 200, {
            simulatorRunning: Boolean(simulatorTimer),
            ...store.getStatusSnapshot(),
          });
        }

        return sendJson(res, 404, { error: 'API endpoint not found' });
      }

      // --- Static Dashboard Files ---
      if (method === 'GET' || method === 'HEAD') {
        return serveStatic(res, pathname);
      }

      res.writeHead(405);
      res.end('Method Not Allowed');
    } catch (err) {
      if (err.message === 'INVALID_JSON') {
        return sendJson(res, 400, { error: 'Invalid JSON request body' });
      }
      if (err.message === 'PAYLOAD_TOO_LARGE') {
        return sendJson(res, 413, { error: 'Payload too large' });
      }
      return sendJson(res, 500, { error: 'Internal server error' });
    }
  });

  return {
    server,
    store,
    startSimulator,
    stopSimulator,
  };
}

if (require.main === module) {
  const { server } = createAppServer();
  server.listen(DEFAULT_PORT, () => {
    console.log(`Smart Greenhouse server running at http://localhost:${DEFAULT_PORT}`);
    console.log(`Default dashboard login: admin / greenhouse123`);
    console.log('ESP32 Device API authentication is enabled.');
  });
}

module.exports = {
  createAppServer,
};
