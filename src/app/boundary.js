// Mirror FarmStore's field-scale estimate. The server validates every saved ring.
const scale = 1e7;
const side = (a, b, c) => (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]);
const separate = (a,b,c,d) => [0,1].some(k =>
  Math.max(a[k],b[k]) < Math.min(c[k],d[k]) || Math.max(c[k],d[k]) < Math.min(a[k],b[k]));

export function draftArea(points) {
  if (!points || points.length < 3 || points.length > 200) return null;
  const ring = points.map(p => p.map(coord => Math.round(coord * scale)));
  const n = ring.length;
  if (new Set(ring.map(p => p.join(','))).size !== n) return null;
  for (const axis of [0, 1]) {
    const values = ring.map(p => p[axis]);
    if (Math.max(...values) - Math.min(...values) > scale) return null;
  }
  let twice = 0;
  for (let i = 0; i < n; i++) {
    const prev = ring[(i+n-1)%n], a = ring[i], b = ring[(i+1)%n];
    if (!side(prev,a,b) && (prev[0]-a[0])*(b[0]-a[0]) + (prev[1]-a[1])*(b[1]-a[1]) >= 0) return null;
    for (let j = i+2; j < n; j++) {
      if (!i && j === n-1) continue;
      const c = ring[j], d = ring[(j+1)%n];
      if (separate(a,b,c,d)) continue;
      if (side(a,b,c)*side(a,b,d) <= 0 && side(c,d,a)*side(c,d,b) <= 0) return null;
    }
    twice += side(ring[0], a, b);
  }
  const latitude = ring.reduce((total,p) => total + p[0], 0) / (n * scale);
  const metres = Math.round(Math.abs(twice) / (2*scale*scale) * 111320 * 110540 * Math.cos(latitude*Math.PI/180));
  return metres > 0 && metres <= 1e9 ? metres / 10000 : null;
}

export function areaLabel(ha, locale) {
  const fmt = new Intl.NumberFormat(locale === 'bn' ? 'bn-IN' : 'en-IN', { maximumFractionDigits: 4 });
  const acres = ha * 2.471054;
  return locale === 'bn'
    ? `প্রায় ${fmt.format(ha)} হেক্টর · ${fmt.format(Math.round(ha * 10000))} বর্গমিটার · ${fmt.format(acres)} একর`
    : `About ${fmt.format(ha)} ha · ${fmt.format(Math.round(ha * 10000))} m² · ${fmt.format(acres)} acres`;
}
