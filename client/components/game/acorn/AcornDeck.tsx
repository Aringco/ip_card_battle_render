'use client';

import { useEffect, useRef, useState } from 'react';
import { CardSpread, CardSpreadItem } from '@/components/ui/CardSpread';
import { createPortal } from 'react-dom';
import type { ClientGameState, SideId } from 'shared';
import { acornCard, acornSkinOf } from 'shared';
import { AcornCard } from './AcornCard';
import { AcornSummaryTip } from './AcornSummaryTip';

/** 더미 두께로 그리는 장수 상한 — 그 이상은 두께가 더 늘지 않고 장수 표시만 오른다 */
const MAX_SHEETS = 12;

/**
 * PC 카드 강화 판의 도토리 카드 더미(2026-11-28 요청 — 체력 구슬 자리). 왼쪽은 나, 오른쪽은 상대.
 * 축제에서 고를 때마다 한 장씩 쌓이고 **가장 최근에 고른 카드가 맨 위**(앞면)다. 그 아래 카드는 가장자리만 보이는 종이 층으로 그려
 * 한 장 쌓일 때마다 더미가 그만큼 두꺼워진다(층 색은 그 카드의 단계). 더미와 장수만 보인다:
 * 더미를 가리키면 도토리 카드 요약 툴팁(설정의 툴팁 '도토리'), **누르면 그 자리에서 펼쳐진다**(2026-11-29 요청 — 카드 보기 창(모달) 대신):
 * 왼쪽 더미는 오른쪽으로, 오른쪽 더미는 왼쪽으로 기술 카드 칸까지 넓어지며 가진 카드를 나란히 놓는다(최근 카드가 더미 쪽).
 * 다시 누르거나 바깥을 누르거나 Esc로 접는다. 펼친 판은 판(.enh-frame — grid)에 portal하고 grid 칸 이름으로 자리를 잡는다(17-enhance-pc.css).
 *
 * 얻기 연출의 빛은 `[data-acorn-side] [data-acorn-id]`의 첫 요소로 날아와 앉는다(AcornLayer) — 그래서 맨 위 카드가 그 표식을 단다.
 * ⚠️ 펼친 판의 카드에는 그 표식을 달지 않는다 — 달면 빛이 더미가 아니라 펼친 판으로 날아간다.
 * ⚠️ PC 판에서는 체력 막대(MobileHpBar)의 배지를 끈다(acorns={false}) — 켜 두면 빛이 더미가 아니라 막대 위 배지로 날아간다.
 */
export function AcornDeck({ gameState, side, label }: { gameState: ClientGameState; side: SideId; label: string }) {
  const owned = gameState.enhance?.acorn?.sides[side]?.owned ?? [];
  const n = owned.length;
  const top = n > 0 ? owned[n - 1] : null;
  const sheets = Math.min(Math.max(0, n - 1), MAX_SHEETS);
  // 한 장 늘어난 순간 — 맨 위 카드가 떨어져 앉고 "+1"이 떠오른다(렌더 도중 보정: 이펙트 타이머는 StrictMode가 지운다)
  const [prevN, setPrevN] = useState(n);
  const [added, setAdded] = useState(0);
  if (n !== prevN) {
    setPrevN(n);
    if (n > prevN) setAdded(a => a + 1);
  }
  const def = top ? acornCard(top.id) : null;
  // 더미를 가리키는 동안 — 요약 툴팁의 기준 자리
  const [tipAt, setTipAt] = useState<HTMLElement | null>(null);

  // 펼치기 — 판(.enh-frame)과 펼칠 방향(오른쪽 칸의 더미면 왼쪽으로)
  const pileRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [expand, setExpand] = useState<{ frame: HTMLElement; dir: 'left' | 'right' } | null>(null);
  const toggle = () => {
    setTipAt(null);
    if (expand) {
      setExpand(null);
      return;
    }
    const frame = pileRef.current?.closest<HTMLElement>('.enh-frame');
    if (!frame) return;
    setExpand({ frame, dir: pileRef.current?.closest('.play-cell-hp-b') ? 'left' : 'right' });
  };
  useEffect(() => {
    if (!expand) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target instanceof Node ? e.target : null;
      if (t && (panelRef.current?.contains(t) || pileRef.current?.contains(t))) return;
      setExpand(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.pause-dim')) return;
      e.preventDefault();
      e.stopPropagation();
      setExpand(null);
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [expand]);

  return (
    <div className="acorn-deck" data-expanded={expand ? '' : undefined}>
      <div
        ref={pileRef}
        className="acorn-deck-pile"
        data-acorn-side={side}
        style={{ ['--n' as string]: sheets } as React.CSSProperties}
        onPointerEnter={e => { if (e.pointerType !== 'touch' && !expand) setTipAt(e.currentTarget); }}
        onPointerLeave={() => setTipAt(null)}
      >
        {!top || !def ? (
          <button type="button" className="acorn-deck-empty" onClick={toggle} aria-expanded={!!expand} aria-label={`${label}의 도토리 카드 — 아직 없음`}>
            도토리 카드
          </button>
        ) : (
          <>
            {/* 아래 층 — 아래(오래된 것)부터 차례로 한 층씩 올라간다 */}
            {owned.slice(Math.max(0, n - 1 - MAX_SHEETS), n - 1).map((o, i) => (
              <span
                key={o.id}
                className="acorn-deck-sheet"
                data-skin={acornSkinOf(o.id, o.tier)}
                // --jx — 층마다 조금씩 어긋나게(가지런히 맞추면 한 덩어리 판자처럼 보인다)
                style={{ ['--i' as string]: i, ['--jx' as string]: `${(((i * 37) % 5) - 2) * 0.7}px` } as React.CSSProperties}
                aria-hidden
              />
            ))}
            <button
              key={top.id}
              type="button"
              className="acorn-deck-top"
              data-acorn-id={top.id}
              data-skin={acornSkinOf(top.id, top.tier)}
              onClick={toggle}
              aria-expanded={!!expand}
              aria-label={`${label}의 도토리 카드 ${n}장 — 맨 위 ${def.name}${expand ? ' (접기)' : ' (펼치기)'}`}
            >
              <AcornCard id={top.id} tier={top.tier} compact />
            </button>
            <span className="acorn-deck-count tabular-nums">{n}장</span>
            {added > 0 && <span key={added} className="acorn-deck-plus" aria-hidden>+1</span>}
          </>
        )}
      </div>
      {tipAt && !expand && <AcornSummaryTip gameState={gameState} side={side} anchor={tipAt} placement="corner" />}
      {expand &&
        createPortal(
          <div ref={panelRef} className="acorn-deck-expand" data-dir={expand.dir} role="dialog" aria-label={`${label}의 도토리 카드`}>
            <p className="acorn-deck-expand-head">
              <span>🌰 {label}의 도토리 카드 <b className="tabular-nums">{n}장</b></span>
              <button type="button" className="acorn-deck-expand-close" onClick={() => setExpand(null)} aria-label="접기">✕</button>
            </p>
            {n === 0 ? (
              <p className="acorn-deck-expand-empty">아직 고른 도토리 카드가 없어요</p>
            ) : (
              <CardSpread className="acorn-deck-expand-row" n={n}>
                {/* 언제나 왼쪽부터 얻은 순서대로(2026-11-30 요청 — 예전에는 최근 카드가 더미 쪽 끝이라 왼쪽 더미는 거꾸로였다) */}
                {owned.map(o => (
                  <CardSpreadItem key={o.id} className="acorn-deck-expand-slot" tabIndex={0}>
                    <AcornCard id={o.id} tier={o.tier} />
                  </CardSpreadItem>
                ))}
              </CardSpread>
            )}
          </div>,
          expand.frame,
        )}
    </div>
  );
}
