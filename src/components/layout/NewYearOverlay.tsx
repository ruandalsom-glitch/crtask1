'use client';

import { useEffect, useState } from 'react';

const NEWYEAR_STORAGE_KEY = 'crtask_newyear_theme';
export const NEWYEAR_THEME_EVENT = 'crtask_newyear_change';

export function isNewYearThemeEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return localStorage.getItem(NEWYEAR_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setNewYearThemeEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(NEWYEAR_STORAGE_KEY, enabled ? 'on' : 'off');
    window.dispatchEvent(new Event(NEWYEAR_THEME_EVENT));
  } catch {}
}

// Confetes e brilhos dourados/prateados determinísticos (sem hydration mismatch)
const CONFETTI_ITEMS = [
  { left: '3%', size: 10, duration: 12, delay: -2, opacity: 0.65, drift: '20px', char: '✦', color: '#f59e0b' },
  { left: '7%', size: 7, duration: 15, delay: -8, opacity: 0.5, drift: '-16px', char: '•', color: '#fbbf24' },
  { left: '12%', size: 11, duration: 11, delay: -4, opacity: 0.6, drift: '22px', char: '✧', color: '#eab308' },
  { left: '17%', size: 8, duration: 14, delay: -11, opacity: 0.45, drift: '-18px', char: '◆', color: '#94a3b8' },
  { left: '22%', size: 10, duration: 13, delay: -6, opacity: 0.6, drift: '16px', char: '✦', color: '#f59e0b' },
  { left: '27%', size: 7, duration: 16, delay: -1, opacity: 0.48, drift: '-14px', char: '•', color: '#fde68a' },
  { left: '32%', size: 12, duration: 12, delay: -9, opacity: 0.55, drift: '24px', char: '✧', color: '#fbbf24' },
  { left: '37%', size: 8, duration: 14, delay: -3, opacity: 0.45, drift: '-16px', char: '◆', color: '#38bdf8' },
  { left: '43%', size: 10, duration: 13, delay: -10, opacity: 0.6, drift: '18px', char: '✦', color: '#f59e0b' },
  { left: '48%', size: 7, duration: 17, delay: -5, opacity: 0.48, drift: '-20px', char: '•', color: '#e2e8f0' },
  { left: '54%', size: 11, duration: 11, delay: -12, opacity: 0.62, drift: '15px', char: '✧', color: '#fbbf24' },
  { left: '59%', size: 8, duration: 15, delay: -7, opacity: 0.45, drift: '-17px', char: '◆', color: '#a855f7' },
  { left: '64%', size: 10, duration: 12, delay: -2, opacity: 0.58, drift: '20px', char: '✦', color: '#eab308' },
  { left: '70%', size: 7, duration: 16, delay: -9, opacity: 0.46, drift: '-15px', char: '•', color: '#fde68a' },
  { left: '75%', size: 12, duration: 13, delay: -4, opacity: 0.58, drift: '22px', char: '✧', color: '#f59e0b' },
  { left: '80%', size: 8, duration: 15, delay: -11, opacity: 0.44, drift: '-19px', char: '◆', color: '#94a3b8' },
  { left: '85%', size: 10, duration: 12, delay: -6, opacity: 0.6, drift: '17px', char: '✦', color: '#fbbf24' },
  { left: '91%', size: 9, duration: 14, delay: -3, opacity: 0.52, drift: '-16px', char: '✧', color: '#f59e0b' },
  { left: '96%', size: 7, duration: 16, delay: -8, opacity: 0.48, drift: '14px', char: '•', color: '#fde68a' }
];

const LIGHT_COLORS = ['#f59e0b', '#fde68a', '#fbbf24', '#e2e8f0', '#fcd34d', '#38bdf8'];

export function NewYearOverlay() {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const sync = () => {
      const active = isNewYearThemeEnabled();
      setEnabled(active);
      if (active) {
        document.documentElement.classList.add('newyear-theme');
      } else {
        document.documentElement.classList.remove('newyear-theme');
      }
    };

    sync();
    window.addEventListener(NEWYEAR_THEME_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(NEWYEAR_THEME_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  if (!enabled) return null;

  const lights = Array.from({ length: 24 }, (_, idx) => ({
    x: 20 + idx * 42,
    y: idx % 2 === 0 ? 10 : 14,
    color: LIGHT_COLORS[idx % LIGHT_COLORS.length],
    delay: `${(idx % 5) * 0.45}s`
  }));

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-[60] overflow-hidden select-none"
    >
      {/* Cordão dourado/champagne de luzes cintilantes no topo */}
      <div className="fixed top-0 left-0 right-0 h-7 pointer-events-none opacity-85 dark:opacity-95">
        <svg
          viewBox="0 0 1000 28"
          preserveAspectRatio="none"
          className="w-full h-full overflow-visible"
        >
          <path
            d="M0,2 Q40,13 84,3 T168,3 T252,3 T336,3 T420,3 T504,3 T588,3 T672,3 T756,3 T840,3 T924,3 T1000,2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.1"
            className="text-amber-400/50 dark:text-amber-300/40"
          />
          {lights.map((b, i) => (
            <g key={i} transform={`translate(${b.x}, ${b.y})`}>
              <circle
                cx="0"
                cy="1"
                r="3.2"
                fill={b.color}
                style={{ color: b.color, animationDelay: b.delay }}
                className="newyear-twinkle"
              />
            </g>
          ))}
        </svg>
      </div>

      {/* Confetes e brilhos dourados/prateados caindo suavemente */}
      {CONFETTI_ITEMS.map((item, i) => (
        <span
          key={i}
          className="newyear-confetti"
          style={
            {
              left: item.left,
              fontSize: `${item.size}px`,
              color: item.color,
              opacity: item.opacity,
              animationDuration: `${item.duration}s`,
              animationDelay: `${item.delay}s`,
              '--confetti-drift': item.drift
            } as React.CSSProperties
          }
        >
          {item.char}
        </span>
      ))}
    </div>
  );
}

/** Estrela / brilho dourado de Ano Novo para encaixar no canto da logo CR Task */
export function NewYearSparkleBadge({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={`pointer-events-none select-none drop-shadow-sm ${className}`}
    >
      <path
        d="M14 2L16.8 10.2L25 13L16.8 15.8L14 24L11.2 15.8L3 13L11.2 10.2L14 2Z"
        fill="#fbbf24"
        stroke="#d97706"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <circle cx="22.5" cy="5.5" r="2" fill="#fde68a" />
      <circle cx="5.5" cy="21.5" r="1.4" fill="#fef3c7" />
    </svg>
  );
}
