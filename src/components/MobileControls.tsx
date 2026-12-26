import React, { useRef, useState } from 'react';
import { Flame, Sparkles, Swords, Wind, ArrowUp } from 'lucide-react';
import { COOLDOWNS } from '../shared/protocol';

interface MobileControlsProps {
  cdAttack: number;
  cdBurst: number;
  cdDash: number;
  ult: number;
  onJoystick: (x: number, y: number) => void;
  onAttack: () => void;
  onBurst: () => void;
  onNova: () => void;
  onJump: () => void;
  onDash: () => void;
}

const JOY_RADIUS = 52;

export const MobileControls: React.FC<MobileControlsProps> = ({
  cdAttack,
  cdBurst,
  cdDash,
  ult,
  onJoystick,
  onAttack,
  onBurst,
  onNova,
  onJump,
  onDash,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const activePointerId = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [joyActive, setJoyActive] = useState(false);

  const updateStick = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > JOY_RADIUS) {
      dx = (dx / dist) * JOY_RADIUS;
      dy = (dy / dist) * JOY_RADIUS;
    }
    setKnob({ x: dx, y: dy });
    onJoystick(dx / JOY_RADIUS, dy / JOY_RADIUS);
  };

  const handlePadDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointerId.current = e.pointerId;
    setJoyActive(true);
    updateStick(e.clientX, e.clientY);
  };

  const handlePadMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    e.stopPropagation();
    updateStick(e.clientX, e.clientY);
  };

  const handlePadUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    e.stopPropagation();
    activePointerId.current = null;
    setJoyActive(false);
    setKnob({ x: 0, y: 0 });
    onJoystick(0, 0);
  };

  const ultReady = ult >= 100;
  const burstPct = Math.max(0, Math.min(1, cdBurst / COOLDOWNS.burst));
  const dashPct = Math.max(0, Math.min(1, cdDash / COOLDOWNS.dash));
  const ringCircumference = 2 * Math.PI * 24;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between px-4 pb-safe sm:px-7">
      {/* Left Thumb Zone: Virtual Joystick */}
      <div
        ref={padRef}
        onPointerDown={handlePadDown}
        onPointerMove={handlePadMove}
        onPointerUp={handlePadUp}
        onPointerCancel={handlePadUp}
        className="pointer-events-auto touch-none-strict relative flex h-32 w-32 items-center justify-center rounded-full border border-white/25 bg-slate-950/55 shadow-lg sm:h-36 sm:w-36"
        aria-label="Movement joystick"
      >
        {/* Subtle cardinal direction notches */}
        <div className="pointer-events-none absolute top-2.5 h-1.5 w-1.5 rounded-full bg-white/35" />
        <div className="pointer-events-none absolute bottom-2.5 h-1.5 w-1.5 rounded-full bg-white/35" />
        <div className="pointer-events-none absolute left-2.5 h-1.5 w-1.5 rounded-full bg-white/35" />
        <div className="pointer-events-none absolute right-2.5 h-1.5 w-1.5 rounded-full bg-white/35" />

        <div
          className={`pointer-events-none h-14 w-14 rounded-full border-2 shadow-md transition-colors ${
            joyActive
              ? 'border-sky-300 bg-sky-500/75'
              : 'border-white/50 bg-white/25'
          }`}
          style={{
            transform: `translate3d(${knob.x}px, ${knob.y}px, 0)`,
          }}
        />
      </div>

      {/* Right Thumb Zone: Combat & Mobility Action Cluster */}
      <div className="pointer-events-auto touch-none-strict relative grid grid-cols-3 items-end gap-2.5 sm:gap-3">
        {/* Ultimate Nova */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onNova();
          }}
          className={`relative flex h-14 w-14 flex-col items-center justify-center rounded-full border-2 text-white shadow-lg transition-transform active:scale-95 ${
            ultReady
              ? 'border-amber-300 bg-amber-500/90 text-slate-950'
              : 'border-white/20 bg-slate-950/65 text-white/50'
          }`}
          aria-label="Celestial Nova Ultimate"
        >
          <Sparkles className="h-5 w-5" />
          <span className="font-mono-num text-[10px] font-bold leading-none mt-0.5">
            {ultReady ? 'NOVA' : `${Math.floor(ult)}%`}
          </span>
        </button>

        {/* Aether Burst */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onBurst();
          }}
          className="relative flex h-14 w-14 flex-col items-center justify-center rounded-full border border-white/25 bg-slate-950/70 text-sky-200 shadow-lg transition-transform active:scale-95"
          aria-label="Aether Burst"
        >
          <svg className="pointer-events-none absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 56 56">
            <circle
              cx="28"
              cy="28"
              r="24"
              fill="none"
              stroke="rgba(56,189,248,0.85)"
              strokeWidth="3"
              strokeDasharray={ringCircumference}
              strokeDashoffset={ringCircumference * (1 - (1 - burstPct))}
            />
          </svg>
          <Flame className={`h-5 w-5 ${cdBurst > 0 ? 'opacity-40' : ''}`} />
          <span className="font-mono-num text-[10px] font-semibold leading-none mt-0.5">
            {cdBurst > 0 ? cdBurst.toFixed(1) : 'Burst'}
          </span>
        </button>

        {/* Dash */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onDash();
          }}
          className="relative flex h-14 w-14 flex-col items-center justify-center rounded-full border border-white/25 bg-slate-950/70 text-emerald-200 shadow-lg transition-transform active:scale-95"
          aria-label="Gale Dash"
        >
          <svg className="pointer-events-none absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 56 56">
            <circle
              cx="28"
              cy="28"
              r="24"
              fill="none"
              stroke="rgba(52,211,153,0.85)"
              strokeWidth="3"
              strokeDasharray={ringCircumference}
              strokeDashoffset={ringCircumference * (1 - (1 - dashPct))}
            />
          </svg>
          <Wind className={`h-5 w-5 ${cdDash > 0 ? 'opacity-40' : ''}`} />
          <span className="font-mono-num text-[10px] font-semibold leading-none mt-0.5">
            {cdDash > 0 ? cdDash.toFixed(1) : 'Dash'}
          </span>
        </button>

        {/* Spacer for balanced ergonomic arc */}
        <div />

        {/* Jump */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onJump();
          }}
          className="flex h-15 w-15 flex-col items-center justify-center rounded-full border border-white/30 bg-slate-900/75 text-white shadow-lg transition-transform active:scale-95"
          aria-label="Jump"
        >
          <ArrowUp className="h-6 w-6" />
          <span className="text-[10px] font-semibold leading-none">Jump</span>
        </button>

        {/* Primary Attack */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onAttack();
          }}
          className={`flex h-18 w-18 flex-col items-center justify-center rounded-full border-2 text-white shadow-xl transition-transform active:scale-92 ${
            cdAttack > 0
              ? 'border-white/30 bg-rose-700/60'
              : 'border-rose-200/80 bg-rose-600/90'
          }`}
          aria-label="Energy Slash Attack"
        >
          <Swords className="h-7 w-7" />
          <span className="text-[11px] font-bold leading-none mt-0.5">Attack</span>
        </button>
      </div>
    </div>
  );
};
