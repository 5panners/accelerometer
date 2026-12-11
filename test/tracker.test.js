// node test/tracker.test.js: simulated hand moves of known length through the tracker, with noise and bias
import { Tracker } from '../src/tracker.js';

// minimum-jerk move (how hands move) of distance D over T seconds: acceleration profile
const minJerkAcc = (D, T, t) => { const s = t / T; return (D / (T * T)) * (60 * s - 180 * s * s + 120 * s * s * s); };
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
const gauss = () => rnd() + rnd() + rnd() + rnd();

function run(moves, { noise = +(process.env.NOISE || 0.05), bias = [0.04, -0.03, 0.05], rest = 0.6 } = {}) {
  const tr = new Tracker(), dt = 1 / 60, id = (v) => v;
  const step = (a) => tr.step(a.map((v, i) => v + bias[i] + gauss() * noise), Math.abs(gauss()) * 2, id, dt);
  for (let t = 0; t < 2; t += dt) step([0, 0, 0]);  // settle and learn the bias
  tr.reset();
  const truth = [0, 0, 0];
  for (const { d, T } of moves) {
    for (let t = 0; t < T; t += dt) step(d.map((x) => minJerkAcc(x, T, t)));
    for (let t = 0; t < rest; t += dt) step([0, 0, 0]);
    for (let i = 0; i < 3; i++) truth[i] += d[i];
  }
  return { truth, est: tr.pos.map((v) => +v.toFixed(3)), err: Math.hypot(...tr.pos.map((v, i) => v - truth[i])) };
}

const cases = {
  '30 cm right in 0.6 s': [{ d: [0.3, 0, 0], T: 0.6 }],
  '20 cm up in 0.5 s': [{ d: [0, 0.2, 0], T: 0.5 }],
  '50 cm in/out in 0.9 s': [{ d: [0, 0, -0.5], T: 0.9 }],
  '10 cm quick jab 0.25 s': [{ d: [0.1, 0, 0], T: 0.25 }],
  'right, up, back left, down (square)': [{ d: [0.25, 0, 0], T: 0.5 }, { d: [0, 0.25, 0], T: 0.5 }, { d: [-0.25, 0, 0], T: 0.5 }, { d: [0, -0.25, 0], T: 0.5 }],
  'slow 30 cm over 2.5 s (hard case)': [{ d: [0.3, 0, 0], T: 2.5 }],
};
let worst = 0;
for (const [name, moves] of Object.entries(cases)) {
  const r = run(moves);
  const dist = moves.reduce((s, m) => s + Math.hypot(...m.d), 0);
  console.log(`${name.padEnd(38)} truth ${JSON.stringify(r.truth)}  est ${JSON.stringify(r.est)}  error ${(r.err * 100).toFixed(1)} cm (${((r.err / dist) * 100).toFixed(0)}% of path)`);
  if (!name.includes('hard')) worst = Math.max(worst, r.err / dist);
}
console.log(worst < 0.2 ? 'PASS: fast moves within 20%' : `FAIL: worst ${(worst * 100).toFixed(0)}%`);
process.exit(worst < 0.2 ? 0 : 1);
