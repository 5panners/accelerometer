// Rolling x/y/z line graph on a canvas. push() is called per sample; draw() once per animation frame.
const COLORS = ['#ff6b6b', '#5bd37a', '#5aa9ff'];

export class Graph {
  constructor(canvas, { seconds = 10, minRange = 1, unit = '' } = {}) {
    this.c = canvas; this.ctx = canvas.getContext('2d');
    this.seconds = seconds; this.minRange = minRange; this.unit = unit;
    this.t = []; this.v = [[], [], []];
    this.paused = false; this.range = minRange;
  }
  push(t, x, y, z) {
    if (this.paused) return;
    this.t.push(t); this.v[0].push(x); this.v[1].push(y); this.v[2].push(z);
    const cut = t - this.seconds * 1000;
    let n = 0; while (n < this.t.length && this.t[n] < cut) n++;
    if (n) { this.t.splice(0, n); for (const a of this.v) a.splice(0, n); }
  }
  clear() { this.t = []; this.v = [[], [], []]; }
  draw(now) {
    const { c, ctx } = this, dpr = devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // autoscale: grow at once, shrink slowly
    let peak = this.minRange;
    for (const a of this.v) for (const x of a) { const m = Math.abs(x); if (m > peak) peak = m; }
    this.range = peak > this.range ? peak : this.range + (peak - this.range) * 0.03;
    const R = this.range * 1.1, mid = h / 2, sy = (h / 2 - 6) / R;
    const end = this.paused && this.t.length ? this.t[this.t.length - 1] : now;
    const start = end - this.seconds * 1000, sx = w / (this.seconds * 1000);

    // grid
    ctx.strokeStyle = '#2a3140'; ctx.lineWidth = 1; ctx.font = '10px ui-monospace, Menlo, monospace'; ctx.fillStyle = '#6e7681';
    const step = niceStep(R);
    for (let g = -Math.floor(R / step) * step; g <= R; g += step) {
      const y = Math.round(mid - g * sy) + 0.5;
      ctx.globalAlpha = Math.abs(g) < 1e-9 ? 1 : 0.5;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillText(`${+g.toFixed(2)}${g === 0 ? ' ' + this.unit : ''}`, 3, y - 2);
    }
    for (let s = 1; s < this.seconds; s++) {
      const x = Math.round(w - s * 1000 * sx) + 0.5;
      ctx.globalAlpha = 0.25; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); ctx.globalAlpha = 1;
    }

    // lines
    ctx.lineWidth = 1.6; ctx.lineJoin = 'round';
    for (let k = 0; k < 3; k++) {
      const a = this.v[k]; if (!a.length) continue;
      ctx.strokeStyle = COLORS[k]; ctx.beginPath();
      for (let i = 0; i < a.length; i++) {
        const x = (this.t[i] - start) * sx, y = mid - a[i] * sy;
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
  }
}

function niceStep(R) {
  const raw = R / 2, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
}
