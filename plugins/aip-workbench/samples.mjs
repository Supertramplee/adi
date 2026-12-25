export const kinds = ['划痕', '颗粒', '污渍', '崩边'];

export const review = (item, threshold) =>
  item.score >= threshold ? (item.labeled ? 'TP' : 'FP') : item.labeled ? 'FN' : 'TN';
export const pct = (numerator, denominator) =>
  denominator === 0 ? '—' : ((100 * numerator) / denominator).toFixed(2) + '%';

// Fixed synthetic slice for every view. Coordinates are in mm from the center of a 300 mm wafer.
export function sampleRun(seed = 13579) {
  const edge = seed === 24680;
  const sample = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const result = [];
  for (let id = 1; id <= 128; id++) {
    const index = ((id - 1) * 59) % 128;
    const kind = edge
      ? kinds[index < 24 ? 0 : index < 42 ? 1 : index < 52 ? 2 : 3]
      : kinds[index < 54 ? 0 : index < 92 ? 1 : index < 116 ? 2 : 3];
    let x = 0,
      y = 0;
    // Separate hit targets while retaining a diagonal scratch cluster and edge-only chips.
    for (let step = 0; step < 150; step++) {
      const angle = sample() * Math.PI * 2;
      const radius = kind === '崩边' ? (edge ? 132 + sample() * 14 : 140 + sample() * 6) : 136 * Math.sqrt(sample());
      x = radius * Math.cos(angle);
      y = radius * Math.sin(angle);
      if (kind === '划痕' && index % 3 && step < 35) {
        x = sample() * 169 - 86;
        y = x * 0.47 + 27 + (sample() - 0.5) * 47;
      }
      if (result.every((d) => Math.hypot(d.x - x, d.y - y) > 11)) break;
    }
    const rank = ((id - 1) * 43 + (edge ? 25 : 0)) % 128;
    const score = edge
      ? 98.8 - rank * 0.26
      : rank < 92 ? 99.64 - rank * 0.212 : 78.82 - (rank - 92) * 1.69;
    // Independent review labels are fixed when trying other thresholds.
    const labeled = edge
      ? rank < 75 && ![52, 57, 68, 70].includes(rank)
      : rank < 92 ? ![57, 78, 81, 88, 90].includes(rank) : [92, 95, 97].includes(rank);
    result.push({
      id,
      kind,
      score: +score.toFixed(2),
      x: +x.toFixed(2),
      y: +y.toFixed(2),
      area: +(8 + sample() * (kind === '崩边' ? 290 : 126)).toFixed(1),
      labeled,
    });
  }
  return result;
}

export function metrics(defects, threshold) {
  const counts = { TP: 0, FP: 0, FN: 0, TN: 0 };
  for (const item of defects) counts[review(item, threshold)]++;
  const { TP, FP, FN, TN } = counts;
  return {
    ...counts,
    accuracy: pct(TP + TN, defects.length),
    precision: pct(TP, TP + FP),
    recall: pct(TP, TP + FN),
    f1: pct(2 * TP, 2 * TP + FP + FN),
  };
}
