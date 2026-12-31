import { cloneLevelData } from '../catalog';
import { normalizeCoursePack, type CoursePack } from '../../level/packCodec';
import type { StudioModalHost } from './modalShared';

export function buildDraftCoursePack(host: StudioModalHost, forSave = false): CoursePack {
  const { state, store } = host;
  const resolvedName =
    state.draftPackName.trim() ||
    `${store.level.name.trim() || 'Custom'} Pack`.slice(0, 120);
  const stages = state.draftPackStages.map((st) => cloneLevelData(st));
  return normalizeCoursePack({
    id: forSave ? (state.draftPackId ?? undefined) : (state.draftPackId ?? 'custom_pack'),
    name: resolvedName,
    description: `${stages.length}-phase course pack crafted in Super Mango Whimsy Studio`,
    sharedLives: state.draftPackSharedLives,
    scorePerLife: state.draftPackScorePerLife,
    ...(state.draftPackWorkshopFileId ? { workshopFileId: state.draftPackWorkshopFileId } : {}),
    stages,
  });
}
