SMART PLANT & GREENHOUSE DASHBOARD - REDESIGNED UI

What changed
- Updated the dashboard layout to a dark, greenhouse-inspired three-column design.
- Added a greenhouse showcase image in the center panel (assets/greenhouse-hero.jpg).
- Reorganized current sensor conditions, telemetry trends, alerts, and equipment status.
- Kept the existing login, API endpoints, simulator control, Auto/Manual controls, pump/fan toggles, and threshold form.
- Added live alert summaries derived from the telemetry and threshold values returned by the existing /api/status endpoint.

How to install
1. Stop the Node.js server with Ctrl+C in its PowerShell window.
2. Make a backup copy of your current dashboard folder (for example, dashboard-backup).
3. Extract this ZIP into the project root folder that contains dashboard, firmware, and server.
4. Allow Windows to replace the existing dashboard folder/files.
5. Start the backend again from the project root:
      node server/server.js
6. Open http://localhost:3000 and refresh the browser with Ctrl+F5.

Important
- This ZIP contains the dashboard folder only. Do not replace or delete your server or firmware folders.
- The greenhouse hero image is stored locally in dashboard/assets, so the page does not need an external image URL.
- The visual redesign does not fix network connectivity between the ESP32 and the backend. The ESP32 must still be able to reach the PC's LAN IP and TCP port 3000.
- Back up your old dashboard folder before replacing it.
