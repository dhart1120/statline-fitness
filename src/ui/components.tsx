import type { ReactNode } from 'react';
import { MAX_RANK } from '../engine/constants';
import type { Prescription } from '../engine/strength';
import type { Exercise, LoggedSet, PlannedExercise } from '../engine/types';

const P = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

export const Icon = {
  dumbbell: (s = 20) => (
    <svg width={s} height={s} viewBox="0 0 24 24" {...P}>
      <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />
    </svg>
  ),
  bolt: (s = 20) => (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="currentColor">
      <path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12L13 2Z" />
    </svg>
  ),
  hourglass: (s = 18) => (
    <svg width={s} height={s} viewBox="0 0 24 24" {...P}>
      <path d="M5 3h14M5 21h14M7 3l10 18M17 3 7 21" />
      <path d="M9.6 21 12 16.7l2.4 4.3z" fill="currentColor" strokeWidth={1} />
    </svg>
  ),
  flame: (s = 20) => (
    <svg width={s} height={s} viewBox="0 0 24 24" {...P}>
      <path d="M12 22c4 0 7-2.8 7-7 0-3.5-2.2-6-4.2-8.3-.4 2-1.4 3.3-2.8 3.8.4-3.2-.8-6.2-3.5-8.5C8.3 6 5 8.8 5 15c0 4.2 3 7 7 7Z" />
      <path d="M12 22c-1.7 0-3-1.2-3-3 0-1.9 1.4-3 3-4.8 1.6 1.8 3 2.9 3 4.8 0 1.8-1.3 3-3 3Z" />
    </svg>
  ),
  clock: (s = 20) => (
    <svg width={s} height={s} viewBox="0 0 24 24" {...P}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  ),
  check: (s = 18) => (
    <svg width={s} height={s} viewBox="0 0 24 24" {...P} strokeWidth={3}>
      <path d="m5 12 5 5 9-10" />
    </svg>
  ),
  back: (s = 22) => (
    <svg width={s} height={s} viewBox="0 0 24 24" {...P}>
      <path d="M15 5 8 12l7 7" />
    </svg>
  ),
  home: (s = 22) => (
    <svg width={s} height={s} viewBox="0 0 24 24" {...P}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4a8 8 0 0 1 8 8" strokeWidth={3} />
    </svg>
  ),
  calendar: (s = 22) => (
    <svg width={s} height={s} viewBox="0 0 24 24" {...P}>
      <rect x="3.5" y="5" width="17" height="15" rx="3" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  ),
  list: (s = 22) => (
    <svg width={s} height={s} viewBox="0 0 24 24" {...P}>
      <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" strokeWidth={2.4} />
    </svg>
  ),
  gear: (s = 22) => (
    <svg width={s} height={s} viewBox="0 0 24 24" {...P}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v3M12 18.5v3M4.2 6.2l2.1 2.1M17.7 15.7l2.1 2.1M2.5 12h3M18.5 12h3M4.2 17.8l2.1-2.1M17.7 8.3l2.1-2.1" />
    </svg>
  ),
};

/**
 * Progress ring: dim track, colored arc, icon in the middle. `expected` (0–1) draws a muted arc
 * up to where the ring would be after today's session.
 */
export function Ring({
  progress,
  expected,
  color,
  size = 84,
  children,
}: {
  progress: number;
  expected?: number;
  color: string;
  size?: number;
  children?: ReactNode;
}) {
  const stroke = size * 0.1;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress));
  const e = Math.max(p, Math.min(1, expected ?? 0));
  return (
    <div className="ring" style={{ width: size, height: size, position: 'relative' }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#2a2a33" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          className={e > p ? 'ring-expected' : undefined}
          opacity={e > p ? undefined : 0}
          strokeDasharray={`${c * e} ${c}`}
          style={{ transition: 'stroke-dasharray .6s ease' }}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          opacity={p > 0 ? 1 : 0}
          strokeDasharray={`${c * p} ${c}`}
          style={{ transition: 'stroke-dasharray .6s ease' }}
        />
      </svg>
      <div className="icon" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
        {children}
      </div>
    </div>
  );
}

export const rankLabel = (rank: number) => `Level ${rank}/${MAX_RANK}`;

export function unit(exercise: Exercise) {
  return exercise.type === 'timed_hold' ? 's' : 'reps';
}

/** The plan's sets and rep range, e.g. "3 × 10–12" or "2 × 30–45s". */
export function rangeText(planned: PlannedExercise, exercise: Exercise): string {
  const range = `${planned.min}${planned.max !== planned.min ? `–${planned.max}` : ''}${exercise.type === 'timed_hold' ? 's' : ''}`;
  return `${planned.sets} × ${range}`;
}

/** One logged set, as in exercise history: "12 @ 190 lb", "45s", "8 @ 50 lb (fail)". */
export function fmtSet(ex: Exercise | undefined, s: LoggedSet): string {
  const v =
    ex?.type === 'timed_hold' || s.seconds !== undefined
      ? `${s.seconds ?? 0}s`
      : `${s.reps ?? 0}${s.load ? ` @ ${s.load} lb` : ''}`;
  return s.failed ? `${v} (fail)` : v;
}

/** Guidance under the exercise name in the logger, one string per line. */
export function rxHint(planned: PlannedExercise, exercise: Exercise, rx: Prescription): string[] {
  const loaded = exercise.type === 'weighted_reps';
  // Last time's weights and reps are the placeholders, so the line shows the plan's range.
  const range = rangeText(planned, exercise);
  if (rx.kind === 'calibration') {
    return [`Target ${range}${loaded ? ' — pick a weight that leaves reps in the tank' : ''}`];
  }
  if (rx.kind === 'jump') {
    return [`Target ${range}`, `You topped the range — go heavier and aim for ${planned.min}+ reps.`];
  }
  // Placeholders are last time as logged; the bonus is measured against the best at this weight.
  const timed = exercise.type === 'timed_hold';
  const unit = timed ? 's' : ' reps';
  // Above the range, reps only count once you're at max load: say so when last time went over.
  const over = loaded && !rx.atMax && rx.targets.some((v) => v > planned.max);
  const credit =
    `${planned.min}${unit} a set is full credit. Beat ${rx.toBeat ?? 0}${unit} total for a bonus` +
    (over ? ` (reps over ${planned.max} don't count).` : '.');
  if (rx.atMax) return [`Target ${range} — at max load, add reps.`, credit];
  return [`Target ${range}`, credit];
}

export function RxTag({ rx }: { rx: Prescription | undefined }) {
  if (!rx) return null;
  if (rx.kind === 'jump') return <span className="tag jump">▲ weight up</span>;
  if (rx.kind === 'calibration') return <span className="tag tag-cal">calibrate</span>;
  if (rx.atMax) return <span className="tag max">max load</span>;
  return null;
}

export function Toast({ title, body, color }: { title: string; body: string; color: string }) {
  return (
    <div className="toast" role="status">
      <Ring progress={0.7} color={color} size={36}>
        {Icon.check(14)}
      </Ring>
      <div>
        <b>{title}</b>
        <span>{body}</span>
      </div>
    </div>
  );
}
