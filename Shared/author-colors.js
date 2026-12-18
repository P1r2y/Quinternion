export const authorColors = [
  '#346bc7',
  '#0b8978',
  '#ad4c92',
  '#c7642a',
  '#8056c7',
  '#4a893b',
  '#ca4658',
  '#347e9c',
];
export const validColor = (value) => typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value);
export function foreground(shade) {
  const [r, g, b] = shade.slice(1).match(/../g).map((v) => parseInt(v, 16));
  return r * 299 + g * 587 + b * 114 > 158000 ? '#161616' : '#fff';
}
export function defaultColor(id) {
  const hash = Array.from(id).reduce((seed, ch) => (seed * 31 + ch.charCodeAt(0)) >>> 0, 0);
  return authorColors[hash % authorColors.length];
}
function distance(a, b) {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
  return ((x >> 16) - (y >> 16)) ** 2 +
    (((x >> 8) & 255) - ((y >> 8) & 255)) ** 2 + ((x & 255) - (y & 255)) ** 2;
}

function automaticColor(id, used) {
  const preferred = defaultColor(id);
  if (!used.size) return preferred;
  let best, separation = 0;
  for (const candidate of [preferred, ...authorColors]) {
    if (used.has(candidate)) continue;
    let nearest = Infinity;
    for (const other of used) nearest = Math.min(nearest, distance(candidate, other));
    if (candidate === preferred && nearest >= 90 ** 2) return preferred;
    if (nearest > separation) {
      best = candidate;
      separation = nearest;
    }
  }
  if (best) return best;
  // More members than swatches. An odd step visits distinct RGB triples.
  for (let i = 1; i <= used.size + 1; i++) {
    const hue = '#' + ((i * 0x9e3779) & 0xffffff).toString(16).padStart(6, '0');
    if (!used.has(hue)) return hue;
  }
}

// All clients see the same device IDs, but in different orders. Reserve the
// explicit choices first, then resolve ties and defaults in stable ID order.
export function assignColors(people) {
  const sorted = [...people].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const used = new Set();
  for (const person of sorted) {
    const choice = person.preferred;
    person.fixed = !!choice && !used.has(choice);
    person.color = person.fixed ? choice : '';
    if (person.fixed) used.add(choice);
  }
  for (const person of sorted) {
    if (person.fixed) continue;
    person.color = automaticColor(person.id, used);
    used.add(person.color);
  }
}

const prefix = 'data:image/webp;base64,';
// A WebP RIFF extension chunk is ignored by normal image viewers. Its eight
// bytes describe a photo/initial, auto/manual choice and RGB. The original
// cropped image stays in local storage. Only the online card gets this chunk.
const chunk = 'SHYC\x08\x00\x00\x00';
function initial(name, shade) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 72;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 72, 72);
  ctx.fillStyle = foreground(shade);
  ctx.font = '38px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(Array.from(name.trim())[0] || '作', 36, 38);
  return canvas.toDataURL('image/webp', 0.85);
}
function readWebp(uri) {
  if (typeof uri !== 'string' || uri.length > 36000 || !uri.startsWith(prefix)) return '';
  try {
    const data = atob(uri.slice(prefix.length));
    if (data.startsWith('RIFF') && data.slice(8, 12) === 'WEBP' &&
        data.slice(4, 8) === sizeBytes(data.length - 8)) return data;
  } catch {}
  return '';
}
function sizeBytes(n) {
  return String.fromCharCode(n & 255, (n >>> 8) & 255, 0, 0);
}
export function onlineCard({ name, avatar, color }, id) {
  const image = avatar || initial(name, color || defaultColor(id));
  const data = readWebp(image);
  if (!data || image.length + 24 > 36000) return { name, avatar };
  const meta = chunk + (avatar ? 'p' : 'i') + (color ? 'm' + color.slice(1) : 'a000000');
  const tagged = 'RIFF' + sizeBytes(data.length + meta.length - 8) + data.slice(8) + meta;
  return { name, avatar: prefix + btoa(tagged) };
}
export function readCard(avatar) {
  const tail = readWebp(avatar).slice(-16);
  const data = tail.slice(8);
  if (!tail.startsWith(chunk) || !/^[pi][am][a-f0-9]{6}$/i.test(data))
    return { avatar: avatar || '', preferred: '', modern: false };
  return {
    avatar: data[0] === 'p' ? avatar : '',
    preferred: data[1] === 'm' ? '#' + data.slice(2).toLowerCase() : '',
    modern: true,
  };
}
