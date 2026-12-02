/** Tunable scoring constants — see docs/SPEC.md §5.8. */
export const EXPECTED_XP = 1000;
export const RANK_THRESHOLDS = [0, 300, 600, 900] as const;
export const MAX_RANK = RANK_THRESHOLDS.length;
export const TIER_NO_CREDIT_BELOW = 0.7;
export const TIER_FULL_AT = 0.9;
export const PARTIAL_XP_FRACTION = 0.25;
export const BONUS_RATE = 0.5;
export const BONUS_PER_EXTRA_UNIT = 0.25;
export const MISS_PENALTY_FRACTION = 1.0;
