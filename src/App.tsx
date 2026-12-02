import { useEffect, useMemo, useState } from 'react';
import { computeBlockState } from './engine/block';
import type { Stat } from './engine/types';
import { useAppData } from './data/store';
import { useClock } from './data/useClock';
import { Icon, Toast } from './ui/components';
import { TodayScreen } from './screens/Today';
import { HistoryScreen } from './screens/History';
import { SettingsScreen } from './screens/Settings';
import { PlanScreen } from './screens/plan/PlanScreen';
import { LogStrength } from './screens/LogStrength';
import { LogStamina } from './screens/LogStamina';

type Tab = 'today' | 'history' | 'plan' | 'settings';
export interface ToastMsg {
  title: string;
  body: string;
  stat: Stat;
}

export default function App() {
  const data = useAppData();
  const clock = useClock(data.profile);
  const [tab, setTab] = useState<Tab>('today');
  const [logging, setLogging] = useState<Stat | null>(null);
  const [toast, setToast] = useState<ToastMsg | null>(null);

  const block = data.blocks.find((b) => b.id === data.activeBlockId)!;
  const exercises = useMemo(() => Object.fromEntries(data.exercises.map((e) => [e.id, e])), [data.exercises]);
  const state = useMemo(
    () => computeBlockState(block, data.sessions, exercises, clock, data.profile.windowEnd),
    [block, data.sessions, exercises, clock.today, clock.minutes, data.profile.windowEnd],
  );

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(id);
  }, [toast]);

  const ctx = { data, block, exercises, state, clock };
  const openLog = (stat: Stat) => {
    setLogging(stat);
    window.scrollTo(0, 0);
  };
  const closeLog = () => {
    setLogging(null);
    window.scrollTo(0, 0);
  };

  return (
    <>
      {toast && (
        <Toast title={toast.title} body={toast.body} color={toast.stat === 'strength' ? 'var(--strength)' : 'var(--stamina)'} />
      )}
      {logging === 'strength' && <LogStrength {...ctx} onClose={closeLog} onDone={setToast} />}
      {logging === 'stamina' && <LogStamina {...ctx} onClose={closeLog} onDone={setToast} />}
      {!logging && (
        <>
          <div className="app">
            {tab === 'today' && <TodayScreen {...ctx} onLog={openLog} onPlans={() => setTab('plan')} />}
            {tab === 'history' && <HistoryScreen {...ctx} />}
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
        </>
      )}
    </>
  );
}

export type AppCtx = {
  data: ReturnType<typeof useAppData>;
  block: ReturnType<typeof useAppData>['blocks'][number];
  exercises: Record<string, import('./engine/types').Exercise>;
  state: ReturnType<typeof computeBlockState>;
  clock: import('./engine/block').Clock;
};
