import type { Defect, Outcome } from '../../src/data';

export const kinds: readonly ['划痕', '颗粒', '污渍', '崩边'];
export function sampleRun(seed?: number): Defect[];
export function review(item: Defect, threshold: number): Outcome;
export function metrics(defects: Defect[], threshold: number): Record<Outcome, number> &
  Record<'accuracy' | 'precision' | 'recall' | 'f1', string>;
