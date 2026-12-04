'use client';

import { createContext, useContext } from 'react';

/**
 * 로비 ↔ 갤러리 북의 이음매(2026-12-04 요청). 두 화면은 서로 다른 주소(`/` · `/cards`)라 DOM이 통째로 바뀐다 — 그 사이를 여기서 잇는다.
 *
 *   들어갈 때: 로비가 카드를 덱에 모으고 덱을 왼쪽으로 내보낸 뒤 markFromLobby() → /cards가 'enter'로 시작한다(책이 오른쪽에서 들어와 펼쳐진다).
 *   나갈 때:  책이 닫히면 holdBook()이 닫힌 책의 **복제본을 body에** 얹어 둔다 → 로비가 뜨는 순간 releaseBook()이 오른쪽으로 내보낸다.
 *             같은 순간 로비의 덱이 왼쪽에서 들어오므로 책이 덱을 밀어내는 것처럼 이어진다.
 */

/** enter: 로비에서 막 들어와 책이 펼쳐지는 중 · open: 평소 · exit: 로비로 나가는 중 */
export type CardsPhase = 'enter' | 'open' | 'exit';

export const CardsPhaseContext = createContext<{
  phase: CardsPhase;
  /** 책이 다 펼쳐졌다 */
  onOpened: () => void;
  /** 책이 다 닫혔다 — 닫힌 책의 상자를 넘긴다 */
  onClosed: (box: HTMLElement | null) => void;
}>({ phase: 'open', onOpened: () => {}, onClosed: () => {} });

export const useCardsPhase = () => useContext(CardsPhaseContext);

export const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// 로비에서 온 길인가 — 새로고침 · 주소 입력 · 상점 탭에서 돌아온 경우에는 책이 펼쳐진 채로 시작한다
let fromLobby = false;
export const markFromLobby = () => { fromLobby = true; };
export const peekFromLobby = () => fromLobby;
export const clearFromLobby = () => { fromLobby = false; };

let held: HTMLElement[] = [];
let safety = 0;

/** 닫힌 책(없으면 어둠만)을 화면에 붙잡아 둔다 — 주소가 바뀌어도 그 자리에 그대로 보인다 */
export function holdBook(box: HTMLElement | null): void {
  releaseBook();
  if (reducedMotion()) return;
  const veil = document.createElement('div');
  veil.className = 'cards-veil';
  veil.setAttribute('aria-hidden', 'true');
  document.body.append(veil);
  held = [veil];
  if (box) {
    const r = box.getBoundingClientRect();
    const ghost = box.cloneNode(true) as HTMLElement;
    ghost.dataset.phase = 'closed';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    // 닫힌 책에서 보이지 않는 것(쪽 · 접힘 그늘)은 떼어 낸다 — 카드 수십 장을 복제할 까닭이 없다
    ghost.querySelectorAll('.book-leaf, .book-fx, .book-flip-back').forEach(el => el.remove());
    Object.assign(ghost.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, margin: '0', zIndex: '250' });
    document.body.append(ghost);
    held.push(ghost);
  }
  // 로비가 끝내 뜨지 않아도 화면에 남지 않게
  safety = window.setTimeout(releaseBook, 5000);
}

/** 붙잡아 둔 책을 오른쪽으로 내보내고 어둠을 걷는다(로비가 뜨는 순간) — 붙잡은 것이 없으면 아무 일도 없다 */
export function releaseBook(): void {
  window.clearTimeout(safety);
  const [veil, ghost] = held;
  held = [];
  if (veil) veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 600, easing: 'ease-out', fill: 'forwards' }).onfinish = () => veil.remove();
  if (ghost) {
    ghost.animate(
      [{ transform: 'translateX(0)', opacity: 1 }, { opacity: 1, offset: 0.45 }, { transform: 'translateX(60vw)', opacity: 0 }],
      { duration: 760, easing: 'cubic-bezier(0.5, 0, 0.75, 0.6)', fill: 'forwards' },
    ).onfinish = () => ghost.remove();
  }
}
