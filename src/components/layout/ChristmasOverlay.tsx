'use client';

import { useEffect, useState } from 'react';

const CHRISTMAS_STORAGE_KEY = 'crtask_christmas_theme';
export const CHRISTMAS_THEME_EVENT = 'crtask_christmas_change';

export function isChristmasThemeEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return localStorage.getItem(CHRISTMAS_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setChristmasThemeEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CHRISTMAS_STORAGE_KEY, enabled ? 'on' : 'off');
    window.dispatchEvent(new Event(CHRISTMAS_THEME_EVENT));
  } catch {}
}

// Flocos determinísticos para evitar hydration mismatch e garantir boa distribuição
const SNOWFLAKES = [
  { left: '2%', size: 10, duration: 13, delay: -2, opacity: 0.55, drift: '18px', char: '❄' },
  { left: '6%', size: 6, duration: 16, delay: -9, opacity: 0.4, drift: '-14px', char: '•' },
  { left: '10%', size: 12, duration: 11, delay: -4, opacity: 0.5, drift: '22px', char: '❄' },
  { left: '14%', size: 8, duration: 15, delay: -12, opacity: 0.35, drift: '-20px', char: '✦' },
  { left: '19%', size: 11, duration: 12, delay: -6, opacity: 0.5, drift: '16px', char: '❄' },
  { left: '23%', size: 7, duration: 17, delay: -1, opacity: 0.4, drift: '-18px', char: '•' },
  { left: '28%', size: 13, duration: 14, delay: -8, opacity: 0.45, drift: '24px', char: '❄' },
  { left: '33%', size: 9, duration: 12, delay: -3, opacity: 0.38, drift: '-16px', char: '✦' },
  { left: '38%', size: 6, duration: 18, delay: -11, opacity: 0.45, drift: '14px', char: '•' },
  { left: '43%', size: 12, duration: 13, delay: -5, opacity: 0.5, drift: '-22px', char: '❄' },
  { left: '48%', size: 8, duration: 15, delay: -14, opacity: 0.38, drift: '20px', char: '✦' },
  { left: '53%', size: 11, duration: 11, delay: -7, opacity: 0.5, drift: '-15px', char: '❄' },
  { left: '58%', size: 6, duration: 16, delay: -2, opacity: 0.42, drift: '18px', char: '•' },
  { left: '63%', size: 13, duration: 14, delay: -10, opacity: 0.48, drift: '-24px', char: '❄' },
  { left: '68%', size: 9, duration: 12, delay: -4, opacity: 0.35, drift: '15px', char: '✦' },
  { left: '73%', size: 10, duration: 15, delay: -13, opacity: 0.5, drift: '-19px', char: '❄' },
  { left: '78%', size: 7, duration: 17, delay: -6, opacity: 0.4, drift: '21px', char: '•' },
  { left: '83%', size: 12, duration: 13, delay: -9, opacity: 0.52, drift: '-17px', char: '❄' },
  { left: '88%', size: 8, duration: 14, delay: -3, opacity: 0.38, drift: '16px', char: '✦' },
  { left: '93%', size: 11, duration: 12, delay: -11, opacity: 0.48, drift: '-20px', char: '❄' },
  { left: '97%', size: 7, duration: 16, delay: -5, opacity: 0.42, drift: '14px', char: '•' }
];

const BULB_COLORS = ['#ef4444', '#f59e0b', '#10b981', '#38bdf8', '#f43f5e', '#fbbf24'];

export function ChristmasOverlay() {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const sync = () => {
      const active = isChristmasThemeEnabled();
      setEnabled(active);
      if (active) {
        document.documentElement.classList.add('christmas-theme');
      } else {
        document.documentElement.classList.remove('christmas-theme');
      }
    };

    sync();
    window.addEventListener(CHRISTMAS_THEME_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CHRISTMAS_THEME_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  if (!enabled) return null;

  const bulbs = Array.from({ length: 24 }, (_, idx) => ({
    x: 20 + idx * 42,
    y: idx % 2 === 0 ? 11 : 15,
    color: BULB_COLORS[idx % BULB_COLORS.length],
    delay: `${(idx % 4) * 0.6}s`
  }));

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-[60] overflow-hidden select-none"
    >
      {/* Fio sutil de pisca-pisca natalino no topo da tela */}
      <div className="fixed top-0 left-0 right-0 h-7 pointer-events-none opacity-85 dark:opacity-95">
        <svg
          viewBox="0 0 1000 28"
          preserveAspectRatio="none"
          className="w-full h-full overflow-visible"
        >
          <path
            d="M0,2 Q40,14 84,3 T168,3 T252,3 T336,3 T420,3 T504,3 T588,3 T672,3 T756,3 T840,3 T924,3 T1000,2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
            className="text-slate-400/50 dark:text-slate-600/70"
          />
          {bulbs.map((b, i) => (
            <g key={i} transform={`translate(${b.x}, ${b.y})`}>
              <rect x="-1.5" y="-4" width="3" height="3" rx="0.6" fill="#475569" />
              <ellipse
                cx="0"
                cy="2"
                rx="3.2"
                ry="4.6"
                fill={b.color}
                style={{ color: b.color, animationDelay: b.delay }}
                className="christmas-bulb"
              />
            </g>
          ))}
        </svg>
      </div>

      {/* Neve suave caindo pela tela */}
      {SNOWFLAKES.map((flake, i) => (
        <span
          key={i}
          className="christmas-snowflake text-sky-400/70 dark:text-white/75"
          style={
            {
              left: flake.left,
              fontSize: `${flake.size}px`,
              opacity: flake.opacity,
              animationDuration: `${flake.duration}s`,
              animationDelay: `${flake.delay}s`,
              '--snow-drift': flake.drift
            } as React.CSSProperties
          }
        >
          {flake.char}
        </span>
      ))}
    </div>
  );
}

/** Gorro de Papai Noel SVG compacto para encaixar no canto da logo CR Task */
export function SantaHatBadge({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 32"
      fill="none"
      aria-hidden="true"
      className={`pointer-events-none select-none drop-shadow-sm ${className}`}
    >
      {/* Corpo vermelho do gorro */}
      <path
        d="M5 22C7 10 17 4 28 7C25 11 25 16 27 21H5Z"
        fill="#dc2626"
        stroke="#991b1b"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {/* Ponta caída */}
      <path
        d="M27 7C31 8 33 12 31 16"
        stroke="#dc2626"
        strokeWidth="4.2"
        strokeLinecap="round"
      />
      {/* Pompom branco */}
      <circle cx="31.5" cy="17" r="3.4" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1" />
      {/* Barra branca felpuda */}
      <rect x="3" y="19.5" width="26" height="6.2" rx="3.1" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1" />
    </svg>
  );
}
