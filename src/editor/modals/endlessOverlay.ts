/**
 * HUD Banner & Post-Clear / Game-Over Overlay renderers for Endless Workshop Challenge Mode.
 */
import type { EndlessRunSnapshot } from '../endlessWorkshop';

export type EndlessOverlayAction = 'next' | 'retry' | 'upvote' | 'remix' | 'exit';

export function renderEndlessBanner(
  bannerEl: HTMLElement,
  snapshot: EndlessRunSnapshot,
  onAction: (action: EndlessOverlayAction) => void,
): void {
  bannerEl.innerHTML = '';
  bannerEl.setAttribute('data-testid', 'endless-banner');

  const title = document.createElement('strong');
  title.textContent = `Endless · Streak ${snapshot.streak}`;

  const best = document.createElement('span');
  best.textContent = `Best ${snapshot.bestStreak}`;

  const lives = document.createElement('span');
  lives.textContent = `Lives ${snapshot.livesRemaining}`;

  const score = document.createElement('span');
  score.textContent = `Score ${snapshot.score}`;

  const exitBtn = document.createElement('button');
  exitBtn.type = 'button';
  exitBtn.className = 'smw-btn smw-btn-xs smw-btn-danger';
  exitBtn.textContent = 'Exit';
  exitBtn.setAttribute('data-testid', 'btn-endless-banner-exit');
  exitBtn.addEventListener('click', () => onAction('exit'));

  bannerEl.append(title, best, lives, score, exitBtn);
  bannerEl.classList.remove('hidden');
}

export function renderEndlessOverlay(
  overlayEl: HTMLElement,
  snapshot: EndlessRunSnapshot,
  onAction: (action: EndlessOverlayAction) => void,
): void {
  overlayEl.innerHTML = '';
  overlayEl.setAttribute('data-testid', 'endless-overlay');

  const card = document.createElement('div');
  card.className = 'smw-pack-runner-card smw-endless-card';

  const heading = document.createElement('h3');
  const meta = document.createElement('p');
  const stats = document.createElement('div');
  stats.className = 'smw-endless-stats';

  const makeStat = (label: string, value: string): HTMLElement => {
    const box = document.createElement('div');
    box.className = 'smw-endless-stat';
    const strong = document.createElement('strong');
    strong.textContent = value;
    const span = document.createElement('span');
    span.textContent = label;
    box.append(strong, span);
    return box;
  };

  stats.append(
    makeStat('Streak', `${snapshot.streak} (Best ${snapshot.bestStreak})`),
    makeStat('Lives', String(snapshot.livesRemaining)),
    makeStat('Score', `${snapshot.score} (Hi ${snapshot.highScore})`),
  );

  const btnRow = document.createElement('div');
  btnRow.className = 'smw-pack-runner-btns';

  if (snapshot.status === 'stage_clear') {
    heading.textContent = `Stage Cleared! Streak ${snapshot.streak}`;
    meta.textContent = `${snapshot.stageTitle} by ${snapshot.authorName} · ${snapshot.lastStageTimeSec.toFixed(1)}s · ${snapshot.lastStageCoins} coins${snapshot.gotExtraLife ? ' · 1-UP!' : ''}`;
    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'smw-btn smw-btn-sm smw-btn-emerald';
    nextBtn.textContent = 'Next Stage';
    nextBtn.setAttribute('data-testid', 'btn-endless-next');
    nextBtn.addEventListener('click', () => onAction('next'));
    btnRow.appendChild(nextBtn);
  } else {
    heading.textContent = 'Endless Run Over!';
    meta.textContent = `Reached ${snapshot.stageTitle} by ${snapshot.authorName} · Best Streak ${snapshot.bestStreak}`;
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'smw-btn smw-btn-sm smw-btn-amber';
    retryBtn.textContent = 'Play Again';
    retryBtn.setAttribute('data-testid', 'btn-endless-retry');
    retryBtn.addEventListener('click', () => onAction('retry'));
    btnRow.appendChild(retryBtn);
  }

  const upvoteBtn = document.createElement('button');
  upvoteBtn.type = 'button';
  upvoteBtn.className = `smw-btn smw-btn-sm${snapshot.upvotedCurrent ? ' smw-btn-emerald' : ''}`;
  upvoteBtn.textContent = snapshot.upvotedCurrent ? 'Upvoted' : 'Upvote';
  upvoteBtn.disabled = snapshot.upvotedCurrent;
  upvoteBtn.setAttribute('data-testid', 'btn-endless-upvote');
  upvoteBtn.addEventListener('click', () => onAction('upvote'));

  const remixBtn = document.createElement('button');
  remixBtn.type = 'button';
  remixBtn.className = 'smw-btn smw-btn-sm';
  remixBtn.textContent = 'Remix';
  remixBtn.setAttribute('data-testid', 'btn-endless-remix');
  remixBtn.addEventListener('click', () => onAction('remix'));

  const exitBtn = document.createElement('button');
  exitBtn.type = 'button';
  exitBtn.className = 'smw-btn smw-btn-sm smw-btn-danger';
  exitBtn.textContent = 'Exit';
  exitBtn.setAttribute('data-testid', 'btn-endless-exit');
  exitBtn.addEventListener('click', () => onAction('exit'));

  btnRow.append(upvoteBtn, remixBtn, exitBtn);
  card.append(heading, meta, stats, btnRow);
  overlayEl.appendChild(card);
  overlayEl.classList.remove('hidden');
}
