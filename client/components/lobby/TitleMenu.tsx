'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { JSAnimation } from 'animejs';
import { CardBack } from '@/components/game/acorn/AcornCard';
import { LOBBY_ASSETS } from '@/lib/lobbyAssets';
import { markFromLobby } from '@/components/cards/cardsTransition';
import { OpeningDeck } from './opening/OpeningDeck';
import {
  cancelFlipSounds,
  deckGlow,
  drawFromDeck,
  flipFrom,
  markOpeningSeen,
  moveDeck,
  openingSeen,
  playCardFlip,
  prefersReducedMotion,
  returnToDeck,
  setCardsReturn,
  slideDeckIn,
  slideDeckOut,
  startLobbyBgm,
  takeCardsReturn,
} from './opening/OpeningLayer';
import { sceneOf, type LobbyKind, type Scene, type Stage } from './stages';

/**
 * 로비의 카드 흐름(docs/OPENING_ROADMAP.md — 2026-11-30). 오프닝부터 게임에 들어가기 전까지 **장면이 바뀔 때마다 지금 카드가 덱으로
 * 들어갔다가 다음 장면의 카드가 드로우된다**(뒤로가기도 같다 — 지금 카드가 들어가고 이전 장면의 카드가 나온다).
 *
 *   'title'  — 오프닝: 페이지를 열 때마다 어둠에서 밝아지며 판 가운데에 덱. 누르면 덱이 왼쪽으로 가고 [나가기] · [게임 시작] · [도토리 카드]
 *   'kind'   — [게임 시작] → 세 장이 덱으로 → [일반전] · [강화전] · [방 참가]
 *   'chosen' — 고른 카드는 덱에 들어가지 않고 **크기 그대로** 화면 왼쪽으로 옮겨 가고(강화전이면 [도토리 카드]가 그 옆에 드로우된다),
 *              오른쪽에 방 설정창 · 참가 폼(page.tsx). 덱은 그 카드 밑으로 가 옅어진다
 *   [도토리 카드] — 카드가 모두 덱에 얹히고(누른 카드가 맨 위) 덱이 왼쪽으로 나간 뒤 갤러리 북(/cards — 책이 오른쪽에서 들어와 펼쳐진다).
 *              돌아오면 책이 오른쪽으로 나가고 덱이 왼쪽에서 들어와 그 장면의 카드를 다시 드로우(components/cards/cardsTransition.ts)
 *
 * 장면은 로비 단계(stage)를 따른다 — title · kind는 그대로, room · join은 'chosen'. 단계가 바뀌면 이 컴포넌트가 들어가기 → 나오기를 잇는다.
 * ⚠️ 장면 상태는 page.tsx가 들고 있다 — 화면 배치(안전영역 ↔ 화면 전체)가 **장면과 같은 커밋에** 바뀌어야 카드의 출발 · 도착 자리를 바르게 잰다.
 * 카드 · 덱은 언제나 CSS 자리에 그려져 있고, 움직이는 동안에만 Anime.js가 transform을 건다(끝나면 걷는다 — OpeningLayer).
 */
type Phase = 'closed' | 'opening' | 'open' | 'closing' | 'leaving';

type CardDef = { key: string; label: string; sub?: string; tone: 'gold' | 'silver' | 'bronze'; art?: string };
const TITLE_CARDS: CardDef[] = [
  { key: 'exit', label: '나가기', sub: '덱으로 되돌리기', tone: 'silver' },
  { key: 'start', label: '게임 시작', sub: '일반전 · 강화전', tone: 'gold' },
  { key: 'acorn', label: '도토리 카드', sub: '모은 카드 보기', tone: 'bronze' },
];
const KIND_CARDS: CardDef[] = [
  { key: 'normal', label: '일반전', sub: '원래 규칙 그대로', tone: 'silver', art: LOBBY_ASSETS.cardNormal },
  { key: 'enhance', label: '강화전', sub: '기술 카드를 키워 겨뤄요', tone: 'gold', art: LOBBY_ASSETS.cardEnhance },
  { key: 'join', label: '방 참가', sub: '친구의 방 코드로', tone: 'bronze', art: LOBBY_ASSETS.panelJoin },
];
const ACORN_CARD: CardDef = TITLE_CARDS[2];
type Chosen = LobbyKind | 'join';
const CHOSEN_INDEX: Record<Chosen, number> = { normal: 0, enhance: 1, join: 2 };
function chosenCards(chosen: Chosen): CardDef[] {
  const mode = KIND_CARDS[CHOSEN_INDEX[chosen]];
  // 도토리 카드는 강화전에서만 쓰는 기능이라 강화전을 골랐을 때만 그 옆에(2026-11-30 요청)
  return chosen === 'enhance' ? [mode, ACORN_CARD] : [mode];
}

export function TitleMenu({
  stage,
  kind,
  scene,
  onScene: setScene,
  onGo,
  onPick,
  onOpenCards,
}: {
  stage: Stage;
  kind: LobbyKind;
  scene: Scene;
  onScene: (s: Scene) => void;
  onGo: (s: Stage) => void;
  /** 일반전 / 강화전 — 방을 만든다. 만들 수 없으면(연결이 끊김) false */
  onPick: (k: LobbyKind) => boolean;
  /** 도토리 카드 — 갤러리 북으로(page.tsx가 router.push) */
  onOpenCards: () => void;
}) {
  const target = sceneOf(stage);
  // 덱 색 · 기록은 브라우저에서만 읽는다 — 이 흐름은 로딩 화면이 끝난 뒤(클라이언트)에만 그려진다
  const [glow] = useState(deckGlow);
  const [ret] = useState(takeCardsReturn);
  const [phase, setPhase] = useState<Phase>(() => {
    if (ret) return 'opening'; // 도토리 카드에서 돌아옴 — 덱이 왼쪽에서 들어와 드로우
    if (target === 'title') return openingSeen() ? 'open' : 'closed';
    return 'open';
  });
  // 어둠에서 밝아지는 첫 장면 — 이 페이지에서 처음 덱을 보는 때만(초대 링크 · ?opening=skip으로 'title'을 건너뛰면 없다)
  const [intro, setIntro] = useState(() => target === 'title' && !ret && !openingSeen() && !prefersReducedMotion());
  // 돌아온 장면 — 덱이 왼쪽에서 들어온 뒤 드로우(아래 opening)
  const entering = useRef(!!ret);
  // 오프닝이 없으면 곧바로 배경 음악(있으면 어둠이 걷힐 때 — onAnimationEnd)
  useEffect(() => {
    if (!intro) startLobbyBgm();
    if (ret || target !== 'title') markOpeningSeen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const deckRef = useRef<HTMLSpanElement>(null);
  const deckBtnRef = useRef<HTMLButtonElement>(null);
  const deckFrom = useRef<DOMRect | null>(null);
  // 오프닝의 처음(덱만 가운데) — 덱이 왼쪽에 다 온 뒤에 카드를 뽑는다
  const fromClosed = useRef(false);
  // 일반전 / 강화전에서 고른 카드의 자리 — 'chosen'의 왼쪽 카드가 여기서 출발한다
  const chosenFrom = useRef<DOMRect | null>(null);
  const cardEls = useRef<Record<Scene, (HTMLDivElement | null)[]>>({ title: [], kind: [], chosen: [] });
  const startRef = useRef<HTMLButtonElement>(null);
  const focusAfterOpen = useRef(false);
  // 들어가기가 끝났을 때 갈 장면 — 단계가 그 사이에 또 바뀌면 마지막 것을 따른다
  const targetRef = useRef(target);
  targetRef.current = target;
  // 왼쪽에 세울 카드 — 나가는 동안(stage가 이미 kind)에는 방금까지 서 있던 카드를 그대로 쓴다
  const chosen = useRef<Chosen>(kind);
  if (target === 'chosen') chosen.current = stage === 'join' ? 'join' : kind;

  const cardsOf = (s: Scene) => cardEls.current[s].filter((c): c is HTMLDivElement => c !== null);

  // 장면이 바뀌어야 하면 — 펼쳐져 있으면 들어가기부터, 접혀 있으면 곧바로 나오기
  useEffect(() => {
    if (target === scene) return;
    if (phase === 'open') setPhase('closing');
    else if (phase === 'closed') {
      setScene(target);
      setPhase('opening');
    }
  }, [target, scene, phase]);

  // 움직임 — 모두 레이아웃 이펙트(페인트 전): 바뀐 배치에서 출발 자리를 먼저 잡아야 첫 프레임에 카드 · 덱이 도착 자리에 번쩍이지 않는다
  useLayoutEffect(() => {
    const deck = deckRef.current;
    const btn = deckBtnRef.current;
    const anims: (JSAnimation | null)[] = [];
    let alive = true;
    const cards = cardsOf(scene);
    const done = (next: () => void) => () => {
      if (alive) next();
    };

    if (phase === 'opening') {
      const finish = done(() => {
        setPhase('open');
        if (focusAfterOpen.current) startRef.current?.focus({ preventScroll: true });
        focusAfterOpen.current = false;
      });
      const from = deckFrom.current;
      deckFrom.current = null;
      const glide = () => { if (btn && from) anims.push(moveDeck(btn, from, () => {})); };
      if (!deck || cards.length === 0) finish();
      else if (entering.current && btn) {
        // 다 들어온 뒤에 깃발을 내린다 — 개발 모드가 첫 이펙트를 두 번 돌려도 다시 들어오게
        anims.push(slideDeckIn(btn, done(() => {
          entering.current = false;
          anims.push(drawFromDeck(cards, deck, finish));
        })));
      } else if (fromClosed.current) {
        // 덱: 가운데 → 왼쪽(오프닝 처음), 다 오면 세 장 드로우
        fromClosed.current = false;
        const draw = done(() => anims.push(drawFromDeck(cards, deck, finish)));
        if (btn && from) anims.push(moveDeck(btn, from, draw));
        else draw();
      } else if (scene === 'chosen' && chosenFrom.current) {
        // 고른 카드는 'kind'의 자리에서 왼쪽으로 옮겨 오고, 강화전이면 도토리 카드가 덱에서 그 옆으로 드로우된다
        const cardFrom = chosenFrom.current;
        chosenFrom.current = null;
        glide();
        const [mode, ...rest] = cards;
        let left = rest.length > 0 ? 2 : 1;
        const one = done(() => {
          left -= 1;
          if (left === 0) finish();
        });
        anims.push(flipFrom(mode, cardFrom, one));
        if (rest.length > 0) anims.push(drawFromDeck(rest, deck, one, 260));
      } else {
        // 장면이 바뀌면 덱도 새 자리로 미끄러진다 — 카드는 덱이 떠나는 자리에서 나온다
        glide();
        anims.push(drawFromDeck(cards, deck, finish));
      }
    } else if (phase === 'closing') {
      const next = targetRef.current;
      const afterReturn = done(() => {
        // 덱이 지금 자리에서 새 장면의 자리로 미끄러진다(opening) · 첫 메뉴의 [나가기]면 가운데로 돌아간다('closed')
        deckFrom.current = btn?.getBoundingClientRect() ?? null;
        if (next !== scene) {
          setScene(next);
          setPhase('opening');
        } else {
          setPhase('closed');
        }
      });
      if (!deck || cards.length === 0) afterReturn();
      else if (scene === 'kind' && next === 'chosen') {
        // 고른 카드는 남기고(왼쪽으로 옮겨 간다 — 위 opening) 나머지만 덱으로
        const keep = CHOSEN_INDEX[chosen.current];
        chosenFrom.current = cards[keep]?.getBoundingClientRect() ?? null;
        anims.push(returnToDeck(cards.filter((_, i) => i !== keep), deck, afterReturn));
      } else if (scene === 'chosen') {
        // 왼쪽 카드가 덱으로 — 덱이 먼저 다시 보이고(CSS) 그 위로 들어간다
        anims.push(returnToDeck(cards, deck, afterReturn, prefersReducedMotion() ? 0 : 300));
      } else {
        anims.push(returnToDeck(cards, deck, afterReturn));
      }
    } else if (phase === 'closed' && scene === 'title' && btn && deckFrom.current) {
      const from = deckFrom.current;
      deckFrom.current = null;
      anims.push(moveDeck(btn, from, () => {}));
    }
    return () => {
      // 단계를 떠나거나 개발 모드가 이펙트를 두 번 돌리면 — 멈추고 transform을 걷는다
      alive = false;
      for (const a of anims) a?.cancel();
      if (phase === 'opening') cancelFlipSounds();
      if (btn) btn.style.transform = '';
      for (const c of cards) c.style.transform = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, scene]);

  const open = (viaKeyboard: boolean) => {
    if (scene !== 'title' || phase !== 'closed') return;
    markOpeningSeen();
    focusAfterOpen.current = viaKeyboard;
    deckFrom.current = deckBtnRef.current?.getBoundingClientRect() ?? null;
    fromClosed.current = true;
    setPhase('opening');
  };

  // 도토리 카드 — 카드가 모두 덱에 얹히고(누른 카드가 마지막에 맨 위로) 덱이 왼쪽으로 나간 뒤 갤러리 북으로
  const leaveToCards = (acornEl: HTMLDivElement | null) => {
    if (phase !== 'open' || !acornEl) return;
    playCardFlip();
    setPhase('leaving');
    const deck = deckRef.current;
    const btn = deckBtnRef.current;
    const go = () => {
      setCardsReturn({ stage, kind });
      markFromLobby();
      onOpenCards();
    };
    if (!deck || !btn) return go();
    const slot = acornEl.closest<HTMLElement>('.title-slot');
    if (slot) slot.style.zIndex = '3'; // 가운데 카드(z 2)보다 위로 얹힌다
    const others = cardsOf(scene).filter(c => c !== acornEl);
    // 거둬들이기는 배열의 끝에서부터다. 왼쪽 카드 장면(chosen)은 감춰 둔 덱이 먼저 다시 보인다(CSS — leaving)
    returnToDeck([acornEl, ...others], deck, () => slideDeckOut(btn, go), scene === 'chosen' && !prefersReducedMotion() ? 300 : 0);
  };

  const press = (key: string, el: HTMLDivElement | null) => {
    if (phase !== 'open') return;
    if (key === 'acorn') return leaveToCards(el);
    if (key === 'exit') return setPhase('closing');
    if ((key === 'normal' || key === 'enhance') && !onPick(key)) return;
    playCardFlip();
    if (key === 'start') onGo('kind');
    else if (key === 'join') onGo('join');
  };

  // 가리키면 기술 카드처럼 기운다 — 마우스 · 펜일 때만(손가락은 굳는 hover가 된다, CLAUDE.md "홀로 효과는 data-hover가 켠다")
  const tilt = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || phase !== 'open') return;
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    el.setAttribute('data-hover', '');
    el.style.setProperty('--rx', `${(-py * 12).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${(px * 14).toFixed(2)}deg`);
  };
  const untilt = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    el.removeAttribute('data-hover');
    el.style.removeProperty('--rx');
    el.style.removeProperty('--ry');
  };

  const renderCard = (s: Scene, c: CardDef, i: number) => {
    // 왼쪽(chosen)의 일반전 / 강화전 카드는 누를 것이 없다(뒤로가기가 그 장면을 되돌린다) — 도토리 카드만 누른다
    const pressable = !(s === 'chosen' && c.key !== 'acorn');
    return (
      <div key={c.key} className={`title-slot title-slot-${c.key}`} data-art={c.art ? '' : undefined}>
        <div className="title-tilt" onPointerMove={pressable ? tilt : undefined} onPointerLeave={untilt}>
          <div ref={el => { cardEls.current[s][i] = el; }} className="title-card">
            <div className="title-face title-face-front" data-tone={c.tone}>
              <button
                ref={c.key === 'start' ? startRef : undefined}
                type="button"
                className="title-face-body"
                style={c.art ? ({ ['--art' as string]: `url(${c.art})` } as React.CSSProperties) : undefined}
                disabled={!pressable}
                onClick={e => press(c.key, e.currentTarget.closest<HTMLDivElement>('.title-card'))}
              >
                <b>{c.label}</b>
                {c.sub && <small>{c.sub}</small>}
              </button>
            </div>
            <div className="title-face title-face-back" aria-hidden>
              <CardBack glow={glow} />
            </div>
          </div>
        </div>
      </div>
    );
  };

  const groupInert = phase !== 'open';
  return (
    <div
      className="title-menu"
      data-scene={scene}
      data-phase={phase}
      data-intro={intro || undefined}
      data-enter={ret ? '' : undefined}
    >
      {/* 어둠에서 밝아지는 첫 장면 — 화면 전체(로고 · 바탕까지)를 덮어야 해 body로 portal한다. 다 걷히는 순간 배경 음악 */}
      {intro &&
        createPortal(
          <div className="opening-fade" aria-hidden onAnimationEnd={() => { setIntro(false); startLobbyBgm(); }} />,
          document.body,
        )}
      <OpeningDeck
        glow={glow}
        opened={!(scene === 'title' && phase === 'closed')}
        deckRef={deckRef}
        buttonRef={deckBtnRef}
        onOpen={() => open(false)}
      />
      <div className="title-slots flow-group" data-group="title" inert={scene !== 'title' || groupInert}>
        {TITLE_CARDS.map((c, i) => renderCard('title', c, i))}
      </div>
      <div className="title-slots flow-group" data-group="kind" inert={scene !== 'kind' || groupInert}>
        {KIND_CARDS.map((c, i) => renderCard('kind', c, i))}
      </div>
      <div className="flow-strip flow-group" data-group="chosen" inert={scene !== 'chosen' || groupInert}>
        {chosenCards(chosen.current).map((c, i) => renderCard('chosen', c, i))}
      </div>
      {/* 키보드 — 덱이 button이라 엔터 · 스페이스가 click으로 온다. 그 경우만 초점을 [게임 시작]으로 옮기려고 따로 듣는다 */}
      <KeyboardOpen enabled={scene === 'title' && phase === 'closed'} onOpen={() => open(true)} />
    </div>
  );
}

/** 덱에 초점이 있을 때 엔터 · 스페이스 — click보다 먼저 와서 "키보드로 펼쳤다"를 표시한다 */
function KeyboardOpen({ enabled, onOpen }: { enabled: boolean; onOpen: () => void }) {
  useLayoutEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'Enter' || e.key === ' ') && document.activeElement?.classList.contains('title-deck')) {
        e.preventDefault();
        onOpen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, onOpen]);
  return null;
}
