# Phone Motion

Stream an iPhone's accelerometer, gyroscope and orientation to a live dashboard on the Mac.

- **Dashboard (Mac):** https://5panners.github.io/accelerometer/ shows a QR code and a 4-digit code.
- **Phone:** scan the QR code (it opens `phone.html#<code>`), tap **Start streaming**, then **Allow** motion access.

The phone and the dashboard connect directly over WebRTC through the free PeerJS broker. There is no game server.
iOS only gives motion sensors to HTTPS pages, which GitHub Pages provides.

The dashboard shows live stats (rate, jitter, round trip, orientation, linear acceleration, g-force, rotation rate, peaks,
jolts and free-falls), 10-second graphs, a 3D phone that follows the real one, and CSV recording.

## Build number

`src/version.js` holds the build number shown on both pages. Run `sh tools/bump-build.sh` before each commit
(it writes the next number and stages the file). When the phone connects, the dashboard compares builds and
says which page to reload if one is an old cached copy.

## Local development

```bash
npm start
```

- Dashboard: http://localhost:8120
- Phone: `https://<mac-lan-ip>:8121/phone.html` uses a self-signed certificate made on first run. In Safari tap
  *Show Details → visit this website*.
