import { useEffect, useMemo, useState } from 'react';
import { setBadge } from './data/push';
import { useAppData } from './data/store';
import { useClock } from './data/useClock';
import { computeBlockState } from './engine/block';
import { openStatsToday } from './engine/reminders';
import type { Stat } from './engine/types';
import { HistoryScreen } from './screens/History';
import { LogStamina } from './screens/LogStamina';
import { LogStrength } from './screens/LogStrength';
import { PlanScreen } from './screens/plan/PlanScreen';
import { SettingsScreen } from './screens/Settings';
import { TodayScreen } from './screens/Today';
import { Icon, Toast } from './ui/components';

type Tab = 'today' | 'history' | 'plan' | 'settings';
/** What the logger is open on: a stat on a day, optionally editing an existing session. */
export interface LogTarget {
  stat: Stat;
  blockId: string;
  date: string;
  sessionId?: string;
}
export interface ToastMsg {
  title: string;
  body: string;
  stat: Stat;
}

export default function App() {
  const data = useAppData();
  const clock = useClock(data.profile);
  const [tab, setTab] = useState<Tab>('today');
  const [logging, setLogging] = useState<LogTarget | null>(null);
  const [toast, setToast] = useState<ToastMsg | null>(null);

  const block = data.blocks.find((b) => b.id === data.activeBlockId)!;
  const exercises = useMemo(() => Object.fromEntries(data.exercises.map((e) => [e.id, e])), [data.exercises]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: recompute when the clock's day or minute changes, not on every new clock object
  const state = useMemo(
    () => computeBlockState(block, data.sessions, exercises, clock, data.profile.windowEnd),
    [block, data.sessions, exercises, clock.today, clock.minutes, data.profile.windowEnd],
  );

  // The Home Screen badge counts today's open sessions; logging the last one clears it.
  const openToday = openStatsToday(state, clock.today).length;
  useEffect(() => setBadge(openToday), [openToday]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(id);
  }, [toast]);

  const ctx = { data, block, exercises, state, clock };
  const openLog = (target: LogTarget) => {
    setLogging(target);
    window.scrollTo(0, 0);
  };
  const logBlock = logging ? data.blocks.find((b) => b.id === logging.blockId) : undefined;
  const logCtx = logBlock && {
    ...ctx,
    block: logBlock,
    state:
      logBlock.id === block.id
        ? state
        : computeBlockState(logBlock, data.sessions, exercises, clock, data.profile.windowEnd),
    date: logging!.date,
    existing: data.sessions.find((s) => s.id === logging!.sessionId),
  };
  const closeLog = () => {
    setLogging(null);
    window.scrollTo(0, 0);
  };

  return (
    <>
      {toast && (
        <Toast
          title={toast.title}
          body={toast.body}
          color={toast.stat === 'strength' ? 'var(--strength)' : 'var(--stamina)'}
        />
      )}
      {logCtx && logging!.stat === 'strength' && <LogStrength {...logCtx} onClose={closeLog} onDone={setToast} />}
      {logCtx && logging!.stat === 'stamina' && <LogStamina {...logCtx} onClose={closeLog} onDone={setToast} />}
      {/* Kept mounted (just hidden) while logging so screens keep their place. */}
      <div style={{ display: logCtx ? 'none' : undefined }}>
        <div className="app">
          {tab === 'today' && (
            <TodayScreen
              {...ctx}
              onLog={(stat, sessionId) => openLog({ stat, blockId: block.id, date: clock.today, sessionId })}
              onPlans={() => setTab('plan')}
              onSettings={() => setTab('settings')}
            />
          )}
          {tab === 'history' && <HistoryScreen {...ctx} onLog={openLog} />}
          {tab === 'plan' && <PlanScreen {...ctx} />}
          {tab === 'settings' && <SettingsScreen {...ctx} />}
        </div>
        <nav className="tabbar">
          {(
            [
              ['today', 'Today', Icon.home()],
              ['history', 'History', Icon.calendar()],
              ['plan', 'Plan', Icon.list()],
              ['settings', 'Settings', Icon.gear()],
            ] as const
          ).map(([id, label, icon]) => (
            <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
              {icon}
              {label}
            </button>
          ))}
        </nav>
      </div>
    </>
  );
}

/** Props shared by both loggers. */
export type LogProps = AppCtx & {
  date: string;
  existing?: import('./engine/types').Session;
  onClose: () => void;
  onDone: (t: ToastMsg) => void;
};

export type AppCtx = {
  data: ReturnType<typeof useAppData>;
  block: ReturnType<typeof useAppData>['blocks'][number];
  exercises: Record<string, import('./engine/types').Exercise>;
  state: ReturnType<typeof computeBlockState>;
  clock: import('./engine/block').Clock;
};
