import type { Block, Exercise } from '../engine/types';

/** Starter exercise library. Machine/cable increments are guesses — confirm in week 1. */
export const EXERCISES: Exercise[] = [
  { id: 'leg-press', name: 'Leg press', type: 'weighted_reps', equipment: 'machine', pattern: 'squat', increment: 10 },
  { id: 'db-bench', name: 'DB bench press', type: 'weighted_reps', equipment: 'dumbbell', pattern: 'h_push', increment: 5, perHand: true, maxLoad: 75 },
  { id: 'cable-row', name: 'Seated cable row', type: 'weighted_reps', equipment: 'cable', pattern: 'h_pull', increment: 5 },
  { id: 'db-rdl', name: 'DB Romanian deadlift', type: 'weighted_reps', equipment: 'dumbbell', pattern: 'hinge', increment: 5, perHand: true, maxLoad: 75 },
  { id: 'face-pull', name: 'Cable face pull', type: 'weighted_reps', equipment: 'cable', pattern: 'h_pull', increment: 5 },
  { id: 'plank', name: 'Plank', type: 'timed_hold', equipment: 'bodyweight', pattern: 'core', increment: 5 },
  { id: 'goblet-squat', name: 'Goblet squat', type: 'weighted_reps', equipment: 'dumbbell', pattern: 'squat', increment: 5, maxLoad: 75 },
  { id: 'multipress', name: 'Multipress shoulder press', type: 'weighted_reps', equipment: 'machine', pattern: 'v_push', increment: 5 },
  { id: 'lat-pulldown', name: 'Lat pulldown', type: 'weighted_reps', equipment: 'cable', pattern: 'v_pull', increment: 5 },
  { id: 'leg-curl', name: 'Seated leg curl', type: 'weighted_reps', equipment: 'machine', pattern: 'hinge', increment: 5 },
  { id: 'db-curl', name: 'DB curl', type: 'weighted_reps', equipment: 'dumbbell', pattern: 'arms', increment: 5, perHand: true, maxLoad: 75 },
  { id: 'tri-pushdown', name: 'Cable triceps pushdown', type: 'weighted_reps', equipment: 'cable', pattern: 'arms', increment: 5 },
  { id: 'dead-bug', name: 'Dead bug', type: 'bodyweight_reps', equipment: 'bodyweight', pattern: 'core', increment: 1 },
  { id: 'cable-crunch', name: 'Cable crunch', type: 'weighted_reps', equipment: 'cable', pattern: 'core', increment: 5 },
  // Common swap targets
  { id: 'bb-bench', name: 'Barbell bench press', type: 'weighted_reps', equipment: 'barbell', pattern: 'h_push', increment: 5, maxLoad: 110 },
  { id: 'machine-chest', name: 'Machine chest press', type: 'weighted_reps', equipment: 'machine', pattern: 'h_push', increment: 5 },
  { id: 'db-row', name: 'One-arm DB row', type: 'weighted_reps', equipment: 'dumbbell', pattern: 'h_pull', increment: 5, perHand: true, maxLoad: 75 },
  { id: 'db-shoulder', name: 'DB shoulder press', type: 'weighted_reps', equipment: 'dumbbell', pattern: 'v_push', increment: 5, perHand: true, maxLoad: 75 },
  { id: 'smith-squat', name: 'Smith squat', type: 'weighted_reps', equipment: 'barbell', pattern: 'squat', increment: 10 },
  { id: 'db-lunge', name: 'DB reverse lunge', type: 'weighted_reps', equipment: 'dumbbell', pattern: 'lunge', increment: 5, perHand: true, maxLoad: 75 },
  { id: 'push-up', name: 'Push-up', type: 'bodyweight_reps', equipment: 'bodyweight', pattern: 'h_push', increment: 1 },
  { id: 'incline-db', name: 'Incline DB press', type: 'weighted_reps', equipment: 'dumbbell', pattern: 'h_push', increment: 5, perHand: true, maxLoad: 75 },
  { id: 'cable-lateral', name: 'Cable lateral raise', type: 'weighted_reps', equipment: 'cable', pattern: 'v_push', increment: 5 },
  { id: 'glute-bridge', name: 'Glute bridge', type: 'bodyweight_reps', equipment: 'bodyweight', pattern: 'hinge', increment: 1 },
];

export function phase1Block(startDate: string): Block {
  return {
    id: 'phase-1',
    name: 'Phase 1',
    status: 'active',
    startDate,
    weeks: 6,
    slots: { mon: 'strength', tue: 'stamina', wed: 'strength', thu: 'stamina', fri: 'strength', sat: 'stamina', sun: 'rest' },
    rotation: ['A', 'B'],
    weeklyEffort: [3, 3, 3, 2, 2, 2],
    templates: {
      A: {
        id: 'A',
        name: 'Day A',
        exercises: [
          { id: 'A1', exerciseId: 'leg-press', sets: 3, min: 10, max: 12, rampUp: true },
          { id: 'A2', exerciseId: 'db-bench', sets: 3, min: 8, max: 12 },
          { id: 'A3', exerciseId: 'cable-row', sets: 3, min: 10, max: 12 },
          { id: 'A4', exerciseId: 'db-rdl', sets: 3, min: 10, max: 12 },
          { id: 'A5', exerciseId: 'face-pull', sets: 2, min: 12, max: 15 },
          { id: 'A6', exerciseId: 'plank', sets: 2, min: 30, max: 45 },
        ],
      },
      B: {
        id: 'B',
        name: 'Day B',
        exercises: [
          { id: 'B1', exerciseId: 'goblet-squat', sets: 3, min: 8, max: 12, rampUp: true },
          { id: 'B2', exerciseId: 'multipress', sets: 3, min: 8, max: 12 },
          { id: 'B3', exerciseId: 'lat-pulldown', sets: 3, min: 10, max: 12 },
          { id: 'B4', exerciseId: 'leg-curl', sets: 3, min: 10, max: 12 },
          { id: 'B5', exerciseId: 'db-curl', sets: 2, min: 12, max: 12, supersetGroup: 1 },
          { id: 'B6', exerciseId: 'tri-pushdown', sets: 2, min: 12, max: 12, supersetGroup: 1 },
          { id: 'B7', exerciseId: 'dead-bug', alternatives: ['cable-crunch'], sets: 2, min: 10, max: 12 },
        ],
      },
    },
    staminaDays: {
      tue: {
        targetMin: 30,
        maxMin: 40,
        activities: ['Bike', 'Incline treadmill'],
        note: 'Zone 2 — able to talk in full sentences.',
        checklist: ['10 min mobility'],
      },
      thu: {
        targetMin: 20,
        activities: ['Bike', 'Elliptical'],
        note: 'Easy. Stop well short of fatigue.',
        checklist: ['TRX rows — 2 easy sets', 'Push-ups — 2 easy sets', 'Planks — 2 easy sets'],
      },
      sat: {
        targetMin: 30,
        activities: ['Rower', 'Walk'],
        checklist: ['Hip mobility', 'Shoulder mobility'],
      },
    },
    notes: [
      'Rest 1.5–3 min between sets. 1–2 ramp-up sets on the first lift.',
      'Pull-ups: use pulldowns for now. At 12 clean pulldowns near bodyweight, add slow negatives.',
      'Skip dips for now — revisit in Phase 2.',
      'Fixed barbells top out at 110 lb: leg press, goblet squat and DB RDL are the leg loaders.',
    ],
  };
}
