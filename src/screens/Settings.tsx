import type { AppCtx } from '../App';
import { cloudEnabled, currentUser, signOut } from '../data/firebase';
import { store } from '../data/store';
import { localDate } from '../engine/dates';
import { testingTools } from '../flags';
import { RemindersSettings } from './RemindersSettings';

export function SettingsScreen({ data, block }: AppCtx) {
  const p = data.profile;
  const override = p.clockOverride;

  const download = () => {
    const blob = new Blob([store.exportJson()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `statline-${localDate()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <>
      <header className="header">
        <h1>Settings</h1>
      </header>

      {cloudEnabled && (
        <>
          <div className="section-label">Account</div>
          <div className="card">
            <div className="detail-row" style={{ paddingTop: 0 }}>
              <span>Signed in as</span>
              <span>{currentUser()?.email}</span>
            </div>
            <button
              className="btn ghost small"
              onClick={() => confirm('Sign out? Your data stays in your account.') && signOut()}
            >
              Sign out
            </button>
          </div>
        </>
      )}

      <div className="section-label">Profile</div>
      <div className="card">
        <div className="form-row">
          <label htmlFor="name">Name</label>
          <input id="name" value={p.name} onChange={(e) => store.updateProfile({ name: e.target.value })} />
        </div>
      </div>

      <div className="section-label">Workout window</div>
      <div className="card">
        <div className="form-row">
          <label htmlFor="ws">Opens</label>
          <input
            id="ws"
            type="time"
            value={p.windowStart}
            onChange={(e) => store.updateProfile({ windowStart: e.target.value })}
          />
        </div>
        <div className="form-row">
          <label htmlFor="we">Closes</label>
          <input
            id="we"
            type="time"
            value={p.windowEnd}
            onChange={(e) => store.updateProfile({ windowEnd: e.target.value })}
          />
        </div>
      </div>

      <div className="section-label">Plan</div>
      <div className="card">
        <div className="form-row">
          <label htmlFor="start">{block.name} start date</label>
          <input
            id="start"
            type="date"
            value={block.startDate}
            onChange={(e) => e.target.value && store.updateBlock(block.id, { startDate: e.target.value })}
          />
        </div>
        {block.notes?.map((n) => (
          <p className="note" key={n}>
            {n}
          </p>
        ))}
      </div>

      {testingTools && (
        <>
          <div className="section-label">Testing</div>
          <div className="card">
            <div className="form-row">
              <label htmlFor="ov">Pretend date/time</label>
              <input
                id="ov"
                type="checkbox"
                checked={!!override}
                onChange={(e) =>
                  store.updateProfile({
                    clockOverride: e.target.checked ? { date: localDate(), time: '08:00' } : undefined,
                  })
                }
              />
            </div>
            {override && (
              <>
                <div className="form-row">
                  <label htmlFor="ovd">Date</label>
                  <input
                    id="ovd"
                    type="date"
                    value={override.date}
                    onChange={(e) =>
                      e.target.value && store.updateProfile({ clockOverride: { ...override, date: e.target.value } })
                    }
                  />
                </div>
                <div className="form-row">
                  <label htmlFor="ovt">Time</label>
                  <input
                    id="ovt"
                    type="time"
                    value={override.time}
                    onChange={(e) =>
                      e.target.value && store.updateProfile({ clockOverride: { ...override, time: e.target.value } })
                    }
                  />
                </div>
              </>
            )}
          </div>
        </>
      )}

      <RemindersSettings profile={p} />

      <div className="section-label">Data</div>
      <div className="card">
        <p className="note" style={{ marginTop: 0 }}>
          {cloudEnabled
            ? 'Saved to your account and synced across your devices. Works offline and catches up when you’re back online.'
            : import.meta.env.DEV
              ? 'Local dev data — stored in this browser only. Your account isn’t touched.'
              : 'Stored in this browser only (local mode).'}
        </p>
        <div className="ex-tools">
          <button className="btn ghost small" onClick={download}>
            Export JSON
          </button>
          <button
            className="btn ghost small"
            style={{ color: 'var(--bad)' }}
            onClick={() => confirm('Erase all sessions and reset to the Phase 1 sample?') && store.reset()}
          >
            Reset all data
          </button>
        </div>
      </div>
    </>
  );
}
