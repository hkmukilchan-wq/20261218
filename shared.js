/* Shared logic used by BOTH the browser and the Node server.
 * - Same seed => same beat chart for every player in the room (fair play).
 * - Same scoring formula on client (live) and server (official result).
 */
(function (root) {
  'use strict';

  // Lane order on screen, left -> right. Only these 4 keys are accepted.
  const LANES = ['A', 'S', 'W', 'D'];
  const LANE_SOUNDS = ['Kick', 'Snare', 'Hi-hat', 'Clap'];

  // Timing windows (ms, +/- from the exact beat)
  const JUDGE = { perfect: 50, great: 100, good: 150 };
  const POINTS = { perfect: 300, great: 200, good: 100, miss: 0 };
  const WEIGHT = { perfect: 100, great: 70, good: 40, miss: 0 };
  const COMBO_BONUS = 10; // points per note of max combo

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Build the note chart: one possible note per 8th-note, density rises over time. */
  function generateChart(seed, durationMs, bpm) {
    const rnd = mulberry32(seed >>> 0);
    const step = 60000 / bpm / 2; // 8th note
    const notes = [];
    for (let t = 2000; t <= durationMs - 1000; t += step) {
      const progress = t / durationMs;
      const onBeat = Math.round(t / step) % 2 === 0;
      const density = (onBeat ? 0.55 : 0.2) + 0.35 * progress;
      if (rnd() < density) {
        notes.push({ id: notes.length, t: Math.round(t), lane: Math.floor(rnd() * LANES.length) });
      }
    }
    return notes;
  }

  function gradeOf(accuracy) {
    if (accuracy >= 95) return 'S';
    if (accuracy >= 90) return 'A';
    if (accuracy >= 80) return 'B';
    if (accuracy >= 70) return 'C';
    if (accuracy >= 50) return 'D';
    return 'F';
  }

  function rawScore(c, maxCombo) {
    return c.perfect * POINTS.perfect + c.great * POINTS.great + c.good * POINTS.good + maxCombo * COMBO_BONUS;
  }

  /** Official performance calculation (server is authoritative). */
  function evaluate(counts, maxCombo, noteCount) {
    const c = { perfect: 0, great: 0, good: 0, miss: 0 };
    ['perfect', 'great', 'good'].forEach(function (k) {
      const v = Math.floor(Number(counts && counts[k]) || 0);
      c[k] = Math.max(0, v);
    });
    let hits = c.perfect + c.great + c.good;
    if (hits > noteCount) { c.perfect = c.great = c.good = 0; hits = 0; } // invalid / tampered
    c.miss = noteCount - hits;          // every note not hit is a miss
    const mc = Math.max(0, Math.min(Math.floor(Number(maxCombo) || 0), hits));
    const accuracy = noteCount
      ? (c.perfect * WEIGHT.perfect + c.great * WEIGHT.great + c.good * WEIGHT.good) / noteCount
      : 0;
    const acc = Math.round(accuracy * 100) / 100;
    return {
      counts: c,
      maxCombo: mc,
      score: rawScore(c, mc),
      accuracy: acc,
      hitRate: noteCount ? Math.round((hits / noteCount) * 10000) / 100 : 0,
      grade: gradeOf(acc),
      noteCount: noteCount
    };
  }

  const api = { LANES, LANE_SOUNDS, JUDGE, POINTS, WEIGHT, COMBO_BONUS, generateChart, evaluate, gradeOf, rawScore };
  root.BeatShared = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
