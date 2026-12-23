import { MAX_RATING } from "./constants.js";

/**
 * The HQ's Safe Place rating from its contributors' pooled merit dots.
 * @param {Array<{actorUuid: string, dots: number, atCreation: boolean}>} contributors
 * @returns {{total: number, rating: number, wasted: number, atCreationCount: number}}
 */
export function summarizeRating(contributors) {
  const total = contributors.reduce((sum, c) => sum + (Number(c.dots) || 0), 0);
  const rating = Math.min(MAX_RATING, total);
  return {
    total,
    rating,
    wasted: total - rating,
    atCreationCount: contributors.filter(c => c.atCreation).length
  };
}
