'use client';

import type { Ref } from 'react';
import { CardBack } from '@/components/game/acorn/AcornCard';
import type { DeckGlow } from './OpeningLayer';

/** 더미 두께로 그리는 아래 장수 — 한 장마다 1.5px씩 어긋나 쌓인다 */
const SHEETS = 7;

/**
 * 오프닝의 뒷면 카드 덱(docs/OPENING_ROADMAP.md §3) — 로비 바탕 왼쪽. 살짝 숨 쉬듯 떠 있고(눌러 보라는 표시) "카드를 눌러 시작" 안내가 붙는다.
 * 덱은 `<button>`이라 키보드 엔터 · 스페이스로도 펼친다. 펼친 뒤에도 그대로 남고, 다시 눌러도 아무 일 없다(onOpen이 무시한다).
 * 도토리 색(glow)은 접속마다 무작위 하나 — 덱 전체가 같은 색이다.
 */
export function OpeningDeck({
  glow,
  opened,
  deckRef,
  buttonRef,
  onOpen,
}: {
  glow: DeckGlow;
  opened: boolean;
  /** 맨 위 카드 — 펼치기가 여기서 출발한다 */
  deckRef: Ref<HTMLSpanElement>;
  /** 덱 전체(안내 문구 포함) — 가운데 ↔ 왼쪽으로 옮길 때(OpeningLayer의 moveDeck) */
  buttonRef?: Ref<HTMLButtonElement>;
  onOpen: () => void;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className="title-deck"
      data-opened={opened || undefined}
      onClick={onOpen}
      aria-label={opened ? '카드 덱' : '카드를 눌러 시작'}
      aria-disabled={opened || undefined}
    >
      <span className="title-deck-pile">
        {Array.from({ length: SHEETS }, (_, i) => (
          <span key={i} className="title-deck-sheet" style={{ ['--i' as string]: SHEETS - i } as React.CSSProperties} aria-hidden>
            <CardBack glow={glow} />
          </span>
        ))}
        <span ref={deckRef} className="title-deck-top" aria-hidden>
          <CardBack glow={glow} />
        </span>
      </span>
      {!opened && <span className="title-deck-hint">카드를 눌러 시작</span>}
    </button>
  );
}
