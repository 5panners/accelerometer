// Things to hold instead of the phone. Each prop is built in the phone's frame (x right, y = phone top,
// z = out of the screen) with the hand at the origin, so the prop swings around the grip the way the phone does:
//   bat / racquet: the phone is the handle, its top points to the head, its screen faces the forehand face
//   pistol:        the phone lies flat in the palm, its top points down the barrel, its screen faces up
// 1 unit = 100 mm.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const mesh = (geo, mat, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.castShadow = true;
  return m;
};
const ellipse = (rx, ry) => { const s = new THREE.Shape(); s.absellipse(0, 0, rx, ry, 0, Math.PI * 2, false, 0); return s; };

/* ------------------------------------------------------------ table tennis bat */
// the blade's playing surface in the bat's own frame, for the keep-up game: centre height, half-width,
// half-height, and how far each rubber face sits from the middle plane
export const BAT_BLADE = { cy: 1.22, rx: 0.75, ry: 0.79, face: 0.056 };

export function makeBat() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: '#c99a62', roughness: 0.6 });
  const woodDark = new THREE.MeshStandardMaterial({ color: '#8a5a2e', roughness: 0.55 });
  const red = new THREE.MeshStandardMaterial({ color: '#c8102e', roughness: 0.75 });
  const black = new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.8 });

  // flared handle, the hand at its middle
  g.add(mesh(new RoundedBoxGeometry(0.30, 1.0, 0.25, 4, 0.08), wood, 0, 0, 0));
  g.add(mesh(new RoundedBoxGeometry(0.34, 0.16, 0.27, 3, 0.06), woodDark, 0, -0.45, 0));
  g.add(mesh(new RoundedBoxGeometry(0.40, 0.22, 0.20, 3, 0.07), wood, 0, 0.52, 0));

  // blade: 150 × 158 mm, red rubber on the screen side, black on the back
  const by = 0.5 + 0.72, rx = 0.75, ry = 0.79;
  const blade = new THREE.ExtrudeGeometry(ellipse(rx, ry), { depth: 0.06, bevelEnabled: false, curveSegments: 48 });
  blade.translate(0, 0, -0.03);
  g.add(mesh(blade, wood, 0, by, 0));
  const rubber = new THREE.ExtrudeGeometry(ellipse(rx - 0.008, ry - 0.008), { depth: 0.02, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 48 });
  const front = mesh(rubber, red, 0, by, 0.03); front.receiveShadow = true; g.add(front);
  const back = mesh(rubber, black, 0, by, -0.03); back.rotation.y = Math.PI; back.receiveShadow = true; g.add(back);
  return g;
}

/* ------------------------------------------------------------ tennis racquet */
export function makeRacquet() {
  const g = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({ color: '#1f2f4a', metalness: 0.4, roughness: 0.35 });
  const accent = new THREE.MeshStandardMaterial({ color: '#d7ff3a', metalness: 0.2, roughness: 0.4 });
  const gripMat = new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: 0.9 });

  // octagonal grip with butt cap, the hand at its middle (685 mm long racquet overall)
  const grip = mesh(new THREE.CylinderGeometry(0.16, 0.165, 2.0, 8), gripMat, 0, 0, 0);
  grip.rotation.y = Math.PI / 8; g.add(grip);
  g.add(mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.12, 8), frameMat, 0, -1.04, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.14, 0.165, 0.35, 8), frameMat, 0, 1.15, 0));

  // head: elliptical hoop 270 × 340 mm
  const hx = 1.33, hy = 1.70, hc = 6.85 - 1.0 - hy;
  const hoop = new THREE.EllipseCurve(0, hc, hx, hy, 0, Math.PI * 2);
  const pts = hoop.getPoints(96).map((p) => new THREE.Vector3(p.x, p.y, 0));
  const ring = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 160, 0.1, 10, true);
  ring.scale(1, 1, 1.25);
  g.add(mesh(ring, frameMat));

  // throat: two beams from the handle into the bottom of the hoop, plus a bridge
  const bottomY = hc - hy;
  for (const s of [-1, 1]) {
    const beam = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.08, 1.3, 0), new THREE.Vector3(s * 0.32, 2.3, 0),
      new THREE.Vector3(s * 0.78, bottomY + 0.35, 0), new THREE.Vector3(s * 1.05, bottomY + 0.68, 0),
    ]);
    g.add(mesh(new THREE.TubeGeometry(beam, 40, 0.085, 8, false).scale(1, 1, 1.25), frameMat));
  }
  const bridge = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.72, bottomY + 0.3, 0), new THREE.Vector3(0, bottomY + 0.08, 0), new THREE.Vector3(0.72, bottomY + 0.3, 0)]);
  g.add(mesh(new THREE.TubeGeometry(bridge, 20, 0.07, 8, false), frameMat));
  // a bright stripe at the top of the hoop
  const top = new THREE.EllipseCurve(0, hc, hx, hy, Math.PI * 0.35, Math.PI * 0.65).getPoints(24).map((p) => new THREE.Vector3(p.x, p.y, 0));
  g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(top), 24, 0.104, 10, false).scale(1, 1, 1.28), accent));

  // strings: 16 mains × 19 crosses, clipped to the inside of the hoop
  const ix = hx - 0.06, iy = hy - 0.06, seg = [];
  for (let i = 0; i < 16; i++) {
    const x = -ix + ((i + 0.5) * 2 * ix) / 16, h = iy * Math.sqrt(Math.max(0, 1 - (x / ix) ** 2));
    seg.push(x, hc - h, 0, x, hc + h, 0);
  }
  for (let j = 0; j < 19; j++) {
    const y = -iy + ((j + 0.5) * 2 * iy) / 19, w = ix * Math.sqrt(Math.max(0, 1 - (y / iy) ** 2));
    seg.push(-w, hc + y, 0, w, hc + y, 0);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
  g.add(new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ color: '#e8e4d0' })));
  return g;
}

/* ------------------------------------------------------------ pistol (generic, toy-like) */
export function makePistol() {
  const g = new THREE.Group();
  const slideMat = new THREE.MeshStandardMaterial({ color: '#4a4f58', metalness: 0.7, roughness: 0.32 });
  const frameMat = new THREE.MeshStandardMaterial({ color: '#2c2e33', metalness: 0.1, roughness: 0.6 });
  const gripMat = new THREE.MeshStandardMaterial({ color: '#3a3328', roughness: 0.95 });
  const sightMat = new THREE.MeshStandardMaterial({ color: '#e8e8e8', emissive: '#555', roughness: 0.4 });

  // barrel along +y, top of the gun along +z; the hand (origin) is at the top of the grip
  const slide = mesh(new RoundedBoxGeometry(0.28, 1.85, 0.32, 3, 0.05), slideMat, 0, 0.55, 0.42);
  g.add(slide);
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.01, 0.025, 0.22), frameMat, s * 0.141, -0.25 + i * 0.06, 0.42));
  g.add(mesh(new RoundedBoxGeometry(0.26, 1.55, 0.2, 3, 0.05), frameMat, 0, 0.45, 0.18));
  const muzzle = mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 20), new THREE.MeshStandardMaterial({ color: '#050505', roughness: 1 }), 0, 1.475, 0.45);
  g.add(muzzle);
  g.add(mesh(new THREE.BoxGeometry(0.05, 0.06, 0.05), sightMat, 0, 1.38, 0.6));
  g.add(mesh(new THREE.BoxGeometry(0.2, 0.06, 0.05), sightMat, 0, -0.3, 0.6));

  // raked grip with a base plate
  const grip = mesh(new RoundedBoxGeometry(0.3, 0.48, 1.15, 3, 0.07), gripMat, 0, -0.16, -0.38);
  grip.rotation.x = -0.32; g.add(grip);
  const plate = mesh(new RoundedBoxGeometry(0.32, 0.5, 0.06, 2, 0.02), frameMat, 0, -0.34, -0.93);
  plate.rotation.x = -0.32; g.add(plate);

  // trigger guard and trigger
  const guardPts = [];
  for (let i = 0; i <= 20; i++) { const t = (i / 20) * Math.PI; guardPts.push(new THREE.Vector3(0, 0.33 + 0.24 * Math.cos(t), 0.1 - 0.26 * Math.sin(t))); }
  g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(guardPts), 30, 0.03, 8, false), frameMat));
  const trigger = mesh(new RoundedBoxGeometry(0.05, 0.06, 0.2, 2, 0.02), slideMat, 0, 0.36, -0.02);
  trigger.rotation.x = 0.25; g.add(trigger);

  // laser sight beam, to see where it points
  const laser = new THREE.MeshBasicMaterial({ color: '#ff3030', transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 40, 8), laser);
  beam.position.set(0, 1.48 + 20, 0.45);
  const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 40, 8), new THREE.MeshBasicMaterial({ color: '#ff3030', transparent: true, opacity: 0.12, depthWrite: false, toneMapped: false }));
  glow.position.copy(beam.position);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), laser);
  dot.position.set(0, 1.5, 0.45);
  g.add(beam, glow, dot);
  return g;
}
