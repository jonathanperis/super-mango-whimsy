import type { LevelData } from '../../../../src/level/types';

export interface StageCraftAuditResult {
  phaseCode: string;
  world: number;
  difficulty: number;
  screens: number;
  parTime: number;
  cdi: number;
  errors: string[];
  warnings: string[];
  hazByScreen: number[];
}

export interface WorldProgressionStat {
  world: number;
  openCdi: number;
  closeCdi: number;
  meanCdi: number;
  cdis: number[];
}

export interface CampaignProgressionAuditResult {
  errors: string[];
  worldStats: WorldProgressionStat[];
}

export function computeCompositeDifficultyIndex(level: LevelData): number;
export function auditStageCraft(level: LevelData): StageCraftAuditResult;
export function auditCampaignProgression(stages: readonly LevelData[]): CampaignProgressionAuditResult;
