/** A district's middle, for its flow arrows: the area centroid of its ring holding the most of `pts` (the
 * neighborhoods' points), so District 4's Farallon Islands ring is passed over, then of its largest ring. */
export function ringCenter(rings, pts = []) {
  const inRing = (r, p) => {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
    }
    return c;
  };
  let best = null, bestK = [-1, 0];
  for (const r of rings || []) {
    let a = 0, x = 0, y = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const f = r[j][0] * r[i][1] - r[i][0] * r[j][1];
      a += f; x += (r[j][0] + r[i][0]) * f; y += (r[j][1] + r[i][1]) * f;
    }
    const k = [pts.filter((p) => inRing(r, p)).length, Math.abs(a)];
    if (k[0] > bestK[0] || (k[0] === bestK[0] && k[1] > bestK[1])) { bestK = k; best = [x / (3 * a), y / (3 * a)]; }
  }
  return best && best.map((v) => Math.round(1e5 * v) / 1e5);
}
