# Phone Motion

Stream an iPhone's accelerometer, gyroscope and orientation to a live dashboard on the Mac.

- **Dashboard (Mac):** https://5panners.github.io/accelerometer/ shows a QR code and a 4-digit code.
- **Phone:** scan the QR code (it opens `phone.html#<code>`), tap **Start streaming**, then **Allow** motion access.

The phone and the dashboard connect directly over WebRTC through the free PeerJS broker. There is no game server.
iOS only gives motion sensors to HTTPS pages, which GitHub Pages provides.

The dashboard shows live stats (rate, jitter, round trip, orientation, linear acceleration, g-force, rotation rate, peaks,
jolts and free-falls), 10-second graphs, a 3D phone that follows the real one, and CSV recording.

## Position tracking

The 3D model moves by the real distance the phone moves, shown on a 10 cm grid and in the Position card.
Position comes from integrating acceleration twice, which drifts. To keep it usable, every time the phone is
held still (about 0.2 s) its speed is reset to zero, the drift from the last move is taken back off, and the
sensor's offset is learned. Quick moves from one still point to another come out close to real. Slow, gliding
moves are under-counted because their acceleration is below the sensor's noise. **Recenter** or **Zero position**
sets the start point. `npm test` runs simulated moves of known length through the tracker.

## Local development

```bash
npm start
```

- Dashboard: http://localhost:8120
- Phone: `https://<mac-lan-ip>:8121/phone.html` uses a self-signed certificate made on first run. In Safari tap
  *Show Details → visit this website*.
