import { createContext, useContext } from 'react';
import { kinds, sampleRun } from '../plugins/aip-workbench/samples.mjs';
export { kinds, metrics, review } from '../plugins/aip-workbench/samples.mjs';

export type Kind = (typeof kinds)[number];
export const colors: Record<Kind, string> = {
  划痕: '#3262ee',
  颗粒: '#09a697',
  污渍: '#ef8e22',
  崩边: '#e35372',
};

export interface Defect {
  id: number;
  kind: Kind;
  score: number;
  x: number;
  y: number;
  area: number;
  labeled: boolean;
}

export const sampleId = (id: number) => 'D-' + String(id).padStart(3, '0');
export const comparison = { TP: '正确检出', FP: '误报', FN: '漏报', TN: '正确排除' };
export type Outcome = keyof typeof comparison;
export const defaultThreshold = 80;

export interface Project {
  id: string;
  name: string;
  inputVersion: string;
  serviceId: string;
  defects: Defect[];
}

export function runFor(project?: Project) {
  const edge = project?.serviceId === 'edge-002';
  return {
    defects: project?.defects ?? sampleRun(),
    dataset: edge ? '边缘缺陷验证集' : 'OM 缺陷验证集',
    lot: edge ? 'LOT-240722-B' : 'LOT-240618-A',
    wafer: edge ? 'W-12' : 'W-08',
    recipe: edge ? 'D012' : 'D006',
    method: edge ? 'EDGE' : 'OM',
    version: project?.inputVersion,
    project,
  };
}
export const RunContext = createContext(runFor());
export const useRun = () => useContext(RunContext);
