import type { AppCtx } from '../../App';
import { store } from '../../data/store';
import type { StaminaDay, Weekday } from '../../engine/types';
import { NumStepper, PageHead, StringList, Toggle } from './fields';
import { WD_SHORT } from './PlanScreen';

const DEFAULT: StaminaDay = { targetMin: 30, activities: ['Cardio'], checklist: [] };

export function StaminaEditor({ block, weekday, onBack }: AppCtx & { weekday: Weekday; onBack: () => void }) {
  const day = block.staminaDays[weekday] ?? DEFAULT;
  const save = (patch: Partial<StaminaDay>) =>
    store.updateBlock(block.id, { staminaDays: { ...block.staminaDays, [weekday]: { ...day, ...patch } } });

  return (
    <>
      <PageHead title={`${WD_SHORT[weekday]} cardio`} onBack={onBack} />
      <p className="note">Changes apply to future sessions. Logged cardio keeps the targets it was done with.</p>

      <div className="card">
        <div className="form-row">
          <label>Target</label>
          <NumStepper
            label="Target minutes"
            value={day.targetMin}
            min={5}
            max={240}
            step={5}
            suffix="min"
            onChange={(v) =>
              save({ targetMin: v, maxMin: day.maxMin !== undefined ? Math.max(v + 5, day.maxMin) : undefined })
            }
          />
        </div>
        <div className="form-row">
          <label>
            Bonus for extra time
            <small className="note" style={{ display: 'block' }}>
              Off for easy days
            </small>
          </label>
          <Toggle
            label="Bonus for extra time"
            on={day.maxMin !== undefined}
            onChange={(v) => save({ maxMin: v ? day.targetMin + 10 : undefined })}
          />
        </div>
        {day.maxMin !== undefined && (
          <div className="form-row">
            <label>Bonus up to</label>
            <NumStepper
              label="Bonus cap minutes"
              value={day.maxMin}
              min={day.targetMin + 5}
              max={300}
              step={5}
              suffix="min"
              onChange={(v) => save({ maxMin: v })}
            />
          </div>
        )}
        <div className="form-row" style={{ alignItems: 'flex-start' }}>
          <label htmlFor="note">Note</label>
          <input
            id="note"
            value={day.note ?? ''}
            placeholder="e.g. Zone 2"
            style={{ width: 200, textAlign: 'left' }}
            onChange={(e) => save({ note: e.target.value || undefined })}
          />
        </div>
      </div>

      <div className="section-label">Activities</div>
      <div className="card">
        <StringList
          items={day.activities}
          onChange={(activities) => save({ activities })}
          placeholder="Add activity (e.g. Rower)"
        />
      </div>

      <div className="section-label">Also today — required for full credit</div>
      <div className="card">
        <StringList
          items={day.checklist}
          onChange={(checklist) => save({ checklist })}
          placeholder="Add item (e.g. 10 min mobility)"
        />
      </div>
    </>
  );
}
