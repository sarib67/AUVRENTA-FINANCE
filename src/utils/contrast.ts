function srgbChannelToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function hexToRelativeLuminance(hex: string): number {
  const clean = hex.replace('#', '').trim();
  const normalized =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  const r = parseInt(normalized.slice(0, 2), 16);
  const g = parseInt(normalized.slice(2, 4), 16);
  const b = parseInt(normalized.slice(4, 6), 16);
  return (
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  );
}

export function getContrastRatio(fgHex: string, bgHex: string): number {
  const l1 = hexToRelativeLuminance(fgHex);
  const l2 = hexToRelativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

export const AURELIS_WCAG_PAIRS = [
  { name: 'Light primary text on canvas', fg: '#171717', bg: '#F5F5F3', minRatio: 4.5 },
  { name: 'Light secondary text on canvas', fg: '#636363', bg: '#F5F5F3', minRatio: 4.5 },
  { name: 'Light secondary text on white card', fg: '#636363', bg: '#FFFFFF', minRatio: 4.5 },
  { name: 'Light success text on white card', fg: '#186F50', bg: '#FFFFFF', minRatio: 4.5 },
  { name: 'Light danger text on white card', fg: '#B83232', bg: '#FFFFFF', minRatio: 4.5 },
  { name: 'Light warning text on white card', fg: '#8F610C', bg: '#FFFFFF', minRatio: 4.5 },
  { name: 'Dark primary text on canvas', fg: '#F5F5F5', bg: '#101010', minRatio: 4.5 },
  { name: 'Dark secondary text on card', fg: '#A3A3A3', bg: '#191919', minRatio: 4.5 },
  { name: 'Dark secondary text on surface', fg: '#A3A3A3', bg: '#222222', minRatio: 4.5 },
  { name: 'Dark success text on card', fg: '#54C99A', bg: '#191919', minRatio: 4.5 },
  { name: 'Dark danger text on card', fg: '#F07878', bg: '#191919', minRatio: 4.5 },
] as const;
