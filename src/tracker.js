// Real-scale position from the phone's linear acceleration (gravity already removed by iOS), in metres.
//
// Integrating acceleration twice drifts fast, so the tracker leans on the one thing it can be sure of: when the
// phone is held still its velocity is zero ("zero-velocity update"). Every time it comes to rest:
//   - velocity is reset to zero,
//   - the speed left over at that moment is treated as drift that built up linearly during the move, and the
//     position error it caused (half of residual speed × move time) is taken back off,
//   - while it stays still, the sensor's small constant offset (bias) is learned and subtracted from then on.
// Fast, deliberate moves from rest to rest come out close to real. A slow glide at constant speed has almost no
// acceleration and is under-counted. During a single long move a drift guard bleeds the speed off.
//
// Pure maths with no three.js, so it can be tested in Node: step(aDevice, rotationRateDeg, toWorld, dt).
const STILL_ACC = 0.15;    // m/s², bias-corrected, below this counts as no acceleration
const STILL_ROT = 15;      // °/s
const STILL_SAMPLES = 12;  // about 0.2 s at 60 Hz
const DRIFT_AFTER = 3;     // s of continuous motion before the drift guard starts
const LIMIT = 5;           // m from the start point

const len = (v) => Math.hypot(v[0], v[1], v[2]);

export class Tracker {
  constructor() { this.reset(); this.bias = [0, 0, 0]; }

  reset() {
    this.pos = [0, 0, 0]; this.vel = [0, 0, 0]; this.prev = [0, 0, 0];
    this.stillN = STILL_SAMPLES; this.still = true;
    this.movingFor = 0; this.path = 0; this.lastMove = 0; this.moves = 0;
  }

  // aDev: linear acceleration in the phone's frame (m/s²); rot: rotation rate magnitude (°/s);
  // toWorld: maps a phone-frame vector into the scene frame; dt: seconds since the last sample
  step(aDev, rot, toWorld, dt) {
    const a = [aDev[0] - this.bias[0], aDev[1] - this.bias[1], aDev[2] - this.bias[2]];
    const quiet = len(a) < STILL_ACC && rot < STILL_ROT;
    this.stillN = quiet ? this.stillN + 1 : 0;
    const aw = toWorld(a);

    if (this.stillN >= STILL_SAMPLES) {
      if (!this.still) {
        // just came to rest: whatever speed is left is drift, assumed to have grown linearly over the move
        const T = this.movingFor;
        for (let i = 0; i < 3; i++) this.pos[i] -= this.vel[i] * T * 0.5;
        this.lastMove = T; this.moves++;
      }
      this.still = true;
      this.vel = [0, 0, 0];
      this.movingFor = 0;
      for (let i = 0; i < 3; i++) this.bias[i] += (aDev[i] - this.bias[i]) * 0.04;
    } else {
      this.still = false;
      const v0 = this.vel.slice();
      for (let i = 0; i < 3; i++) this.vel[i] += (this.prev[i] + aw[i]) * 0.5 * dt;   // trapezoid
      this.movingFor += dt;
      if (this.movingFor > DRIFT_AFTER) { const k = Math.exp(-dt * 1.5); for (let i = 0; i < 3; i++) this.vel[i] *= k; }
      const before = this.pos.slice();
      for (let i = 0; i < 3; i++) this.pos[i] += (v0[i] + this.vel[i]) * 0.5 * dt;
      const d = len(this.pos);
      if (d > LIMIT) for (let i = 0; i < 3; i++) { this.pos[i] *= LIMIT / d; this.vel[i] = 0; }
      this.path += Math.hypot(this.pos[0] - before[0], this.pos[1] - before[1], this.pos[2] - before[2]);
    }
    this.prev = this.still ? [0, 0, 0] : aw;
    return this.pos;
  }
}
