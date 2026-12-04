import { useState } from 'react';
import type { AppCtx } from '../../App';
import { blankBlock, PRESETS } from '../../data/presets';
import { type BlockPhase, blockPhase, isRunning, newId, store } from '../../data/store';
import { computeBlockState } from '../../engine/block';
import { addDays, daysBetween } from '../../engine/dates';
import { endDate } from '../../engine/schedule';
import type { Block } from '../../engine/types';
import { rankLabel } from '../../ui/components';
import { fmtDate } from '../Today';
import { PageHead } from './fields';
import type { View } from './PlanScreen';

function phaseText(block: Block, phase: BlockPhase, today: string): string {
  switch (phase) {
    case 'planned':
      return 'Not started';
    case 'upcoming':
      return `Starts ${fmtDate(block.startDate)}`;
    case 'running':
      return `Week ${Math.floor(daysBetween(block.startDate, today) / 7) + 1} of ${block.weeks} · ends ${fmtDate(endDate(block))}`;
    case 'completed':
      return `Completed ${fmtDate(endDate(block))}`;
    case 'ended_early':
      return `Ended early ${fmtDate(endDate(block))}`;
  }
}

function ranksFor({ data, exercises, clock }: AppCtx, block: Block) {
  if (block.status === 'planned') return null;
  const s = computeBlockState(block, data.sessions, exercises, clock, data.profile.windowEnd);
  return { strength: s.strength.rank, stamina: s.stamina.rank };
}

function RankLine({ ranks }: { ranks: { strength: number; stamina: number } | null }) {
  if (!ranks) return null;
  return (
    <span className="rank-line">
      <span style={{ color: 'var(--strength)' }}>Strength {rankLabel(ranks.strength).replace('Level ', '')}</span>
      {' · '}
      <span style={{ color: 'var(--stamina)' }}>Cardio {rankLabel(ranks.stamina).replace('Level ', '')}</span>
    </span>
  );
}

function PlanRow({ ctx, block, onOpen }: { ctx: AppCtx; block: Block; onOpen: () => void }) {
  const phase = blockPhase(block, ctx.clock.today);
  const ranks = ranksFor(ctx, block);
  return (
    <button className="nav-row plan-row" onClick={onOpen}>
      <span>
        <span className="plan-name">{block.name}</span>
        <small className="note">{phaseText(block, phase, ctx.clock.today)}</small>
        <RankLine ranks={ranks} />
      </span>
      <span className="rx">›</span>
    </button>
  );
}

export function PlansList(ctx: AppCtx & { go: (v: View) => void }) {
  const { data, block: active, clock, go } = ctx;
  const others = data.blocks
    .filter((b) => b.id !== active.id)
    .sort((a, b) => {
      // Not-started plans first, then past plans newest first.
      if ((a.status === 'planned') !== (b.status === 'planned')) return a.status === 'planned' ? -1 : 1;
      return b.startDate.localeCompare(a.startDate);
    });
  const activePhase = blockPhase(active, clock.today);
  const needsNext = activePhase === 'completed' || activePhase === 'ended_early';

  return (
    <>
      <header className="header">
        <h1>Plan</h1>
      </header>

      <div className="section-label">Current plan</div>
      <div className="card">
        <PlanRow ctx={ctx} block={active} onOpen={() => go({ kind: 'block', blockId: active.id })} />
        {needsNext && (
          <p className="note">
            This plan is finished. Start one of your other plans or create a new one — there are no workout windows
            until you do.
          </p>
        )}
      </div>

      <div className="section-label">Other plans</div>
      <div className="card">
        {others.map((b) => (
          <PlanRow key={b.id} ctx={ctx} block={b} onOpen={() => go({ kind: 'block', blockId: b.id })} />
        ))}
        {others.length === 0 && <p className="note">No other plans yet.</p>}
        <button className="btn ghost small" style={{ marginTop: 10 }} onClick={() => go({ kind: 'new' })}>
          + New plan
        </button>
      </div>

      <div className="section-label">Exercises</div>
      <div className="card">
        <button className="nav-row" onClick={() => go({ kind: 'library' })}>
          <span>Exercise library</span>
          <span className="rx">›</span>
        </button>
      </div>
    </>
  );
}

export function NewPlan({ block: current, clock, go }: AppCtx & { go: (v: View) => void }) {
  const open = (b: Block) => go({ kind: 'block', blockId: b.id });
  return (
    <>
      <PageHead title="New plan" onBack={() => go({ kind: 'plans' })} />
      <div className="section-label">Pre-built plans</div>
      <div className="card">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            className="nav-row plan-row"
            onClick={() => {
              const b = p.build(newId(), clock.today);
              store.createBlock(b);
              open(b);
            }}
          >
            <span>
              <span className="plan-name">{p.name}</span>
              <small className="note">{p.summary}</small>
            </span>
            <span className="rx">›</span>
          </button>
        ))}
      </div>
      <div className="section-label">Or</div>
      <div className="card">
        <button
          className="nav-row plan-row"
          onClick={() => {
            const b = store.duplicateBlock(current.id, newId(), clock.today);
            if (b) open(b);
          }}
        >
          <span>
            <span className="plan-name">Copy {current.name}</span>
            <small className="note">Same workouts and schedule — edit it into your next phase</small>
          </span>
          <span className="rx">›</span>
        </button>
        <button
          className="nav-row plan-row"
          onClick={() => {
            const b = blankBlock(newId(), clock.today);
            store.createBlock(b);
            open(b);
          }}
        >
          <span>
            <span className="plan-name">Blank plan</span>
            <small className="note">Start from an empty workout</small>
          </span>
          <span className="rx">›</span>
        </button>
      </div>
    </>
  );
}

/** Status + lifecycle actions shown at the top of a plan. */
export function BlockActions(ctx: AppCtx & { go: (v: View) => void }) {
  const { block, clock, data, go } = ctx;
  const phase = blockPhase(block, clock.today);
  const ranks = ranksFor(ctx, block);
  const hasSessions = data.sessions.some((s) => s.blockId === block.id);

  return (
    <div className="card block-actions">
      <div className="detail-row" style={{ padding: 0 }}>
        <span>{phaseText(block, phase, clock.today)}</span>
        {phase !== 'planned' && phase !== 'upcoming' && <RankLine ranks={ranks} />}
      </div>
      <div className="ex-tools">
        {phase === 'planned' && (
          <button className="btn small strength" onClick={() => go({ kind: 'start', blockId: block.id })}>
            Start this plan
          </button>
        )}
        {phase === 'upcoming' && !hasSessions && (
          <button className="btn ghost small" onClick={() => go({ kind: 'start', blockId: block.id })}>
            Change start date
          </button>
        )}
        {phase === 'running' && (
          <button
            className="btn ghost small"
            style={{ color: 'var(--bad)' }}
            onClick={() => {
              if (
                !confirm(
                  `End ${block.name} early? Your ranks so far are kept, and there are no more windows for this plan.`,
                )
              )
                return;
              store.endBlockEarly(block.id, clock.today);
            }}
          >
            End plan early
          </button>
        )}
        {(phase === 'completed' || phase === 'ended_early') && (
          <button
            className="btn ghost small"
            onClick={() => {
              const b = store.duplicateBlock(block.id, newId(), clock.today);
              if (b) go({ kind: 'block', blockId: b.id });
            }}
          >
            Copy as new plan
          </button>
        )}
        {block.id !== data.activeBlockId && (
          <button
            className="btn ghost small"
            style={{ color: 'var(--bad)' }}
            onClick={() => {
              const n = data.sessions.filter((s) => s.blockId === block.id).length;
              const logged = n ? ` Its ${n} logged workout${n === 1 ? '' : 's'} will be deleted too.` : '';
              if (!confirm(`Delete ${block.name}?${logged} This can’t be undone.`)) return;
              store.deleteBlock(block.id);
              go({ kind: 'plans' });
            }}
          >
            Delete plan
          </button>
        )}
      </div>
    </div>
  );
}

export function StartPlan({ block, data, clock, onDone, onBack }: AppCtx & { onDone: () => void; onBack: () => void }) {
  const [date, setDate] = useState(addDays(clock.today, 1));
  const current = data.blocks.find((b) => b.id === data.activeBlockId);
  const willEnd = current && current.id !== block.id && isRunning(current, clock.today) ? current : undefined;

  return (
    <>
      <PageHead title={`Start ${block.name}`} onBack={onBack} />
      <div className="card">
        <div className="form-row">
          <label htmlFor="startdate">First day</label>
          <input
            id="startdate"
            type="date"
            min={clock.today}
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
          />
        </div>
      </div>
      <p className="note">
        Ranks start at 1/4. Your last weights carry over from earlier plans. Days before the first day have no workout
        windows.
      </p>
      {willEnd && (
        <div className="warn-box">
          {willEnd.name} is still running. Starting this plan ends it early — its ranks so far are kept.
        </div>
      )}
      <button
        className="btn block strength"
        onClick={() => {
          store.startBlock(block.id, date, clock.today);
          onDone();
        }}
      >
        Start on {fmtDate(date)}
      </button>
    </>
  );
}
