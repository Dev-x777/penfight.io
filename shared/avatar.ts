const PALETTES = [
  ['#0ea5e9', '#0369a1'],
  ['#ec4899', '#9d174d'],
  ['#f59e0b', '#b45309'],
  ['#8b5cf6', '#5b21b6'],
  ['#10b981', '#047857'],
  ['#f43f5e', '#be123c'],
  ['#06b6d4', '#0e7490'],
];

function hashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function generateAvatarDataUri(seed: string, isBot = false): string {
  const hash = hashStr(seed || 'penfight');
  const [c1, c2] = PALETTES[hash % PALETTES.length];

  if (isBot) {
    const eyeColor = hash % 2 === 0 ? '#22d3ee' : '#fde047';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs>
      <rect width="80" height="80" rx="18" fill="url(#g)"/>
      <rect x="37" y="9" width="6" height="11" rx="3" fill="#e2e8f0"/>
      <circle cx="40" cy="9" r="5" fill="${eyeColor}"/>
      <rect x="17" y="21" width="46" height="40" rx="12" fill="#0f172a" stroke="#e2e8f0" stroke-width="2.5"/>
      <circle cx="31" cy="38" r="5.5" fill="${eyeColor}"/>
      <circle cx="49" cy="38" r="5.5" fill="${eyeColor}"/>
      <rect x="27" y="49" width="26" height="5" rx="2.5" fill="#94a3b8"/>
    </svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }

  const initials = (seed || 'PF')
    .replace(/[^a-zA-Z0-9 ]/g, ' ')
    .trim()
    .split(/\s+/)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('')
    .slice(0, 2) || 'PF';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs>
    <rect width="80" height="80" rx="18" fill="url(#g)"/>
    <circle cx="62" cy="18" r="14" fill="rgba(255,255,255,0.12)"/>
    <circle cx="16" cy="66" r="18" fill="rgba(0,0,0,0.14)"/>
    <text x="40" y="48" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-weight="800" font-size="28" fill="#ffffff">${initials}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
