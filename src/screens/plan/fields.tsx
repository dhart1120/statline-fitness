import { type ReactNode, useState } from 'react';
import { Icon } from '../../ui/components';

/** Compact − value + control for small integers. */
export function NumStepper({
  value,
  onChange,
  min = 0,
  max = 999,
  step = 1,
  suffix,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  label: string;
}) {
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  return (
    <div className="num-stepper" aria-label={label}>
      <button type="button" onClick={() => onChange(clamp(value - step))} aria-label={`Decrease ${label}`}>
        −
      </button>
      <input
        inputMode="numeric"
        value={value}
        aria-label={label}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, ''));
          if (!Number.isNaN(n)) onChange(clamp(n));
        }}
      />
      {suffix && <span className="suffix">{suffix}</span>}
      <button type="button" onClick={() => onChange(clamp(value + step))} aria-label={`Increase ${label}`}>
        +
      </button>
    </div>
  );
}

export function PageHead({ title, onBack, right }: { title: ReactNode; onBack: () => void; right?: ReactNode }) {
  return (
    <div className="sheet-head">
      <button className="btn ghost small" onClick={onBack} aria-label="Back">
        {Icon.back(18)}
      </button>
      <h2>{title}</h2>
      {right}
    </div>
  );
}

/** Editable list of short strings (activities, checklist items). */
export function StringList({
  items,
  onChange,
  placeholder,
}: {
  items: string[];
  onChange: (items: string[]) => void;
  placeholder: string;
}) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const v = draft.trim();
    if (!v || items.includes(v)) return;
    onChange([...items, v]);
    setDraft('');
  };
  return (
    <div>
      {items.map((item, i) => (
        <div className="list-row" key={item}>
          <span>{item}</span>
          <button
            className="link"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
            aria-label={`Remove ${item}`}
          >
            Remove
          </button>
        </div>
      ))}
      <div className="list-add">
        <input
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
        <button className="btn ghost small" onClick={add} disabled={!draft.trim()}>
          Add
        </button>
      </div>
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      className={`toggle ${on ? 'on' : ''}`}
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
    >
      <span className="knob" />
      <span className="sr">{label}</span>
    </button>
  );
}
