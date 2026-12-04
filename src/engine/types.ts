export type Stat = 'strength' | 'stamina';
export type Weekday = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';
export type SlotKind = Stat | 'rest';

export type ExerciseType = 'weighted_reps' | 'bodyweight_reps' | 'timed_hold';
export type Equipment = 'dumbbell' | 'barbell' | 'machine' | 'cable' | 'kettlebell' | 'bodyweight';
export type MovementPattern = 'squat' | 'hinge' | 'lunge' | 'h_push' | 'h_pull' | 'v_push' | 'v_pull' | 'core' | 'arms';

export interface Exercise {
  id: string;
  name: string;
  type: ExerciseType;
  equipment: Equipment;
  pattern: MovementPattern;
  /** Logged load is per hand (dumbbells). */
  perHand?: boolean;
  /** Smallest jump: lb for weighted, seconds for holds, reps for bodyweight. */
  increment: number;
  maxLoad?: number;
}

export interface PlannedExercise {
  id: string;
  exerciseId: string;
  /** Other exercises that count as on-plan for this slot (e.g. "dead bug or cable crunch"). */
  alternatives?: string[];
  sets: number;
  /** Bottom of the rep (or seconds) range. */
  min: number;
  /** Top of the rep (or seconds) range. */
  max: number;
  supersetGroup?: number;
  rampUp?: boolean;
}

export interface Template {
  id: string;
  name: string;
  exercises: PlannedExercise[];
}

export interface StaminaDay {
  targetMin: number;
  maxMin?: number;
  activities: string[];
  note?: string;
  checklist: string[];
}

/** One day of a plan's repeating cycle: the workout id scheduled for each stat. Empty = rest day. */
export type CycleDay = Partial<Record<Stat, string>>;

/** A named cardio workout that cycle days refer to by id. */
export interface CardioWorkout extends StaminaDay {
  id: string;
  name: string;
}

/** Schedule edits made mid-block apply from `from` onward; earlier days keep the old schedule. */
export interface ScheduleChange {
  from: string;
  /** Legacy weekday schedule (when `cycle` is absent). */
  slots?: Record<Weekday, SlotKind>;
  rotation?: string[];
  cycle?: CycleDay[];
}

export interface Block {
  id: string;
  name: string;
  status: 'planned' | 'active' | 'completed' | 'ended_early';
  /** ISO date 'YYYY-MM-DD' — day 0 of the block. */
  startDate: string;
  weeks: number;
  /** Legacy weekday schedule, kept on old documents; `migrate()` converts it to `cycle`. */
  slots?: Record<Weekday, SlotKind>;
  /** Legacy lift rotation (see `slots`). */
  rotation?: string[];
  templates: Record<string, Template>;
  /** Legacy cardio targets per weekday (see `slots`). */
  staminaDays?: Partial<Record<Weekday, StaminaDay>>;
  /** Target reps in reserve per week (index 0 = week 1). */
  weeklyEffort: number[];
  notes?: string[];
  scheduleChanges?: ScheduleChange[];
  /**
   * The repeating schedule: day i of the block uses `cycle[cycleIndex]`. When present it replaces
   * `slots` / `rotation` / `staminaDays`.
   */
  cycle?: CycleDay[];
  /** Cardio workouts by id, referenced from `cycle`. */
  cardioWorkouts?: Record<string, CardioWorkout>;
  /** Set when the block is ended early: the last day that counts. */
  endedOn?: string;
}

export interface LoggedSet {
  reps?: number;
  seconds?: number;
  load?: number;
  rir?: number;
  warmup?: boolean;
  /** Taken to failure: recorded for the user, not used in scoring. */
  failed?: boolean;
}

export interface Entry {
  plannedExerciseId: string;
  exerciseId: string;
  /** 'oneDay' = replacement for today only; scored as completion, no bonus. */
  swap: 'none' | 'oneDay';
  skipped?: boolean;
  sets: LoggedSet[];
  /** Free-text note for this exercise on this day; shown read-only next time. */
  note?: string;
}

export interface Session {
  id: string;
  blockId: string;
  /** The scheduled day this session belongs to. */
  windowDate: string;
  /** ISO timestamp. */
  loggedAt: string;
  stat: Stat;
  templateId?: string;
  offPlan?: boolean;
  /** Logged outside the window: kept for history, earns nothing. */
  outsideWindow?: boolean;
  entries: Entry[];
  cardio?: {
    minutes: number;
    activity: string;
    /** Free-text note for this cardio session; shown read-only next time for the same activity. */
    note?: string;
  };
  checklist?: Record<string, boolean>;
  /** Snapshot of the template's exercises when logged, so later plan edits don't rescore history. */
  planned?: PlannedExercise[];
  /** Snapshot of the cardio day's targets when logged. */
  staminaPlan?: StaminaDay;
}

export type Tier = 'none' | 'partial' | 'full';
