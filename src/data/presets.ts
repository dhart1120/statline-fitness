import type { Block, PlannedExercise, Template } from '../engine/types';
import { phase1Block } from './phase1';

export interface PlanPreset {
  id: string;
  name: string;
  summary: string;
  build: (id: string, startDate: string) => Block;
}

const tpl = (
  id: string,
  name: string,
  list: [string, number, number, number, Partial<PlannedExercise>?][],
): Template => ({
  id,
  name,
  exercises: list.map(([exerciseId, sets, min, max, extra], i) => ({
    id: `${id}${i + 1}`,
    exerciseId,
    sets,
    min,
    max,
    ...extra,
  })),
});

const trueBeginner = (id: string, startDate: string): Block => ({
  id,
  name: 'True Beginner',
  status: 'planned',
  startDate,
  weeks: 4,
  slots: {
    mon: 'strength',
    tue: 'stamina',
    wed: 'strength',
    thu: 'stamina',
    fri: 'strength',
    sat: 'stamina',
    sun: 'rest',
  },
  rotation: ['A'],
  weeklyEffort: [4, 4, 3, 3],
  templates: {
    A: tpl('A', 'Full Body', [
      ['leg-press', 2, 10, 15, { rampUp: true }],
      ['machine-chest', 2, 10, 15],
      ['lat-pulldown', 2, 10, 15],
      ['cable-row', 2, 10, 15],
      ['glute-bridge', 2, 10, 15],
      ['plank', 2, 20, 30],
    ]),
  },
  staminaDays: {
    tue: {
      targetMin: 20,
      activities: ['Walk', 'Bike'],
      note: 'Easy pace — you should be able to chat.',
      checklist: ['5 min stretching'],
    },
    thu: { targetMin: 20, activities: ['Walk', 'Bike'], checklist: ['5 min stretching'] },
    sat: { targetMin: 20, maxMin: 30, activities: ['Walk', 'Bike', 'Elliptical'], checklist: [] },
  },
  notes: [
    'Machines first: they guide the movement while you learn it.',
    'Pick weights you could lift 4 more times. Learning the moves matters more than load right now.',
    'Rest 1.5–2 min between sets.',
  ],
});

const starter = (id: string, startDate: string): Block => ({
  ...phase1Block(startDate),
  id,
  name: 'Starter Plan',
  status: 'planned',
});

const pushPullLegs = (id: string, startDate: string): Block => ({
  id,
  name: 'Push/Pull/Legs',
  status: 'planned',
  startDate,
  weeks: 6,
  slots: {
    mon: 'strength',
    tue: 'strength',
    wed: 'strength',
    thu: 'stamina',
    fri: 'strength',
    sat: 'strength',
    sun: 'stamina',
  },
  rotation: ['P', 'L', 'G'],
  weeklyEffort: [3, 2, 2, 2, 1, 1],
  templates: {
    P: tpl('P', 'Push', [
      ['db-bench', 3, 8, 12, { rampUp: true }],
      ['multipress', 3, 8, 12],
      ['incline-db', 3, 10, 12],
      ['cable-lateral', 3, 12, 15],
      ['tri-pushdown', 3, 10, 12],
    ]),
    L: tpl('L', 'Pull', [
      ['lat-pulldown', 3, 8, 12, { rampUp: true }],
      ['cable-row', 3, 10, 12],
      ['db-row', 3, 10, 12],
      ['face-pull', 2, 12, 15],
      ['db-curl', 3, 10, 12],
    ]),
    G: tpl('G', 'Legs', [
      ['leg-press', 3, 10, 12, { rampUp: true }],
      ['db-rdl', 3, 8, 12],
      ['goblet-squat', 3, 10, 12],
      ['leg-curl', 3, 10, 12],
      ['db-lunge', 2, 10, 12],
      ['plank', 2, 30, 45],
    ]),
  },
  staminaDays: {
    thu: {
      targetMin: 30,
      maxMin: 40,
      activities: ['Bike', 'Incline treadmill', 'Rower'],
      note: 'Zone 2.',
      checklist: ['10 min mobility'],
    },
    sun: {
      targetMin: 30,
      activities: ['Walk', 'Bike'],
      note: 'Easy recovery cardio.',
      checklist: ['Hip mobility', 'Shoulder mobility'],
    },
  },
  notes: [
    'Five lift days cycle Push → Pull → Legs, so each workout comes around about every 3 days.',
    'Rest 2–3 min on the first two lifts, 1.5 min on the rest.',
  ],
});

export const PRESETS: PlanPreset[] = [
  {
    id: 'true-beginner',
    name: 'True Beginner',
    summary: '4 weeks · 3 full-body machine days · 3 easy cardio days',
    build: trueBeginner,
  },
  {
    id: 'starter',
    name: 'Starter Plan',
    summary: '6 weeks · A/B lifting 3×/week · zone 2 and mobility days',
    build: starter,
  },
  {
    id: 'ppl',
    name: 'Push/Pull/Legs',
    summary: '6 weeks · 5 lift days rotating Push/Pull/Legs · 2 cardio days',
    build: pushPullLegs,
  },
];

/** Blank block: three lift days, nothing in the workout yet. */
export function blankBlock(id: string, startDate: string): Block {
  return {
    id,
    name: 'New plan',
    status: 'planned',
    startDate,
    weeks: 6,
    slots: { mon: 'strength', tue: 'rest', wed: 'strength', thu: 'rest', fri: 'strength', sat: 'rest', sun: 'rest' },
    rotation: ['A'],
    weeklyEffort: [3, 3, 3, 2, 2, 2],
    templates: { A: { id: 'A', name: 'Day A', exercises: [] } },
    staminaDays: {},
  };
}
