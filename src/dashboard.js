// Mac dashboard: hosts a PeerJS peer under a 4-digit code, receives ~60 Hz motion samples from phone.html,
// shows live stats, rolling graphs and a 3D phone that follows the real one's orientation and movement.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PhoneModel, H } from './phoneModel.js';
import { Graph } from './graph.js';
import { makeBat, makeRacquet, makePistol } from './props.js';
import { KeepUp } from './keepUp.js';
import { BUILD, BUILT_AT } from './version.js';
import { peerIdFor, newCode, peerError, PEER_OPTIONS, iceState } from './link.js';

const PAGES = 'https://5panners.github.io/accelerometer/';
const G = 9.80665, DEG = Math.PI / 180;
const $ = (id) => document.getElementById(id);
const fmt = (v, d = 2) => (v == null || !isFinite(v) ? '–' : (v >= 0 ? ' ' : '') + v.toFixed(d));

/* ============================================================== 3D scene */
const view = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
view.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 100);
const HOME = new THREE.Vector3(0, 2.0, 3.6);   // per model, see setModel()
camera.position.copy(HOME);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.target.set(0, 0, 0); controls.minDistance = 1.2; controls.maxDistance = 30;

scene.add(new THREE.HemisphereLight('#c8d6ff', '#20242c', 0.6));
const sun = new THREE.DirectionalLight('#ffffff', 2.2);
sun.position.set(2.5, 5, 3); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.5, far: 20 });
scene.add(sun);

const FLOOR = -1.25;
const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.35 }));
floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR; floor.receiveShadow = true;
scene.add(floor);
const grid = new THREE.GridHelper(12, 24, '#3b4456', '#252c38');
grid.position.y = FLOOR + 0.001; scene.add(grid);
// "toward the screen" marker on the floor: recentering points the phone's top this way
const away = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, FLOOR + 0.01, -1.3), 0.6, '#3b4456', 0.18, 0.12);
scene.add(away);

const mover = new THREE.Group();     // displacement from movement
const turner = new THREE.Group();    // orientation
const phone = new PhoneModel();
turner.add(phone.group);
const axes = new THREE.Group();
for (const [dir, col] of [[[1, 0, 0], '#ff6b6b'], [[0, 1, 0], '#5bd37a'], [[0, 0, 1], '#5aa9ff']]) {
  const len = dir[1] ? H / 2 + 0.35 : 0.75;
  axes.add(new THREE.ArrowHelper(new THREE.Vector3(...dir), new THREE.Vector3(), len, col, 0.1, 0.06));
}
turner.add(axes);

// What the phone is shown as. Props swing around the grip (the origin), so each gets its own camera and floor.
const MODELS = {
  phone:   { obj: phone.group,   scale: 1,   home: [0, 2.0, 3.6], floor: -1.25, axes: true },
  bat:     { obj: makeBat(),     scale: 1,   home: [0, 4.2, 8.6], target: [0, 2.2, 0], floor: -2.3, game: true,
             wall: { home: [2.6, 4.2, 8.5], target: [0, 1.2, -6] } },
  racquet: { obj: makeRacquet(), scale: 0.5, home: [0, 3.8, 7.8], floor: -3.3 },
  pistol:  { obj: makePistol(),  scale: 1,   home: [2.6, 1.7, 3.3], floor: -1.6 },
};
for (const m of Object.values(MODELS)) { m.obj.scale.setScalar(m.scale); m.obj.visible = false; if (m.obj !== phone.group) turner.add(m.obj); }
let model = null;
// camera per model, and for the bat per game mode
function placeCamera(m) {
  const v = m.game && game.mode === 'wall' && m.wall ? m.wall : m;
  HOME.set(...v.home); camera.position.copy(HOME); controls.target.set(...(v.target || [0, 0, 0]));
}
function setGameMode(mode, { tell = true } = {}) {
  game.setMode(mode);
  if (model === 'bat') placeCamera(MODELS.bat);
  if (tell) sendPhone({ t: 'gameMode', mode: game.mode });
}
function setModel(id, { tell = true } = {}) {
  if (!MODELS[id]) id = 'phone';
  const m = MODELS[id];
  if (model !== id) {
    for (const k in MODELS) MODELS[k].obj.visible = k === id;
    axes.visible = !!m.axes;
    floor.position.y = m.floor; grid.position.y = m.floor + 0.001; away.position.y = m.floor + 0.01;
    placeCamera(m);
    if (m.game) game.start(); else game.stop();
    $('game').hidden = !m.game;
    model = id;
    localStorage.setItem('pm-model', id);
    document.querySelectorAll('#models button').forEach((b) => b.classList.toggle('sel', b.dataset.model === id));
  }
  if (tell) sendPhone({ t: 'model', id });
}
mover.add(turner);
scene.add(mover);

// keep-up mini-game with the table tennis bat
const game = new KeepUp(scene);
game.onChange = (g) => {
  const wall = g.mode === 'wall';
  document.querySelectorAll('.game-modes button').forEach((b) => b.classList.toggle('sel', b.dataset.mode === g.mode));
  $('gHits').textContent = g.hits; $('gBest').textContent = g.best;
  $('gUnit').textContent = wall ? 'returns' : 'hits';
  $('gStatLabel').textContent = wall ? 'Last shot' : 'Last bounce';
  $('gApex').textContent = wall ? (g.shot ? `${g.shot.toFixed(0)} km/h` : '–') : g.hits ? `${g.apex.toFixed(0)} cm` : '–';
  $('gBounceVal').textContent = g.bounce.toFixed(2);
  if (document.activeElement !== $('gBounce')) $('gBounce').value = g.bounce;
  if (wall) {
    $('gMsg').textContent = g.state === 'missed' ? (g.hits ? `Rally over after ${g.hits} return${g.hits === 1 ? '' : 's'}. New ball…` : 'Missed! New ball…')
      : g.state === 'serve' ? 'Here it comes: hold the bat up facing the wall' : g.state === 'dead' ? 'Swing at it! Just blocking does not count'
      : g.hits ? '' : 'Swing to hit it back at the wall. One table bounce allowed each way';
    sendPhone({ t: 'game', ...g });
    return;
  }
  $('gMsg').textContent = g.state === 'missed' ? (g.hits ? `Dropped it after ${g.hits} hit${g.hits === 1 ? '' : 's'}! New ball…` : 'Missed! New ball…')
    : g.ready ? 'Keep the bat level so the ball stays on, then flick up to toss it' : g.hits ? '' : 'Keep it bouncing: small flicks up as it lands';
  sendPhone({ t: 'game', ...g });
};
const gOmega = new THREE.Vector3(), gHand = new THREE.Vector3();

const accArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 1, '#f5a524', 0.16, 0.1);
accArrow.visible = false;
mover.add(accArrow);

const TRAIL = 120;
const trailPos = new Float32Array(TRAIL * 3);
const trailGeo = new THREE.BufferGeometry();
trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: '#f5a524', transparent: true, opacity: 0.45 }));
scene.add(trail);

function resize() {
  const w = view.clientWidth, h = view.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(view);
resize();

/* ============================================================== sensor maths */
// W3C device orientation: R = Rz(α)·Rx(β)·Ry(γ) takes the phone's frame (x right, y top, z out of screen)
// into the earth frame (x east, y north, z up). Three.js is y-up, so earth→scene is −90° about x.
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const qMap = new THREE.Quaternion().setFromAxisAngle(X, -Math.PI / 2);
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qg = new THREE.Quaternion();
function earthQuat(o, out) {
  qa.setFromAxisAngle(Z, o[0] * DEG); qb.setFromAxisAngle(X, o[1] * DEG); qg.setFromAxisAngle(Y, o[2] * DEG);
  return out.copy(qa).multiply(qb).multiply(qg);
}

const st = {
  connected: false, hasOri: false,
  qEarth: new THREE.Quaternion(), qYaw: new THREE.Quaternion(), qTarget: new THREE.Quaternion(), yawSet: false,
  sign: 1, signVote: 0,                         // iOS has reported accelerations with the opposite sign to the spec
  a: [0, 0, 0], g: [0, 0, 0], r: [0, 0, 0], o: [0, 0, 0], h: null,
  aw: new THREE.Vector3(), vel: new THREE.Vector3(), pos: new THREE.Vector3(), vHand: new THREE.Vector3(),
  count: 0, dropped: 0, lastSeq: -1, arrivals: [], intervals: [], rtt: null,
  peakA: 0, peakR: 0, maxG: 0, minG: Infinity, jolts: 0, inJolt: false, freefalls: 0, inFree: false, turned: 0,
  since: 0, lastTs: null, dirty: true, device: '',
};

function recenter() {
  if (!st.hasOri) return;
  // heading of the phone's top; when it is held upright use the direction its back faces instead
  const v = Y.clone().applyQuaternion(st.qEarth);
  if (Math.hypot(v.x, v.y) < 0.5) v.copy(Z).negate().applyQuaternion(st.qEarth);
  const yaw = Math.atan2(-v.x, v.y);
  st.qYaw.setFromAxisAngle(Z, -yaw);
  st.yawSet = true;
}

const tmp = new THREE.Vector3(), up = new THREE.Vector3(), qInv = new THREE.Quaternion();
function onSample(m) {
  const now = performance.now();
  if (st.lastSeq >= 0 && m.s > st.lastSeq + 1 && m.s - st.lastSeq < 5000) st.dropped += m.s - st.lastSeq - 1;
  if (m.s < st.lastSeq - 100) st.lastSeq = -1; // phone restarted its counter
  if (m.s <= st.lastSeq) return;              // late duplicate on the unordered channel
  st.lastSeq = m.s;
  st.count++;
  st.arrivals.push(now); while (st.arrivals.length && st.arrivals[0] < now - 1000) st.arrivals.shift();
  if (st.lastTs != null) { st.intervals.push(m.ts - st.lastTs); if (st.intervals.length > 120) st.intervals.shift(); }
  const dt = st.lastTs == null ? 1 / 60 : Math.min(0.1, Math.max(0.001, (m.ts - st.lastTs) / 1000));
  st.lastTs = m.ts;

  st.o = m.o; st.h = m.h; st.r = m.r;
  st.hasOri = st.hasOri || m.o.some((v) => v !== 0);
  earthQuat(m.o, st.qEarth);
  if (st.hasOri && !st.yawSet) recenter();

  // which sign convention? compare measured gravity with where "up" is according to the orientation sensor
  const gl = Math.hypot(...m.g);
  if (st.hasOri && gl > 7 && gl < 12) {
    up.copy(Z).applyQuaternion(qInv.copy(st.qEarth).invert());
    const dot = (m.g[0] * up.x + m.g[1] * up.y + m.g[2] * up.z) / gl;
    st.signVote = Math.max(-30, Math.min(30, st.signVote + Math.sign(dot)));
    if (st.signVote <= -20) st.sign = -1; else if (st.signVote >= 20) st.sign = 1;
  }
  const s = st.sign;
  st.a = m.a.map((v) => v * s);
  st.g = m.g.map((v) => v * s);

  st.qTarget.copy(qMap).multiply(st.qYaw).multiply(st.qEarth);
  st.aw.set(...st.a).applyQuaternion(st.qTarget);

  // hand speed for the keep-up game: a short-lived integral of acceleration (m/s), forgotten within ~¼ s
  st.vHand.addScaledVector(st.aw, dt).multiplyScalar(Math.exp(-dt * 4));

  // movement: integrate acceleration, but leak velocity and pull back to the centre so it never drifts away
  st.vel.addScaledVector(st.aw, dt * 6).multiplyScalar(Math.exp(-dt * 3.5));
  st.pos.addScaledVector(st.vel, dt).multiplyScalar(Math.exp(-dt * 2.5));
  if (st.pos.length() > 1.4) st.pos.setLength(1.4);

  const am = Math.hypot(...st.a), rm = Math.hypot(...st.r), gm = Math.hypot(...st.g) / G;
  st.peakA = Math.max(st.peakA, am); st.peakR = Math.max(st.peakR, rm);
  st.maxG = Math.max(st.maxG, gm); st.minG = Math.min(st.minG, gm);
  st.turned += rm * dt;
  if (am > 1.2 * G && !st.inJolt) { st.jolts++; st.inJolt = true; } else if (am < 0.5 * G) st.inJolt = false;
  if (gm < 0.25 && !st.inFree) { st.freefalls++; st.inFree = true; } else if (gm > 0.6) st.inFree = false;

  const t = now;
  graphs.a.push(t, ...st.a);
  graphs.g.push(t, ...st.g);
  graphs.r.push(t, st.r[1], st.r[2], st.r[0]);
  if (recording) recording.push([m.ts.toFixed(1), ...st.a, ...st.g, ...st.r, ...m.o, m.h ?? ''].join(','));
  st.dirty = true;
}

/* ============================================================== stats panel */
function pose(g) {
  const l = Math.hypot(...g) || 1, [x, y, z] = g.map((v) => v / l);
  if (z > 0.8) return 'Face up';
  if (z < -0.8) return 'Face down';
  if (y > 0.7) return 'Upright';
  if (y < -0.7) return 'Upside down';
  if (x > 0.7) return 'Landscape, right edge up';
  if (x < -0.7) return 'Landscape, left edge up';
  return 'Tilted';
}

function renderStats() {
  const set = (id, v) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };
  set('sRate', st.connected ? `${st.arrivals.length} Hz` : '–');
  if (st.intervals.length > 5) {
    const mean = st.intervals.reduce((a, b) => a + b, 0) / st.intervals.length;
    const sd = Math.sqrt(st.intervals.reduce((a, b) => a + (b - mean) ** 2, 0) / st.intervals.length);
    set('sJitter', `${mean.toFixed(1)} ± ${sd.toFixed(1)} ms`);
  }
  set('sRtt', st.rtt == null ? '–' : `${st.rtt.toFixed(0)} ms`);
  set('sCount', `${st.count.toLocaleString()} / ${st.dropped}`);
  set('sSign', st.signVote > -20 && st.signVote < 20 ? 'checking…' : st.sign > 0 ? 'W3C standard' : 'flipped (corrected)');
  if (st.since) { const s = Math.floor((Date.now() - st.since) / 1000); set('sTime', `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`); }
  set('device', st.device);
  if (!st.count) return;

  const [al, be, ga] = st.o, gl = Math.hypot(...st.g) || 1;
  set('oA', fmt(al, 1)); set('oB', fmt(be, 1)); set('oG', fmt(ga, 1));
  set('oTilt', fmt(Math.acos(Math.max(-1, Math.min(1, st.g[2] / gl))) / DEG, 1));
  set('oHead', st.h == null ? 'not available' : `${st.h.toFixed(0)}° ${compass(st.h)}`);
  const p = pose(st.g); set('oPose', p);

  const am = Math.hypot(...st.a);
  set('aX', fmt(st.a[0])); set('aY', fmt(st.a[1])); set('aZ', fmt(st.a[2])); set('aM', am.toFixed(2));
  $('aBar').style.width = `${Math.min(100, (am / (2 * G)) * 100)}%`;
  set('aPeak', `${st.peakA.toFixed(2)} m/s² (${(st.peakA / G).toFixed(2)} g)`);
  set('aJolts', String(st.jolts));

  set('gX', fmt(st.g[0] / G)); set('gY', fmt(st.g[1] / G)); set('gZ', fmt(st.g[2] / G)); set('gM', (gl / G).toFixed(2));
  set('gMax', `${st.maxG.toFixed(2)} / ${isFinite(st.minG) ? st.minG.toFixed(2) : '–'} g`);
  set('gFree', String(st.freefalls));

  const rm = Math.hypot(...st.r);
  set('rB', fmt(st.r[1], 0)); set('rG', fmt(st.r[2], 0)); set('rA', fmt(st.r[0], 0)); set('rM', rm.toFixed(0));
  set('rPeak', `${st.peakR.toFixed(0)} °/s`);
  set('rTotal', `${st.turned.toFixed(0)}° (${(st.turned / 360).toFixed(1)} turns)`);

  $('pose').innerHTML = `${p}<small>${(gl / G).toFixed(2)} g · ${am.toFixed(1)} m/s² · ${rm.toFixed(0)} °/s</small>`;
}
const compass = (h) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(h / 45) % 8];

/* ============================================================== graphs */
const graphs = {
  a: new Graph($('gA'), { minRange: 1, unit: 'm/s²' }),
  g: new Graph($('gG'), { minRange: 10, unit: 'm/s²' }),
  r: new Graph($('gR'), { minRange: 30, unit: '°/s' }),
};

/* ============================================================== frame loop */
let lastFrame = performance.now(), lastStats = 0, lastScreen = 0, trailN = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastFrame) / 1000); lastFrame = now;
  if (st.count) {
    turner.quaternion.slerp(st.qTarget, 1 - Math.exp(-dt * 30));
    mover.position.lerp(st.pos, 1 - Math.exp(-dt * 30));
    const al = st.aw.length();
    accArrow.visible = al > 0.25;
    if (accArrow.visible) { accArrow.setDirection(tmp.copy(st.aw).normalize()); accArrow.setLength(Math.min(2.2, 0.25 + al * 0.12), 0.16, 0.1); }
  } else {
    turner.rotation.set(-0.9, now / 2600, 0); // idle spin until a phone connects
  }
  if (model === 'bat' && st.connected) {
    const bat = MODELS.bat.obj;
    bat.updateWorldMatrix(true, false);
    gOmega.set(st.r[1], st.r[2], st.r[0]).multiplyScalar(DEG).applyQuaternion(turner.quaternion);
    gHand.copy(st.vHand).multiplyScalar(10);
    const settled = turner.quaternion.angleTo(st.qTarget) < 0.03 && Math.hypot(...st.r) < 60;
    game.update(dt, bat.matrixWorld, gOmega, gHand, mover.position, floor.position.y, now, settled);
  }

  // trail of where the phone has been
  trailPos.copyWithin(3, 0, (TRAIL - 1) * 3);
  trailPos[0] = mover.position.x; trailPos[1] = mover.position.y; trailPos[2] = mover.position.z;
  trailN = Math.min(TRAIL, trailN + 1);
  trailGeo.setDrawRange(0, trailN); trailGeo.attributes.position.needsUpdate = true;

  controls.update();
  renderer.render(scene, camera);
  for (const g of Object.values(graphs)) g.draw(now);
  if (now - lastStats > 100) { lastStats = now; if (st.dirty) { renderStats(); st.dirty = false; } }
  if (now - lastScreen > 66) {
    lastScreen = now;
    const g = st.count ? st.g : [0, 0, G];
    phone.drawScreen({ gx: g[0], gy: g[1], gz: g[2], g: Math.hypot(...g) / G, a: Math.hypot(...st.a), connected: st.connected });
  }
}
requestAnimationFrame(frame);

/* ============================================================== connection */
let peer = null, conn = null, code = localStorage.getItem('pm-host-code') || newCode(), pingTimer = 0;

function setConn(text, cls) {
  $('connText').textContent = text;
  $('conn').className = `pill ${cls || ''}`;
}

async function phoneUrl() {
  const local = location.protocol === 'http:' || location.hostname === 'localhost';
  if (!local) return { url: new URL(`phone.html#${code}`, location.href).href, cert: false };
  try {
    const info = await (await fetch('info', { cache: 'no-store' })).json();
    if (info.ips?.length) return { url: `https://${info.ips[0]}:${info.httpsPort}/phone.html#${code}`, cert: true, alt: `${PAGES}phone.html#${code}` };
  } catch { /* not our dev server */ }
  return { url: `${PAGES}phone.html#${code}`, cert: false };
}

// The QR code drawn straight onto a canvas: black modules on white with the standard 4-module quiet zone in the
// pixels. Dark-mode extensions and forced-dark browser modes recolour CSS, SVG and often <img>, but leave canvas
// pixels alone, so the code stays black on white whatever theme the Mac or browser uses.
function qrImage(q) {
  const n = q.getModuleCount(), quiet = 4, scale = 8, size = (n + quiet * 2) * scale;
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, size, size);
  x.fillStyle = '#000000';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) x.fillRect((k + quiet) * scale, (r + quiet) * scale, scale, scale);
  c.setAttribute('role', 'img');
  c.setAttribute('aria-label', 'QR code for the phone page');
  return c;
}

async function showPairing() {
  $('code').textContent = code; $('codeSmall').textContent = code;
  const { url, cert, alt } = await phoneUrl();
  $('phoneLink').href = url; $('phoneLink').textContent = url;
  $('certStep').hidden = !cert;
  $('altLink').textContent = alt ? `No certificate warning: open ${alt} instead (the published copy).` : '';
  if (typeof qrcode !== 'undefined') {
    const q = qrcode(0, 'M'); q.addData(url); q.make();
    $('qr').replaceChildren(qrImage(q));
  } else $('qr').textContent = 'QR library did not load';
}

// The dashboard registers under its code and keeps that code across reloads, so a phone that already has it
// can reconnect. After a reload the broker may still hold the old registration for a few seconds: wait and
// retry the same code rather than switching to a new one the phone does not know.
let idRetries = 0, lastData = 0;
function host() {
  const old = peer; peer = null;
  try { old?.destroy(); } catch { /* gone */ }
  localStorage.setItem('pm-host-code', code);
  showPairing();
  setConn('Connecting to broker…');
  if (typeof Peer === 'undefined') { setConn('PeerJS did not load (offline?)', 'bad'); return; }
  const p = (peer = new Peer(peerIdFor(code), PEER_OPTIONS));
  p.on('open', () => { if (peer !== p) return; idRetries = 0; if (!conn?.open) setConn('Waiting for phone'); });
  p.on('error', (err) => {
    if (peer !== p) return;
    if (err.type === 'unavailable-id') {
      if (++idRetries <= 8) { setConn(`Code ${code} still held by the broker, retrying…`, 'bad'); setTimeout(() => { if (peer === p) host(); }, 4000); }
      else { idRetries = 0; code = newCode(); host(); }  // really in use, e.g. another dashboard tab
      return;
    }
    if (err.type === 'peer-unavailable') return;          // not ours: only phones look peers up
    setConn(peerError(err), 'bad');
    if (['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected'].includes(err.type)) setTimeout(() => { if (peer === p) host(); }, 4000);
  });
  p.on('disconnected', () => { if (peer === p && !p.destroyed) p.reconnect(); });
  p.on('connection', (c) => {
    // a new phone link replaces the current one only once it has actually opened
    const ice = () => { if (!c.open && !conn?.open) setConn(`Phone found, linking: ${iceState(c)}…`); };
    c.on('iceStateChanged', ice); ice();
    c.on('open', () => {
      if (conn && conn !== c) try { conn.close(); } catch { /* gone */ }
      conn = c; lastData = performance.now();
      st.connected = true; st.since = st.since || Date.now(); st.lastSeq = -1; st.lastTs = null;
      setConn('Phone connected', 'good');
      sendPhone({ t: 'model', id: model });
      game.changed();
      $('pair').hidden = true;
      clearInterval(pingTimer);
      pingTimer = setInterval(() => { if (c.open) try { c.send({ t: 'ping', c: performance.now() }); } catch { /* closing */ } }, 1000);
    });
    c.on('data', (m) => {
      if (!m || typeof m !== 'object' || conn !== c) return;
      lastData = performance.now();
      if (m.t === 'm' && Array.isArray(m.a) && Array.isArray(m.g) && Array.isArray(m.r) && Array.isArray(m.o)) onSample(m);
      else if (m.t === 'pong') { const rtt = performance.now() - m.c; st.rtt = st.rtt == null ? rtt : st.rtt * 0.7 + rtt * 0.3; }
      else if (m.t === 'recenter') recenter();
      else if (m.t === 'model') setModel(m.id);
      else if (m.t === 'drop' && model === 'bat') game.start();
      else if (m.t === 'bounce') game.setBounce(m.e);
      else if (m.t === 'gameMode') setGameMode(m.mode, { tell: false });
      else if (m.t === 'hello') { st.device = /iPhone/.test(m.ua) ? 'iPhone' : /Android/.test(m.ua) ? 'Android' : 'phone'; showBuild(m.build); }
    });
    c.on('close', () => { if (conn === c) phoneGone('Phone disconnected'); });
    c.on('error', () => {});
  });
}
function sendPhone(m) { if (conn?.open) try { conn.send(m); } catch { /* closing */ } }
function phoneGone(text) {
  try { conn?.close(); } catch { /* gone */ }
  conn = null; st.connected = false; st.dirty = true;
  clearInterval(pingTimer);
  setConn(text, 'bad');
  $('pair').hidden = false;
}
// watchdog: a silent phone is a gone phone, and a broker registration that was lost is made again
setInterval(() => {
  if (conn && st.connected && performance.now() - lastData > 5000) phoneGone('Phone stopped sending (locked or closed?)');
  if (idRetries) return;                                   // host() is already waiting to retry the code
  if (!peer || peer.destroyed) host();
  else if (peer.disconnected) { try { peer.reconnect(); } catch { host(); } }
}, 2000);
host();

/* ============================================================== build number */
// The phone reports its build when it connects; a different number means one side is an older cached copy.
const builtLocal = new Date(BUILT_AT).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
function showBuild(phoneBuild) {
  const el = $('build');
  const off = phoneBuild != null && phoneBuild !== BUILD;
  el.textContent = off ? `build ${BUILD} · phone has ${phoneBuild}, reload the ${phoneBuild < BUILD ? 'phone' : 'Mac'} page` : `build ${BUILD}`;
  el.title = `Dashboard build ${BUILD}, published ${builtLocal}${phoneBuild != null ? ` · phone build ${phoneBuild}` : ''}`;
  el.classList.toggle('warn', off);
}
showBuild(null);

/* ============================================================== toolbar */
$('btnRecenter').onclick = recenter;
$('gBounce').oninput = (e) => game.setBounce(e.target.value);
document.querySelectorAll('.game-modes button').forEach((b) => { b.onclick = () => setGameMode(b.dataset.mode); });

// full screen for the 3D view. Where the browser refuses real full screen (embedded views), the view fills the
// whole window instead; Esc or the button leaves either way.
const isFs = () => !!(document.fullscreenElement || document.webkitFullscreenElement) || $('view').classList.contains('max');
function setMax(on) { $('view').classList.toggle('max', on); fsChanged(); }
$('btnFs').onclick = async () => {
  const v = $('view');
  if (v.classList.contains('max')) return setMax(false);
  if (document.fullscreenElement || document.webkitFullscreenElement) return (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  try {
    const req = v.requestFullscreen || v.webkitRequestFullscreen;
    if (!req) throw new Error('no full screen');
    await req.call(v);
  } catch { setMax(true); }
};
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('view').classList.contains('max')) setMax(false); });
function fsChanged() { $('btnFs').textContent = isFs() ? '✕' : '⛶'; resize(); }
document.addEventListener('fullscreenchange', fsChanged);
document.addEventListener('webkitfullscreenchange', fsChanged);
game.changed();
$('gDrop').onclick = () => { game.unlockAudio(); if (model === 'bat') game.start(); };
document.addEventListener('pointerdown', () => game.unlockAudio());
document.querySelectorAll('#models button').forEach((b) => { b.onclick = () => setModel(b.dataset.model); });
setModel(localStorage.getItem('pm-model') || 'phone', { tell: false });
$('btnPeaks').onclick = () => {
  Object.assign(st, { peakA: 0, peakR: 0, maxG: 0, minG: Infinity, jolts: 0, freefalls: 0, turned: 0, dropped: 0 });
  st.dirty = true;
};
$('btnPause').onclick = (e) => {
  const p = !graphs.a.paused;
  for (const g of Object.values(graphs)) g.paused = p;
  e.target.textContent = p ? 'Resume graphs' : 'Pause graphs';
  e.target.classList.toggle('on', p);
};
$('btnView').onclick = () => { camera.position.copy(HOME); controls.target.set(0, 0, 0); st.pos.set(0, 0, 0); st.vel.set(0, 0, 0); };
$('btnPair').onclick = () => { $('pair').hidden = !$('pair').hidden; };
$('pair').onclick = (e) => { if (e.target === $('pair') && st.connected) $('pair').hidden = true; };

let recording = null;
$('btnRecord').onclick = (e) => {
  if (!recording) {
    recording = [];
    e.target.textContent = '■ Stop & save'; e.target.classList.add('on');
    return;
  }
  const rows = recording; recording = null;
  e.target.textContent = '● Record CSV'; e.target.classList.remove('on');
  if (!rows.length) return;
  const head = 'phone_ms,ax,ay,az,gx,gy,gz,rot_alpha,rot_beta,rot_gamma,alpha,beta,gamma,compass';
  const blob = new Blob([head + '\n' + rows.join('\n') + '\n'], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `phone-motion-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

/* ============================================================== link details */
// What the WebRTC connection is actually using, from RTCPeerConnection.getStats(): which candidate pair ICE
// picked (local network, through the router via STUN, or relayed), UDP/TCP, DTLS encryption and traffic.
const ROUTE_TYPE = { host: 'local address', srflx: 'public address (STUN)', prflx: 'peer-reflexive', relay: 'TURN relay' };
let lastBytes = null;
async function linkStats() {
  const set = (id, v, cls) => { const e = $(id); if (e.textContent !== v) e.textContent = v; if (cls !== undefined) e.className = cls; };
  const host = peer?.options?.host || '0.peerjs.com';
  set('lSig', peer?.open ? `PeerJS broker ${host} · WebSocket (wss)` : peer ? 'registering with PeerJS broker…' : '–');
  const c = conn, pc = c?.peerConnection;
  if (!c?.open || !pc) {
    set('lRoute', '–', 'route');
    for (const id of ['lStack', 'lLocal', 'lRemote', 'lDtls', 'lChan', 'lRtt', 'lRate']) set(id, '–');
    set('lIce', pc ? pc.iceConnectionState : '–');
    lastBytes = null;
    return;
  }
  const stats = await pc.getStats();
  const byId = new Map(); stats.forEach((r) => byId.set(r.id, r));
  let transport = null, pair = null, channel = null;
  stats.forEach((r) => {
    if (r.type === 'transport') transport = r;
    if (r.type === 'data-channel' && r.label === c.dataChannel?.label) channel = r;
  });
  if (transport?.selectedCandidatePairId) pair = byId.get(transport.selectedCandidatePairId);
  if (!pair) stats.forEach((r) => { if (r.type === 'candidate-pair' && r.state === 'succeeded' && (r.nominated || r.selected) && !pair) pair = r; });
  const lc = pair && byId.get(pair.localCandidateId), rc = pair && byId.get(pair.remoteCandidateId);
  const addr = (x) => { if (!x) return '–'; const a = x.address || x.ip || 'address hidden by browser'; return `${a.includes(':') ? `[${a}]` : a}:${x.port ?? '?'} · ${ROUTE_TYPE[x.candidateType] || x.candidateType}`; };
  const proto = (lc?.protocol || rc?.protocol || 'udp').toUpperCase();

  // Relayed only when a TURN server is in the path; otherwise the phone and the Mac talk directly. A public
  // (often IPv6) address on a home network still usually means a direct hop over the same Wi-Fi.
  let route = 'negotiating', cls = 'route';
  if (lc && rc) {
    if (lc.candidateType === 'relay' || rc.candidateType === 'relay') { route = 'Relayed (TURN)'; cls = 'route relay'; }
    else { route = 'Peer-to-peer'; cls = 'route lan'; }
  }
  set('lRoute', route, cls);
  set('lStack', `WebRTC data channel · SCTP / DTLS / ${proto}${lc?.relayProtocol ? ` (relay over ${lc.relayProtocol.toUpperCase()})` : ''}`);
  set('lLocal', addr(lc));
  set('lRemote', addr(rc));
  const dtls = transport ? [transport.tlsVersion ? `DTLS ${transport.tlsVersion === 'FEFD' ? '1.2' : transport.tlsVersion === 'FEFC' ? '1.3' : transport.tlsVersion}` : 'DTLS', transport.dtlsCipher].filter(Boolean).join(' · ') : 'DTLS';
  set('lDtls', `${dtls}${transport?.dtlsState ? ` (${transport.dtlsState})` : ''}`);
  const dc = c.dataChannel;
  const delivery = dc ? (dc.ordered ? 'ordered' : 'unordered') + (dc.maxRetransmits === 0 ? ', no resends' : dc.maxRetransmits == null && dc.maxPacketLifeTime == null ? ', reliable' : `, ${dc.maxRetransmits ?? dc.maxPacketLifeTime + ' ms'} resends`) : '';
  set('lChan', `${delivery} · ${(c.serialization || 'json').toUpperCase()} messages`);
  set('lIce', `${pc.iceConnectionState} · ${pc.connectionState || ''}`.replace(/ · $/, ''));
  set('lRtt', pair?.currentRoundTripTime != null ? `${(pair.currentRoundTripTime * 1000).toFixed(1)} ms` : '–');
  const now = performance.now();
  const rx = pair?.bytesReceived ?? channel?.bytesReceived ?? 0, tx = pair?.bytesSent ?? channel?.bytesSent ?? 0;
  if (lastBytes) {
    const dt = (now - lastBytes.t) / 1000;
    set('lRate', `${((rx - lastBytes.rx) / 1024 / dt).toFixed(1)} / ${((tx - lastBytes.tx) / 1024 / dt).toFixed(1)} KB/s`);
  }
  lastBytes = { t: now, rx, tx };
}
setInterval(() => { linkStats().catch(() => {}); }, 1000);

// for testing without a phone: window.__pm.feed({...sample})
window.__pm = { feed: (m) => { st.connected = true; onSample(m); }, st, get conn() { return conn; }, get peer() { return peer; }, camera, controls, setModel, game };
