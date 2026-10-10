// SM-2 spaced repetition, as used by Anki and Readlang.

export type Grade = 'again' | 'hard' | 'good' | 'easy';

const QUALITY: Record<Grade, number> = { again: 1, hard: 3, good: 4, easy: 5 };
const DAY = 24 * 60 * 60 * 1000;

export interface SrsState {
  easeFactor: number;
  interval: number;
  reviewCount: number;
  nextReview: number;
}

export const NEW_CARD: Omit<SrsState, 'nextReview'> = {
  easeFactor: 2.5,
  interval: 0,
  reviewCount: 0,
};

export function schedule(card: SrsState, grade: Grade, now = Date.now()): SrsState {
  const q = QUALITY[grade];
  let { easeFactor, interval, reviewCount } = card;

  if (q < 3) {
    // Forgotten: start over, and show it again later in this session.
    return { easeFactor: Math.max(1.3, easeFactor - 0.2), interval: 0, reviewCount: 0, nextReview: now };
  }

  reviewCount += 1;
  if (reviewCount === 1) interval = 1;
  else if (reviewCount === 2) interval = 6;
  else interval = Math.round(interval * easeFactor);
  if (grade === 'hard') interval = Math.max(1, Math.round(interval * 0.6));
  if (grade === 'easy') interval = reviewCount === 1 ? 4 : Math.round(interval * 1.3);

  easeFactor = Math.max(1.3, easeFactor + 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  return { easeFactor, interval, reviewCount, nextReview: now + interval * DAY };
}

export function isDue(card: Pick<SrsState, 'nextReview'>, now = Date.now()): boolean {
  return card.nextReview <= now;
}
