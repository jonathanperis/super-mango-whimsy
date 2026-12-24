/**
 * Shared types & pure DOM helpers for Studio modal builders (`library`, `packs`, `workshop`, `share`).
 */
import type {
  SteamWorkshopItemSummary,
  SteamWorkshopSort,
} from '../../platform/bridge';
import type { CoursePack } from '../../level/packCodec';
import type { LevelData } from '../../level/types';
import type { EditorStore } from '../state';
import type { StudioHostActions, StudioModalKind } from '../chrome';

export function escapeModalHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function copyModalTextSafe(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  if (typeof document !== 'undefined') {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } finally {
      document.body.removeChild(ta);
    }
  }
}

export function slugifyPackName(name: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'mango-course-pack';
}

export function downloadModalTextFile(
  filename: string,
  content: string,
  mime = 'application/json',
): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export type LibraryTabKind = 'saved' | 'packs' | 'workshop' | 'starters' | 'world1';

export interface StudioModalState {
  libraryTab: LibraryTabKind;
  libraryWorldFilter: number;
  workshopSort: SteamWorkshopSort;
  workshopBiome: string;
  workshopKind: 'all' | 'stage' | 'course-pack';
  workshopDifficulty: string;
  workshopSearch: string;
  workshopPage: number;
  workshopItems: SteamWorkshopItemSummary[];
  workshopHasMore: boolean;
  draftPackId: string | null;
  draftPackName: string;
  draftPackSharedLives: number;
  draftPackScorePerLife: number;
  draftPackWorkshopFileId: string | null;
  draftPackStages: LevelData[];
  packImportErrMsg: string;
  shareUse3dShot: boolean | null;
}

export interface StudioModalIcons {
  arrowUp: string;
  arrowDown: string;
  editBox: string;
  ctxDelete: string;
  ctxCopy: string;
  ctxLock: string;
  ctxUnlock: string;
  external: string;
  download: string;
  upload: string;
  checkSm: string;
  starFilled: string;
  starOutline: string;
  keySm: string;
}

export interface StudioModalHost {
  readonly store: EditorStore;
  readonly actions: StudioHostActions;
  readonly state: StudioModalState;
  readonly icons: StudioModalIcons;
  readonly modalBackdrop: HTMLElement;
  isDisposed: () => boolean;
  getActiveModal: () => StudioModalKind;
  get3dStatus: () => 'loading' | 'ready' | 'error';
  openModal: (which: StudioModalKind) => void;
  renderLibraryModal: () => void;
  renderShareModal: () => Promise<void>;
  setSavedToast: (msg: string, variant?: 'default' | 'ok' | 'warn') => void;
  makeTopBtn: (label: string, testId: string, onClick: () => void, cls?: string) => HTMLButtonElement;
  createModalShell: (
    title: string,
    testId: string,
    extraClass?: string,
  ) => { dialog: HTMLElement; body: HTMLElement };
  buildDraftPack: (forSave?: boolean) => CoursePack;
}
