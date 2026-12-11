// Bat games with a real-size table tennis ball (scene unit = 10 cm): gravity 9.81 m/s², a 40 mm, 2.7 g ball with
// air drag, and a rubber bounce of about 0.82 (adjustable).
//   keep-up: the ball starts at rest on the middle of the bat (free to roll off) and is kept bouncing on it
//   wall:    a practice wall 1.2 m away over a table; hit the ball at the wall, it comes back, hit it again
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

// wall game court, relative to the hand: wall 1.2 m ahead, table under it all
export const WALL = { z: -12, halfWidth: 8, height: 16, tableHalfWidth: 7.6, tableNear: 4 };
const WALL_BOUNCE = 0.8, TABLE_BOUNCE = 0.85;
const SWING_MIN = 3;             // the blade must be moving at 0.3 m/s or more: holding it in the way is not a shot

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
    this.mode = localStorage.getItem('pm-bat-mode') === 'wall' ? 'wall' : 'keepup';
    this.bests = { keepup: +(localStorage.getItem('pm-keepup-best') || 0), wall: +(localStorage.getItem('pm-wall-best') || 0) };
    this.state = 'off'; this.launched = false; this.hits = 0; this.lastShot = 0; this.tableBounces = 0; this.stateAt = 0;
    this.court = makeCourt(); this.court.visible = false; scene.add(this.court);
    this.apex = 0; this.lastApex = 0; this.lastHitAt = 0; this.lastContactAt = 0; this.missAt = 0; this.onChange = null;
    this.audio = null;
    // scratch
    this.inv = new THREE.Matrix4(); this.invPrev = new THREE.Matrix4();
    this.l0 = new THREE.Vector3(); this.l1 = new THREE.Vector3(); this.lc = new THREE.Vector3();
    this.n = new THREE.Vector3(); this.c = new THREE.Vector3(); this.vb = new THREE.Vector3(); this.tmp = new THREE.Vector3(); this.p0 = new THREE.Vector3();
  }

  get best() { return this.bests[this.mode]; }
  start() { this.group.visible = true; this.court.visible = this.mode === 'wall'; this.state = 'new'; this.prevMatrix = null; this.hits = 0; this.stateAt = performance.now(); }
  stop() { this.group.visible = false; this.court.visible = false; this.state = 'off'; this.changed(); }
  setMode(mode) {
    this.mode = mode === 'wall' ? 'wall' : 'keepup';
    localStorage.setItem('pm-bat-mode', this.mode);
    if (this.state !== 'off') this.start();
    this.changed();
  }
  changed() {
    this.onChange?.({ mode: this.mode, state: this.state, hits: this.hits, best: this.best, apex: this.lastApex, shot: this.lastShot,
      bounce: this.restitution, ready: this.mode === 'keepup' && this.state === 'play' && !this.launched });
  }
  score() {
    this.hits++;
    if (this.hits > this.bests[this.mode]) { this.bests[this.mode] = this.hits; localStorage.setItem(this.mode === 'wall' ? 'pm-wall-best' : 'pm-keepup-best', String(this.hits)); }
  }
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
    if (this.mode === 'wall') return this.updateWall(dt, matrix, omega, handVel, pivot, floorY, now, settled);
    if (this.state === 'new' || (this.state === 'missed' && now - this.missAt > 1600)) {
      // place a new ball only once the bat has stopped swinging into its pose
      if (!settled) { this.ball.visible = false; this.spot.visible = false; this.state = 'new'; return; }
      this.ball.visible = true;
      this.drop(matrix);
    }
    if (!this.prevMatrix) this.prevMatrix = matrix.clone();

    const p0 = this.p0.copy(this.pos);
    this.fly(dt, true);
    if (this.state === 'play') { const side = this.crossBat(p0, matrix); if (side) this.bounce(matrix, side, omega, handVel, pivot, now); }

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

  // integrate the ball in small steps: gravity and (optionally) quadratic air drag
  fly(dt, drag) {
    const steps = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const sp = this.vel.length();
      this.vel.y -= GRAV * h;
      if (drag) this.vel.addScaledVector(this.vel, -DRAG * sp * h);
      this.pos.addScaledVector(this.vel, h);
    }
  }

  // did the ball cross a rubber face between last frame (p0, prevMatrix) and now? Tested in the bat's own frame.
  // Returns the face (+1 red / −1 black) and leaves the contact point in this.lc, or 0.
  crossBat(p0, matrix) {
    this.invPrev.copy(this.prevMatrix).invert(); this.inv.copy(matrix).invert();
    this.l0.copy(p0).applyMatrix4(this.invPrev);
    this.l1.copy(this.pos).applyMatrix4(this.inv);
    const side = this.l0.z >= 0 ? 1 : -1, s = B.face + R;
    const d0 = side * this.l0.z - s, d1 = side * this.l1.z - s;
    if (!(d1 < 0 && d0 > -s)) return 0;
    const t = d0 > 0 ? d0 / (d0 - d1) : 0;
    this.lc.lerpVectors(this.l0, this.l1, t);
    const ex = this.lc.x / (B.rx + R * 0.5), ey = (this.lc.y - B.cy) / (B.ry + R * 0.5);
    return ex * ex + ey * ey <= 1 ? side : 0;
  }

  // plain rebound off the blade (used by the wall game); returns the blade speed and the exit speed
  rebound(matrix, side, omega, handVel, pivot) {
    const n = this.n.set(0, 0, side).transformDirection(matrix);
    const c = this.c.set(this.lc.x, this.lc.y, side * B.face).applyMatrix4(matrix);
    const vb = this.vb.copy(omega).cross(this.tmp.subVectors(c, pivot)).add(handVel);
    const rel = this.vel.sub(vb), vn = rel.dot(n);
    if (vn < 0) {
      const tangential = this.tmp.copy(rel).addScaledVector(n, -vn).multiplyScalar(GRIP);
      rel.copy(n).multiplyScalar(-vn * this.restitution).add(tangential);
    }
    this.vel.copy(rel).add(vb);
    this.pos.copy(c).addScaledVector(n, R + 0.002);
    return { blade: vb.length(), out: this.vel.length(), into: -vn };
  }

  /* ---------------------------------------------------------------- wall game */
  // states: new → serve (the wall feeds a ball) → incoming → you hit it → outgoing → it hits the wall → incoming …
  updateWall(dt, matrix, omega, handVel, pivot, floorY, now, settled) {
    this.court.position.set(pivot.x, floorY, pivot.z);
    const wallZ = pivot.z + WALL.z + R;
    if (this.state === 'new' || (this.state === 'missed' && now - this.missAt > 1400)) {
      if (!settled) { this.ball.visible = false; this.state = 'new'; this.spot.visible = false; return; }
      this.hits = 0; this.setState('serve', now); this.changed();
    }
    if (this.state === 'serve') {
      // the ball sits on the wall for a moment, then comes to you
      this.ball.visible = true; this.spot.visible = false;
      this.pos.set(pivot.x, this.bladeCentre(matrix, this.c).y + 2.5, wallZ);
      this.ball.position.copy(this.pos);
      if (now - this.stateAt > 900) { this.feed(matrix, 1.0); this.setState('incoming', now); this.tock(0.25); this.changed(); }
      this.prevMatrix = matrix.clone();
      return;
    }
    if (!this.prevMatrix) this.prevMatrix = matrix.clone();

    const p0 = this.p0.copy(this.pos);
    this.fly(dt, this.state !== 'incoming');        // the wall's return is aimed without drag, so it arrives where it was sent

    // bat
    if (this.state !== 'missed') {
      const side = this.crossBat(p0, matrix);
      if (side) {
        const r = this.rebound(matrix, side, omega, handVel, pivot);
        if (r.into > 2) this.tock(Math.min(1, r.into / 30));
        if (this.state === 'incoming') {
          if (r.blade > SWING_MIN && this.vel.z < -2) { this.lastShot = this.vel.length() * 0.36; this.tableBounces = 0; this.setState('outgoing', now); this.changed(); }
          else { this.setState('dead', now); this.changed(); }   // it only bounced off a still bat
        }
      }
    }

    // table: one bounce allowed each way
    const tableY = floorY + R;
    if (this.pos.y < tableY && this.vel.y < 0) {
      this.pos.y = tableY;
      this.vel.y *= -TABLE_BOUNCE; this.vel.x *= 0.95; this.vel.z *= 0.95;
      if (Math.abs(this.vel.y) > 3) this.tock(0.15);
      if (this.state === 'missed') { /* just settling */ }
      else if (this.state === 'dead' || ++this.tableBounces > 1) this.miss(now);
    }

    // wall
    if (this.pos.z < wallZ && this.vel.z < 0) {
      const inside = Math.abs(this.pos.x - pivot.x) <= WALL.halfWidth && this.pos.y <= floorY + WALL.height;
      if (this.state === 'outgoing' && inside) {
        this.pos.z = wallZ;
        this.score(); this.tock(0.35);
        const speed = this.vel.length() * WALL_BOUNCE;
        this.feed(matrix, Math.min(1.2, Math.max(0.55, 1.6 - speed * 0.025)));
        this.tableBounces = 0; this.setState('incoming', now); this.changed();
      } else { this.pos.z = wallZ; this.vel.z *= -WALL_BOUNCE; if (this.state !== 'missed') this.miss(now); }
    }

    // went past you, or wandered off
    if (this.state !== 'missed') {
      const behind = this.pos.z > pivot.z + 5;
      const wide = Math.abs(this.pos.x - pivot.x) > WALL.halfWidth + 3;
      const stalled = now - this.stateAt > 4000;
      if (behind || wide || stalled || (this.state === 'outgoing' && this.vel.z > 0 && this.pos.z > pivot.z + 1)) this.miss(now);
    }
    this.ball.position.copy(this.pos);
    this.spot.visible = false;
    this.prevMatrix.copy(matrix);
  }

  // the wall sends the ball back to the bat: an arc from where it is that reaches the blade centre after t seconds
  feed(matrix, t) {
    const target = this.bladeCentre(matrix, this.c);
    this.vel.subVectors(target, this.pos).divideScalar(t);
    this.vel.y += 0.5 * GRAV * t;
  }
  setState(s, now) { this.state = s; this.stateAt = now; }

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
      this.lastHitAt = now; this.score(); this.apex = 0;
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

// the practice court for the wall game, built at the hand's floor position: a blue table and a wall at its far end
function makeCourt() {
  const g = new THREE.Group();
  const len = WALL.tableNear - WALL.z, w = WALL.tableHalfWidth * 2;
  const table = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, len), new THREE.MeshStandardMaterial({ color: '#1d4f91', roughness: 0.6 }));
  table.position.set(0, -0.15, (WALL.tableNear + WALL.z) / 2); table.receiveShadow = true;
  g.add(table);
  const lineMat = new THREE.MeshBasicMaterial({ color: '#f2f2f2' });
  const line = (x, z, lx, lz) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(lx, lz), lineMat); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.003, z); g.add(m); };
  line(-WALL.tableHalfWidth + 0.1, table.position.z, 0.2, len);
  line(WALL.tableHalfWidth - 0.1, table.position.z, 0.2, len);
  line(0, WALL.tableNear - 0.1, w, 0.2);
  line(0, table.position.z, 0.06, len);
  // the wall, with a band at net height (15 cm) and a soft grid to judge where the ball strikes
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 512;
  const x = cv.getContext('2d');
  x.fillStyle = '#c9d3df'; x.fillRect(0, 0, 512, 512);
  x.strokeStyle = 'rgba(40,60,90,.18)'; x.lineWidth = 2;
  for (let i = 0; i <= 512; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 512); x.moveTo(0, i); x.lineTo(512, i); x.stroke(); }
  x.fillStyle = '#e35d3a'; x.fillRect(0, 512 - (1.5 / WALL.height) * 512 - 4, 512, 8);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const wall = new THREE.Mesh(new THREE.BoxGeometry(WALL.halfWidth * 2, WALL.height, 0.4), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 }));
  wall.position.set(0, WALL.height / 2, WALL.z - 0.2); wall.receiveShadow = true;
  g.add(wall);
  return g;
}
