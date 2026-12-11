// A generic modern smartphone (iPhone-14-like proportions) built from primitives, in the phone's own frame:
// x to the right of the screen, y towards the top, z out of the screen. 1 unit = 100 mm.
import * as THREE from 'three';

export const W = 0.715, H = 1.467, D = 0.078, R = 0.105;

function roundedRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0);
  s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
  s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  return s;
}

// ShapeGeometry UVs are in shape units; map them to 0..1 across the shape's box
function flatPanel(w, h, r) {
  const g = new THREE.ShapeGeometry(roundedRect(w, h, r), 24);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + w / 2) / w, (p.getY(i) + h / 2) / h);
  return g;
}

export class PhoneModel {
  constructor({ color = '#2b3a55' } = {}) {
    const group = (this.group = new THREE.Group());
    const frameMat = new THREE.MeshStandardMaterial({ color, metalness: 0.85, roughness: 0.28 });
    const b = 0.02;

    // aluminium body with rounded edges
    const body = new THREE.ExtrudeGeometry(roundedRect(W - 2 * b, H - 2 * b, R - b), {
      depth: D - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 5, curveSegments: 28,
    });
    body.translate(0, 0, -(D - 2 * b) / 2);
    const bodyMesh = new THREE.Mesh(body, frameMat);
    bodyMesh.castShadow = true;
    group.add(bodyMesh);

    // front glass and display
    const glass = new THREE.Mesh(flatPanel(W - 0.026, H - 0.026, R - 0.013),
      new THREE.MeshPhysicalMaterial({ color: '#050608', roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05 }));
    glass.position.z = D / 2 + 0.0008;
    group.add(glass);

    this.screenCanvas = document.createElement('canvas');
    this.screenCanvas.width = 480; this.screenCanvas.height = 1000;
    this.screenTex = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    this.screenTex.anisotropy = 8;
    const screen = new THREE.Mesh(flatPanel(W - 0.06, H - 0.06, R - 0.035), new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false }));
    screen.position.z = D / 2 + 0.0016;
    group.add(screen);

    // back glass
    const backMat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(color).lerp(new THREE.Color('#9fb3d1'), 0.35), roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.4 });
    const back = new THREE.Mesh(flatPanel(W - 0.026, H - 0.026, R - 0.013), backMat);
    back.rotation.y = Math.PI; back.position.z = -D / 2 - 0.0008;
    group.add(back);

    // camera bump: top-right when looking at the screen = top-left when looking at the back
    const bs = 0.30, bx = W / 2 - 0.035 - bs / 2, by = H / 2 - 0.035 - bs / 2;
    const bumpGeo = new THREE.ExtrudeGeometry(roundedRect(bs, bs, 0.075), { depth: 0.008, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 3, curveSegments: 20 });
    const bump = new THREE.Mesh(bumpGeo, backMat);
    bump.rotation.y = Math.PI; bump.position.set(bx, by, -D / 2 - 0.002);
    bump.castShadow = true;
    group.add(bump);
    const ringMat = new THREE.MeshStandardMaterial({ color, metalness: 0.9, roughness: 0.25 });
    const lensMat = new THREE.MeshPhysicalMaterial({ color: '#05070c', roughness: 0.05, clearcoat: 1, iridescence: 0.6, iridescenceIOR: 1.6 });
    for (const [dx, dy] of [[0.065, 0.065], [-0.065, -0.065]]) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.06, 0.03, 32), ringMat);
      ring.rotation.x = Math.PI / 2; ring.position.set(bx + dx, by + dy, -D / 2 - 0.024);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.044, 32), lensMat);
      lens.rotation.y = Math.PI; lens.position.set(bx + dx, by + dy, -D / 2 - 0.0395);
      group.add(ring, lens);
    }
    const flash = new THREE.Mesh(new THREE.CircleGeometry(0.018, 20), new THREE.MeshStandardMaterial({ color: '#f3eedc', emissive: '#3a352a', roughness: 0.4 }));
    flash.rotation.y = Math.PI; flash.position.set(bx + 0.07, by - 0.07 + 0.01, -D / 2 - 0.0145);
    group.add(flash);

    // side buttons: action switch + volume on the left, side button on the right
    const btn = (x, y, len) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.012, len, 0.03), frameMat);
      m.position.set(x, y, 0); group.add(m);
    };
    btn(-W / 2 - 0.004, 0.50, 0.05);
    btn(-W / 2 - 0.004, 0.36, 0.11);
    btn(-W / 2 - 0.004, 0.22, 0.11);
    btn(W / 2 + 0.004, 0.30, 0.17);

    this.drawScreen({ gx: 0, gy: 0, gz: 1, g: 1, a: 0, connected: false });
  }

  // the display: wallpaper, notch, status bar, a bubble level driven by gravity and the current g-force
  drawScreen({ gx, gy, gz, g, a, connected }) {
    const c = this.screenCanvas, x = c.getContext('2d'), w = c.width, h = c.height;
    const bg = x.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#1d2b64'); bg.addColorStop(0.55, '#4a3a8a'); bg.addColorStop(1, '#f8a17b');
    x.fillStyle = bg; x.fillRect(0, 0, w, h);

    // notch
    x.fillStyle = '#000';
    const nw = 190, nh = 46;
    x.beginPath(); x.roundRect((w - nw) / 2, -20, nw, nh + 20, 26); x.fill();
    // status bar
    x.fillStyle = '#fff'; x.font = '600 30px -apple-system, Helvetica, sans-serif'; x.textBaseline = 'middle';
    x.fillText('9:41', 52, 34);
    x.fillRect(w - 92, 24, 46, 20); x.fillRect(w - 44, 30, 4, 8);

    // bubble level: the bubble floats to the high side, opposite gravity's in-screen component
    const cx = w / 2, cy = h * 0.42, rr = 170;
    x.strokeStyle = 'rgba(255,255,255,.55)'; x.lineWidth = 4;
    x.beginPath(); x.arc(cx, cy, rr, 0, Math.PI * 2); x.stroke();
    x.beginPath(); x.arc(cx, cy, 40, 0, Math.PI * 2); x.stroke();
    x.beginPath(); x.moveTo(cx - rr, cy); x.lineTo(cx + rr, cy); x.moveTo(cx, cy - rr); x.lineTo(cx, cy + rr);
    x.strokeStyle = 'rgba(255,255,255,.18)'; x.stroke();
    const len = Math.hypot(gx, gy, gz) || 1;
    // (gx, gy, gz) is the spec's accelerationIncludingGravity: it points up, so it marks the high side
    let bx = gx / len, by = -gy / len;
    const m = Math.hypot(bx, by); if (m > 1) { bx /= m; by /= m; }
    const level = Math.hypot(bx, by) < 0.03;
    x.fillStyle = level ? '#5bd37a' : '#ffd166';
    x.beginPath(); x.arc(cx + bx * (rr - 34), cy + by * (rr - 34), 32, 0, Math.PI * 2); x.fill();

    x.textAlign = 'center'; x.fillStyle = '#fff';
    x.font = '700 92px -apple-system, Helvetica, sans-serif';
    x.fillText(`${g.toFixed(2)} g`, cx, h * 0.74);
    x.font = '500 30px -apple-system, Helvetica, sans-serif';
    x.fillStyle = 'rgba(255,255,255,.75)';
    x.fillText(connected ? `motion ${a.toFixed(2)} m/s²` : 'waiting for phone', cx, h * 0.80);
    x.fillText(level ? 'level' : `tilt ${(Math.acos(Math.min(1, Math.abs(gz) / len)) * 57.2958).toFixed(0)}°`, cx, h * 0.84);
    x.textAlign = 'left';
    // home indicator
    x.fillStyle = 'rgba(255,255,255,.85)'; x.beginPath(); x.roundRect(w / 2 - 80, h - 26, 160, 9, 5); x.fill();
    this.screenTex.needsUpdate = true;
  }
}
