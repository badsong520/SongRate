const PALETTES = [
  ["#1b1030", "#ff4d8d", "#7c5cff"],
  ["#071820", "#2ee6a6", "#1f8fff"],
  ["#201208", "#ffb347", "#ff5e3a"],
  ["#101018", "#f4f1ea", "#8ea0b8"],
  ["#14081c", "#d16bff", "#ff7ab6"],
  ["#07140f", "#9dff6a", "#2ad4c7"],
];

export function svgCoverDataUrl(title: string, artist: string, seed: number): string {
  const palette = PALETTES[Math.abs(seed) % PALETTES.length]!;
  const initials = (title.trim()[0] || "S").toUpperCase();
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${palette[0]}"/>
      <stop offset="55%" stop-color="${palette[1]}"/>
      <stop offset="100%" stop-color="${palette[2]}"/>
    </linearGradient>
  </defs>
  <rect width="640" height="640" fill="url(#g)"/>
  <circle cx="470" cy="150" r="120" fill="rgba(255,255,255,0.12)"/>
  <circle cx="140" cy="500" r="160" fill="rgba(0,0,0,0.18)"/>
  <text x="56" y="360" fill="white" font-size="180" font-family="Georgia, serif">${escapeXml(initials)}</text>
  <text x="56" y="540" fill="rgba(255,255,255,0.88)" font-size="36" font-family="sans-serif">${escapeXml(title.slice(0, 16))}</text>
  <text x="56" y="586" fill="rgba(255,255,255,0.62)" font-size="26" font-family="sans-serif">${escapeXml(artist.slice(0, 18))}</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
