'use strict';

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAppServer } = require('../server');

describe('Smart Greenhouse Server API', () => {
  let tmpDir;
  let app;
  let baseUrl;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'greenhouse-test-'));
    app = createAppServer({
      deviceApiKey: 'test-device-key',
      storeOptions: {
        dataDir: tmpDir,
        adminUser: 'admin',
        adminPass: 'secret123',
        offlineTimeoutMs: 5000,
      },
    });
    await new Promise((resolve) => {
      app.server.listen(0, '127.0.0.1', () => {
        const addr = app.server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    app.stopSimulator();
    await new Promise((resolve) => app.server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('serves dashboard HTML, CSS, and JS static files', async () => {
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.headers.get('content-type'), /text\/html/);

    const cssRes = await fetch(`${baseUrl}/styles.css`);
    assert.equal(cssRes.status, 200);
    assert.match(cssRes.headers.get('content-type'), /text\/css/);

    const jsRes = await fetch(`${baseUrl}/app.js`);
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers.get('content-type'), /application\/javascript/);
  });

  it('blocks unauthenticated dashboard requests and authenticates login/logout', async () => {
    const unauth = await fetch(`${baseUrl}/api/status`);
    assert.equal(unauth.status, 401);

    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'wrong' }),
    });
    assert.equal(badLogin.status, 401);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'secret123' }),
    });
    assert.equal(loginRes.status, 200);
    const cookie = loginRes.headers.get('set-cookie').split(';')[0];

    const statusRes = await fetch(`${baseUrl}/api/status`, {
      headers: { Cookie: cookie },
    });
    assert.equal(statusRes.status, 200);
    const statusBody = await statusRes.json();
    assert.equal(statusBody.deviceOnline, false);
    assert.equal(statusBody.user.username, 'admin');

    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await fetch(`${baseUrl}/api/status`, {
      headers: { Cookie: cookie },
    });
    assert.equal(afterLogout.status, 401);
  });

  it('accepts ESP32 telemetry, evaluates auto mode thresholds, and supports manual overrides', async () => {
    // Reject bad device key
    const badDev = await fetch(`${baseUrl}/api/device/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Key': 'nope' },
      body: JSON.stringify({ soilMoisture: 25, temperature: 32, humidity: 55 }),
    });
    assert.equal(badDev.status, 401);

    // Valid telemetry: soilMoisture 25 < 35 (pump ON), temperature 32 > 30 (fan ON)
    const devRes = await fetch(`${baseUrl}/api/device/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Key': 'test-device-key' },
      body: JSON.stringify({ soilMoisture: 25, temperature: 32, humidity: 55 }),
    });
    assert.equal(devRes.status, 200);
    const cmd = await devRes.json();
    assert.equal(cmd.mode, 'auto');
    assert.equal(cmd.pump, true);
    assert.equal(cmd.fan, true);

    // Login as admin and check online status + manual override
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'secret123' }),
    });
    const cookie = loginRes.headers.get('set-cookie').split(';')[0];

    const statusRes = await fetch(`${baseUrl}/api/status`, {
      headers: { Cookie: cookie },
    });
    const snap = await statusRes.json();
    assert.equal(snap.deviceOnline, true);
    assert.equal(snap.telemetry.soilMoisture, 25);
    assert.equal(snap.telemetry.temperature, 32);
    assert.equal(snap.telemetry.humidity, 55);
    assert.ok(snap.lastUpdate);

    // Manual toggle pump off -> switches to manual mode
    const ctrlRes = await fetch(`${baseUrl}/api/controls`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ pump: false }),
    });
    assert.equal(ctrlRes.status, 200);
    const updated = await ctrlRes.json();
    assert.equal(updated.controls.mode, 'manual');
    assert.equal(updated.controls.pump, false);
  });
});
