import { DEFAULT_GLASS_CONFIG } from './glassConfig';

const FALLBACK_ACCENTS = [
  '#a1a1aa',
  '#93c5fd',
  '#a5b4fc',
  '#c4b5fd',
  '#f0abfc',
  '#fda4af',
  '#fdba74',
  '#86efac',
  '#5eead4',
] as const;

export function deterministicAccentFromSeed(seed: string): string {
  if (!seed) {
    return DEFAULT_GLASS_CONFIG.accentColor;
  }
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_ACCENTS[hash % FALLBACK_ACCENTS.length];
}

function rgbToMutedHex(r: number, g: number, b: number): string {
  // Keep luminance balanced so specular accents stay refined and never neon
  const mix = (channel: number) => {
    const lifted = Math.round(channel * 0.72 + 255 * 0.28);
    return Math.max(84, Math.min(235, lifted));
  };
  const hr = mix(r).toString(16).padStart(2, '0');
  const hg = mix(g).toString(16).padStart(2, '0');
  const hb = mix(b).toString(16).padStart(2, '0');
  return `#${hr}${hg}${hb}`;
}

export async function extractCoverAccentColor(
  coverUrl: string,
  fallbackSeed = ''
): Promise<string> {
  const fallback = deterministicAccentFromSeed(fallbackSeed || coverUrl);

  if (
    !coverUrl ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return fallback;
  }

  return await new Promise<string>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';

    let settled = false;
    const finish = (hex: string) => {
      if (!settled) {
        settled = true;
        resolve(hex);
      }
    };

    const timer = window.setTimeout(() => finish(fallback), 2500);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        const size = 24;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          finish(fallback);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        let totalWeight = 0;
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 120) continue;

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const saturation = max === 0 ? 0 : (max - min) / max;
          const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

          // Prefer vivid mid-tones over near-black or near-white pixels
          if (luminance < 0.08 || luminance > 0.94) continue;
          const weight = 0.25 + saturation * 1.75;
          sumR += r * weight;
          sumG += g * weight;
          sumB += b * weight;
          totalWeight += weight;
        }

        if (totalWeight <= 0) {
          finish(fallback);
          return;
        }

        finish(
          rgbToMutedHex(
            sumR / totalWeight,
            sumG / totalWeight,
            sumB / totalWeight
          )
        );
      } catch {
        // SecurityError when remote CDN lacks CORS headers -> safe fallback
        finish(fallback);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      finish(fallback);
    };

    img.src = coverUrl;
  });
}
