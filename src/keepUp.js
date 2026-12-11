// Keep-up: a table tennis ball that starts at rest on the middle of the bat (free to roll off) and is kept bouncing. Real units underneath (scene unit = 10 cm): gravity 9.81 m/s²,
// a 40 mm, 2.7 g ball with air drag, and a rubber bounce of about 0.82.
//
// The bat does not really travel (the phone cannot measure where the hand is), but it does turn, and that is
// measured well: the blade's speed at the contact point is ω × r from the gyro's rotation rate, plus a short-lived
// hand speed from the accelerometer. So a wrist flick pops the ball up, a tilt sends it sideways, and a still bat
// lets it die away bounce by bounce.
import * as THREE from 'three';
import { BAT_BLADE as B } from './props.js';

const U = 10;                    // scene units per metre
const R = 0.02 * U;              // ball radius
const GRAV = 9.81 * U;
const DRAG = 0.14 / U;           // ½ρ·Cd·A / m, per scene unit
const GRIP = 0.85;
export const BOUNCE_DEFAULT = 0.82, BOUNCE_MIN = 0.5, BOUNCE_MAX = 0.98;
const LAUNCH_SPEED = 6;          // the blade under a resting ball moving up at 0.6 m/s tosses it
const REST_SPEED = 3;            // landing slower than 0.3 m/s: the ball settles and rolls instead of bouncing
const ROLL_KEEP = 0.995;         // rolling resistance per contact
const MIN_HIT_SPEED = 13;        // leaving the blade at 1.3 m/s (≈9 cm up) counts as a hit; slower is a dribble

export class KeepUp {
  constructor(scene) {
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(R, 24, 16), new THREE.MeshStandardMaterial({ color: '#ff8c1a', roughness: 0.45 }));
    this.ball.castShadow = true;
    // a dark spot straight below the ball on the blade, so its height over the bat is easy to judge
    this.spot = new THREE.Mesh(new THREE.CircleGeometry(R * 0.9, 20), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.35, depthWrite: false }));
    this.group = new THREE.Group();
    this.group.add(this.ball, this.spot);
    this.group.visible = false;
    scene.add(this.group);

    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.prevMatrix = null;
    this.restitution = +(localStorage.getItem('pm-keepup-bounce') || BOUNCE_DEFAULT);
    this.state = 'off'; this.launched = false; this.hits = 0; this.best = +(localStorage.getItem('pm-keepup-best') || 0);
    this.apex = 0; this.lastApex = 0; this.lastHitAt = 0; this.lastContactAt = 0; this.missAt = 0; this.onChange = null;
    this.audio = null;
    // scratch
    this.inv = new THREE.Matrix4(); this.invPrev = new THREE.Matrix4();
    this.l0 = new THREE.Vector3(); this.l1 = new THREE.Vector3(); this.lc = new THREE.Vector3();
    this.n = new THREE.Vector3(); this.c = new THREE.Vector3(); this.vb = new THREE.Vector3(); this.tmp = new THREE.Vector3();
  }

  start() { this.group.visible = true; this.state = 'new'; this.prevMatrix = null; }
  stop() { this.group.visible = false; this.state = 'off'; this.changed(); }
  changed() { this.onChange?.({ state: this.state, hits: this.hits, best: this.best, apex: this.lastApex, bounce: this.restitution, ready: this.state === 'play' && !this.launched }); }
  // how much of the ball's speed into the blade it keeps coming off it (coefficient of restitution)
  setBounce(e) {
    this.restitution = Math.min(BOUNCE_MAX, Math.max(BOUNCE_MIN, +e || BOUNCE_DEFAULT));
    localStorage.setItem('pm-keepup-bounce', String(this.restitution));
    this.changed();
  }

  bladeCentre(matrix, out) { return out.set(0, B.cy, 0).applyMatrix4(matrix); }

  // a new ball is placed at rest on the middle of the upward-facing rubber, then it is free: tilt the bat and it
  // rolls, let it reach the edge and it falls off. A flick tosses it up to start the rally.
  drop(matrix) {
    const n = this.n.set(0, 0, 1).transformDirection(matrix);
    const side = n.y >= 0 ? 1 : -1;
    this.c.set(0, B.cy, side * B.face).applyMatrix4(matrix);
    this.pos.copy(this.c).addScaledVector(n, side * (R + 0.002));
    this.vel.set(0, 0, 0);
    this.hits = 0; this.apex = 0; this.lastApex = 0;
    this.state = 'play'; this.launched = false; this.lastHitAt = performance.now(); this.lastContactAt = 0;
    this.prevMatrix = matrix.clone();
    this.changed();
  }

  // matrix: the bat's world matrix this frame; omega: bat angular velocity in the world (rad/s);
  // handVel: hand velocity in scene units/s; pivot: where the hand is; floorY: the floor's height
  update(dt, matrix, omega, handVel, pivot, floorY, now, settled = true) {
    if (this.state === 'off') return;
    if (this.state === 'new' || (this.state === 'missed' && now - this.missAt > 1600)) {
      // place a new ball only once the bat has stopped swinging into its pose
      if (!settled) { this.ball.visible = false; this.spot.visible = false; this.state = 'new'; return; }
      this.ball.visible = true;
      this.drop(matrix);
    }
    if (!this.prevMatrix) this.prevMatrix = matrix.clone();

    const p0 = this.tmp.copy(this.pos);
    // integrate the ball in small steps: gravity and quadratic air drag
    const steps = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const sp = this.vel.length();
      this.vel.y -= GRAV * h;
      this.vel.addScaledVector(this.vel, -DRAG * sp * h);
      this.pos.addScaledVector(this.vel, h);
    }

    // did the ball cross a rubber face between last frame and this one? test in the bat's own frame
    if (this.state === 'play') {
      this.invPrev.copy(this.prevMatrix).invert(); this.inv.copy(matrix).invert();
      this.l0.copy(p0).applyMatrix4(this.invPrev);
      this.l1.copy(this.pos).applyMatrix4(this.inv);
      const side = this.l0.z >= 0 ? 1 : -1, s = B.face + R;
      const d0 = side * this.l0.z - s, d1 = side * this.l1.z - s;
      if (d1 < 0 && d0 > -s) {
        const t = d0 > 0 ? d0 / (d0 - d1) : 0;
        this.lc.lerpVectors(this.l0, this.l1, t);
        const ex = this.lc.x / (B.rx + R * 0.5), ey = (this.lc.y - B.cy) / (B.ry + R * 0.5);
        if (ex * ex + ey * ey <= 1) this.bounce(matrix, side, omega, handVel, pivot, now);
      }
    }

    // apex of the current flight, in cm above the blade
    const bc = this.bladeCentre(matrix, this.c);
    if (this.vel.y < 0 && this.apex === 0 && this.hits) { this.apex = (this.pos.y - bc.y) * 10; this.lastApex = Math.max(0, this.apex); this.changed(); }

    // the floor: a miss, and a couple of bounces to show it
    if (this.pos.y - R < floorY) {
      this.pos.y = floorY + R;
      if (this.vel.y < 0) this.vel.y *= -0.6;
      this.vel.x *= 0.8; this.vel.z *= 0.8;
      if (this.state === 'play') this.miss(now);
    }
    if (this.state === 'play' && this.pos.distanceTo(pivot) > 60) this.miss(now);
    // ball only dribbling or rolling on the blade with no real hit for a while: that rally is over
    if (this.state === 'play' && this.hits && now - this.lastContactAt < 250 && now - this.lastHitAt > 2500) this.miss(now);

    this.ball.position.copy(this.pos);
    this.placeSpot(matrix);
    this.prevMatrix.copy(matrix);
  }

  bounce(matrix, side, omega, handVel, pivot, now) {
    const n = this.n.set(0, 0, side).transformDirection(matrix);
    const c = this.c.set(this.lc.x, this.lc.y, side * B.face).applyMatrix4(matrix);
    // blade speed at the contact point: rotation about the hand plus the hand's own motion
    const vb = this.vb.copy(omega).cross(this.tmp.subVectors(c, pivot)).add(handVel);
    const vbn = vb.dot(n);
    // lying on the blade: it touched last frame and is not itself moving into or off the face
    const lying = now - this.lastContactAt < 60 && Math.abs(this.vel.dot(n)) < REST_SPEED;
    if (lying && vbn > LAUNCH_SPEED && n.y > 0.3) {
      // a firm upward flick tosses a ball that is lying on the blade: 20–50 cm, harder flicks higher
      const up = Math.min(32, 20 + (vbn - LAUNCH_SPEED) * 2);
      this.vel.addScaledVector(n, up - this.vel.dot(n));
      this.pos.copy(c).addScaledVector(n, R + 0.002);
      this.launched = true; this.lastHitAt = now; this.lastContactAt = now;
      this.tock(Math.min(1, vbn / 30));
      this.changed();
      return;
    }
    const rel = this.vel.sub(vb);                   // ball speed relative to the blade (this.vel reused)
    const vn = rel.dot(n);
    const resting = lying || vn > -REST_SPEED;
    if (resting) {
      // sitting or rolling on the rubber: no bounce, it keeps sliding downhill with a little rolling resistance
      rel.addScaledVector(n, -vn).multiplyScalar(ROLL_KEEP);
    } else if (vn < 0) {
      const tangential = this.tmp.copy(rel).addScaledVector(n, -vn).multiplyScalar(GRIP);
      rel.copy(n).multiplyScalar(-vn * this.restitution).add(tangential);
    }
    this.vel.copy(rel).add(vb);
    this.pos.copy(c).addScaledVector(n, R + 0.002);
    this.lastContactAt = now;
    if (resting) return;
    const out = this.vel.clone().sub(vb).dot(n);   // how fast it leaves the blade
    if (out > MIN_HIT_SPEED && now - this.lastHitAt > 90) {
      this.launched = true;
      this.lastHitAt = now; this.hits++; this.apex = 0;
      if (this.hits > this.best) { this.best = this.hits; localStorage.setItem('pm-keepup-best', String(this.best)); }
      this.tock(Math.min(1, out / 30));
      this.changed();
    }
  }

  miss(now) { this.state = 'missed'; this.missAt = now; this.changed(); }

  placeSpot(matrix) {
    // where a vertical line through the ball meets the blade plane (top face)
    const n = this.n.set(0, 0, 1).transformDirection(matrix);
    const side = n.y >= 0 ? 1 : -1;
    const face = this.c.set(0, B.cy, side * B.face).applyMatrix4(matrix);
    const denom = n.y;
    this.spot.visible = false;
    if (Math.abs(denom) < 0.2 || this.state !== 'play') return;
    const t = this.tmp.subVectors(face, this.pos).dot(n) / denom;
    const hit = this.tmp.set(this.pos.x, this.pos.y + t, this.pos.z);
    if (hit.y > this.pos.y) return;
    const local = this.lc.copy(hit).applyMatrix4(this.inv.copy(matrix).invert());
    const ex = local.x / B.rx, ey = (local.y - B.cy) / B.ry;
    if (ex * ex + ey * ey > 1) return;
    this.spot.visible = true;
    this.spot.position.copy(hit).addScaledVector(n, side * 0.004);
    this.spot.lookAt(this.tmp.copy(this.spot.position).addScaledVector(n, side));
  }

  // "tock": a hollow, woody knock. A sine whose pitch drops fast (the knock), a fainter inharmonic overtone that
  // dies sooner (the wood), and a few milliseconds of filtered noise for the moment of impact. Harder hits are
  // louder and a little higher.
  tock(strength) {
    try {
      const ctx = (this.audio ||= new AudioContext());
      if (ctx.state !== 'running') return;
      KeepUp.playTock(ctx, ctx.destination, ctx.currentTime, strength);
    } catch { /* no audio */ }
  }
  static playTock(ctx, out, t, strength = 0.5) {
    const f = 1350 + strength * 350;
    const master = ctx.createGain(); master.gain.value = 0.35 + strength * 0.5; master.connect(out);
    const voice = (freq, drop, level, decay) => {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(freq, t);
      o.frequency.exponentialRampToValueAtTime(freq * drop, t + 0.04);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(level, t + 0.0015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(g).connect(master); o.start(t); o.stop(t + decay + 0.01);
    };
    voice(f, 0.68, 1.0, 0.075);          // the knock
    voice(f * 2.76, 0.8, 0.28, 0.03);    // woody overtone
    const n = Math.floor(ctx.sampleRate * 0.006), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500;
    const ng = ctx.createGain(); ng.gain.value = 0.25;
    src.connect(hp).connect(ng).connect(master); src.start(t);
  }
  unlockAudio() { try { (this.audio ||= new AudioContext()).resume(); } catch { /* no audio */ } }
}
