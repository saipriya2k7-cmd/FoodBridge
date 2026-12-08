import React, { useEffect, useState } from 'react';

export const APP_LOGO_SRC = '/assets/aistudio/Screenshot_2026-12-07_220044_a9903415.png';

let cachedTransparentLogoUrl: string | null = null;
let pendingPromise: Promise<string> | null = null;

function buildTransparentLogo(): Promise<string> {
  if (cachedTransparentLogoUrl) {
    return Promise.resolve(cachedTransparentLogoUrl);
  }
  if (pendingPromise) {
    return pendingPromise;
  }

  pendingPromise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(APP_LOGO_SRC);
          return;
        }
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, w, h);
        const data = imageData.data;

        let minX = w;
        let minY = h;
        let maxX = 0;
        let maxY = 0;

        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = (y * w + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const maxC = Math.max(r, g, b);
            const minC = Math.min(r, g, b);
            const sat = maxC - minC;
            const lum = (r + g + b) / 3;

            // Background is neutral white/gray vignette (low chroma, bright).
            // Logo strokes are either dark espresso brown or saturated golden amber.
            const darkScore = (168 - lum) / 48;
            const colorScore = (sat - 14) / 34;
            const fgScore = Math.max(0, Math.min(1, Math.max(darkScore, colorScore)));

            const newAlpha = Math.round(fgScore * 255);
            data[idx + 3] = newAlpha;

            if (newAlpha > 16) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }

        ctx.putImageData(imageData, 0, 0);

        if (maxX > minX && maxY > minY) {
          const pad = 4;
          const sx = Math.max(0, minX - pad);
          const sy = Math.max(0, minY - pad);
          const sw = Math.min(w - sx, maxX - minX + 1 + pad * 2);
          const sh = Math.min(h - sy, maxY - minY + 1 + pad * 2);

          const outCanvas = document.createElement('canvas');
          outCanvas.width = sw;
          outCanvas.height = sh;
          const outCtx = outCanvas.getContext('2d');
          if (outCtx) {
            outCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
            const url = outCanvas.toDataURL('image/png');
            cachedTransparentLogoUrl = url;
            resolve(url);
            return;
          }
        }

        const fallbackUrl = canvas.toDataURL('image/png');
        cachedTransparentLogoUrl = fallbackUrl;
        resolve(fallbackUrl);
      } catch {
        resolve(APP_LOGO_SRC);
      }
    };
    img.onerror = () => resolve(APP_LOGO_SRC);
    img.src = APP_LOGO_SRC;
  });

  return pendingPromise;
}

interface AppLogoProps {
  variant?: 'badge' | 'showcase';
  className?: string;
}

export function AppLogo({ variant = 'badge', className = '' }: AppLogoProps) {
  const [logoSrc, setLogoSrc] = useState<string>(cachedTransparentLogoUrl || APP_LOGO_SRC);

  useEffect(() => {
    let active = true;
    if (!cachedTransparentLogoUrl) {
      buildTransparentLogo().then((url) => {
        if (active) setLogoSrc(url);
      });
    }
    return () => {
      active = false;
    };
  }, []);

  const isProcessed = logoSrc !== APP_LOGO_SRC;

  if (variant === 'showcase') {
    return (
      <div className={`flex items-center justify-center select-none ${className}`}>
        <img
          src={logoSrc}
          alt="FoodBridge Logo"
          className={`w-full h-full object-contain ${isProcessed ? '' : 'logo-blend scale-[1.2]'}`}
        />
      </div>
    );
  }

  return (
    <div className={`flex items-center justify-center shrink-0 select-none ${className}`}>
      <img
        src={logoSrc}
        alt="FoodBridge Logo"
        className={`w-full h-full object-contain ${isProcessed ? '' : 'logo-blend scale-[1.25]'}`}
      />
    </div>
  );
}
