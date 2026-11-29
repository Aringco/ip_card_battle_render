'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Animal, ClientGameState, SideId } from 'shared';
import { ANIMALS, acornSideOf } from 'shared';
import type { AnimationState } from '@/hooks/useAnimationQueue';
import { opponentOrder, sideColor, sideName } from '@/lib/individual';
import { PlayerCard } from './PlayerCard';
import { SelfPanel } from './SelfPanel';
import { TipHpLine } from './TipHpLine';
import { SkillDetailBody } from './SkillChoiceBar';
import { AcornSummaryView } from './acorn/AcornLayer';

/** 펼친 카드의 순서 — 지금 차례인 상대가 맨 왼쪽, 그다음 차례 순서대로(내 차례면 내 다음 사람부터 — opponentOrder) */
export function fanOrder(gameState: ClientGameState, mySide: SideId | null, activeSide: SideId): SideId[] {
  const base = opponentOrder(gameState, mySide, mySide);
  const at = base.indexOf(activeSide);
  return at <= 0 ? base : [...base.slice(at), ...base.slice(0, at)];
}

const ANIMAL_LABEL: Record<Animal, string> = { sheep: '실용신양', rabbit: '상표토끼', mermaid: '디자인어', tiger: '특허랑이' };

/**
 * 상대 정보 카드 펼치기(docs/OPPONENT_CARDS_ROADMAP.md R2~R5) — 오른쪽 상대 칸을 누르면 그 칸에서 **왼쪽으로** 판 위를 덮으며 펼쳐진다.
 * 카드는 도토리 카드 보기 창처럼 겹쳐 놓이고(다섯 장부터 겹치는 .acorn-slot과 같은 식), 지금 차례인 상대가 맨 왼쪽이다.
 *
 * **초점(focus)**(2026-11-29 요청 — 그 전에는 PC hover에 도토리 요약 툴팁이 떴고 누르면 곧바로 고정했다. 요약이 길면 아래가 잘렸다):
 * - 카드를 누르면 초점 — 펼친 판 안에서 그 카드가 **왼쪽**으로 가고, **오른쪽**에 자세한 정보(차례 끝 체력 증감 · 기술 카드 설명 · 도토리 카드 요약)가
 *   선다(모바일 내 정보 창 MyCardSheet와 같은 배치). 판의 오른쪽 · 기술 카드 띠는 그 사람으로 바뀐다(onPreview).
 * - 초점 간 카드를 한 번 더 누르거나 핀을 누르면 고정하고 닫는다(이미 고정한 사람이면 풀린다 — togglePin).
 * - 판 바깥(투명한 막)을 누르면 판으로 돌아간다(접힘). 펼친 판의 빈 곳을 누르면 목록으로. Esc도 같은 순서(초점 → 목록 → 접힘).
 * - PC(mode 'hover')는 목록에서 카드를 가리키기만 해도 맨 앞으로 오고 판의 오른쪽이 그 사람으로 바뀐다(툴팁은 없다).
 * 카드는 animState를 주면 오른쪽 상대 칸과 같은 SelfPanel(PC · 모바일), 없으면 작은 정보 카드(PlayerCard).
 * 위치는 부모의 CSS가 정한다(className — PC는 판 grid의 board~opp 칸, 모바일은 판 위).
 */
export function OpponentFan({
  open,
  gameState,
  sides,
  activeSide,
  preview,
  pinned,
  mode,
  animState,
  mySide = null,
  className = '',
  onPreview,
  onPin,
  onClose,
}: {
  open: boolean;
  gameState: ClientGameState;
  sides: SideId[];
  activeSide: SideId;
  preview: SideId | null;
  pinned: SideId | null;
  mode: 'hover' | 'focus';
  /** 주면 카드를 오른쪽 상대 칸과 같은 SelfPanel로 그린다 */
  animState?: AnimationState;
  mySide?: SideId | null;
  className?: string;
  onPreview: (side: SideId | null) => void;
  onPin: (side: SideId) => void;
  onClose: () => void;
}) {
  const [focus, setFocus] = useState<SideId | null>(null);
  // 초점 창의 기술 설명 — 고른 동물(동물 단추 · 카드의 동물 줄)
  const [skill, setSkill] = useState<Animal>('tiger');
  // 카드 비율 = 판의 **내 정보 카드**(그 칸을 재어 맞춘다). 카드는 내 카드 크기를 넘지 않되 판 안 높이에 들도록 같은 비율로 줄인다.
  const root = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !animState) return;
    const mine = root.current?.closest('.enh-frame')?.querySelector<HTMLElement>(':scope > .play-cell-exp-a .pcard-frame');
    const r = mine?.getBoundingClientRect();
    const rowH = root.current?.querySelector<HTMLElement>('.ofan-row, .ofan-detail')?.clientHeight ?? 0;
    if (r && r.width > 0 && rowH > 0) {
      const h = Math.min(r.height, rowH);
      setDims({ w: (r.width * h) / r.height, h });
    } else if (rowH > 0) {
      // 모바일 — 판의 정보 카드가 없으니 줄 높이에 맞춘 같은 비율(약 5:7)
      setDims({ w: rowH * 0.698, h: rowH });
    }
  }, [open, animState]);
  useEffect(() => {
    if (open) return;
    setFocus(null);
    onPreview(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  // 초점 간 사람이 판에서 빠지면(탈락 — 목록에서 사라짐) 목록으로
  if (focus !== null && !sides.includes(focus)) setFocus(null);

  const unfocus = () => {
    setFocus(null);
    onPreview(null);
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.pause-dim')) {
        e.preventDefault();
        e.stopPropagation();
        if (focus !== null) unfocus();
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose, focus]);

  const front = focus ?? (mode === 'hover' ? preview : null);
  const enter = (side: SideId) => (e: React.PointerEvent<HTMLElement>) => {
    if (mode !== 'hover' || e.pointerType === 'touch' || focus !== null) return;
    onPreview(side);
  };
  const pinAndClose = (side: SideId) => {
    onPin(side);
    onClose();
  };
  const press = (side: SideId) => (e: React.MouseEvent<HTMLElement>) => {
    e.stopPropagation();
    if (focus !== side) {
      setFocus(side);
      onPreview(side);
      return;
    }
    // 초점 간 카드를 한 번 더 — 고정하고 닫는다(이미 고정한 사람이면 풀린다)
    pinAndClose(side);
  };

  const card = (side: SideId, focused: boolean) =>
    animState ? (
      <div
        className="ofan-cell"
        style={{ ['--pc' as string]: sideColor(gameState, side) }}
        role="option"
        aria-selected={pinned === side}
        tabIndex={0}
        title={focused ? '한 번 더 누르면 고정' : '누르면 자세히'}
        onPointerEnter={enter(side)}
        onClick={press(side)}
        onKeyDown={e => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          if (focus !== side) {
            setFocus(side);
            onPreview(side);
          } else pinAndClose(side);
        }}
      >
        <SelfPanel
          side={side}
          mySide={mySide}
          gameState={gameState}
          animState={animState}
          opponent
          card
          hpBar
          anchors={false}
          pinned={pinned === side}
          onPinClick={() => pinAndClose(side)}
          // 초점 창에서는 동물 줄을 누르면 오른쪽에 그 기술의 설명(툴팁 대신 — 오른쪽 상자가 같은 내용을 보인다)
          rowTips={!focused}
          onAnimalTap={focused ? animal => setSkill(animal) : undefined}
        />
      </div>
    ) : (
      <PlayerCard
        gameState={gameState}
        side={side}
        active={side === activeSide}
        pinned={pinned === side}
        focus={front === side}
        aria-selected={pinned === side}
        onPointerEnter={enter(side)}
        onClick={press(side)}
      />
    );

  const acorn = focus !== null && gameState.enhance?.acorn ? acornSideOf(gameState, focus) : undefined;
  const acornCount = acorn?.owned.length ?? 0;
  const sizeVars = animState && dims ? { ['--w' as string]: `${dims.w}px`, ['--ch' as string]: `${dims.h}px` } : {};

  return (
    <div ref={root} className={`ofan ${className}`} data-open={open || undefined} data-focus={focus !== null || undefined} inert={!open} aria-hidden={!open}>
      {open && <div className="ofan-scrim" onClick={onClose} onPointerDown={e => e.stopPropagation()} />}
      <div
        className="ofan-panel"
        role="listbox"
        aria-label="상대 정보 카드"
        onPointerLeave={mode === 'hover' && focus === null ? () => onPreview(null) : undefined}
        onClick={focus !== null ? unfocus : undefined}
      >
        <p className="ofan-tip">
          {focus !== null ? '카드를 한 번 더 누르면 고정 · 빈 곳을 누르면 목록으로' : mode === 'hover' ? '가리키면 판에 그 사람의 정보 · 누르면 자세히' : '누르면 자세히'}
        </p>
        {focus === null ? (
          <div
            className="ofan-row"
            data-variant={animState ? 'panel' : 'card'}
            style={{ ['--n' as string]: sides.length, ...sizeVars }}
          >
            {sides.map(side => (
              <div key={side} className="ofan-slot" data-front={front === side || undefined}>
                {card(side, false)}
              </div>
            ))}
          </div>
        ) : (
          <div className="ofan-detail" data-variant={animState ? 'panel' : 'card'} style={sizeVars}>
            <div className="ofan-slot ofan-detail-card" data-front>
              {card(focus, true)}
            </div>
            {/* 오른쪽 — 자세한 정보. 누름이 빈 곳(목록으로)으로 번지지 않게 막는다 */}
            <div className="ofan-info" onClick={e => e.stopPropagation()}>
              <p className="ofan-info-name">
                <span className="ofan-info-dot" style={{ background: sideColor(gameState, focus) }} aria-hidden />
                {sideName(gameState, focus)}
                {pinned === focus && <span className="ofan-info-pinned">고정됨</span>}
              </p>
              <div className="ofan-info-hp"><TipHpLine gameState={gameState} side={focus} /></div>
              <p className="ofan-info-hint">카드를 한 번 더 누르거나 핀을 누르면 고정 · 바깥을 누르면 판으로</p>
              <div className="ofan-info-cols">
                <section className="ofan-info-skill">
                  <div className="ofan-info-tabs" role="tablist" aria-label="기술 카드">
                    {ANIMALS.map(a => (
                      <button key={a} type="button" role="tab" aria-selected={skill === a} title={ANIMAL_LABEL[a]} onClick={() => setSkill(a)}>
                        <img src={`/howto/face_${a}.webp`} alt={ANIMAL_LABEL[a]} draggable={false} />
                      </button>
                    ))}
                  </div>
                  <div className="ofan-info-skill-body acorn-sum-tip-skill">
                    <SkillDetailBody gameState={gameState} team={focus} animal={skill} />
                  </div>
                </section>
                {gameState.enhance?.acorn && (
                  <section className="ofan-info-acorn">
                    <p className="ofan-info-head">🌰 도토리 카드 <b className="tabular-nums">{acornCount}장</b></p>
                    {acornCount > 0 ? <AcornSummaryView side={acorn} /> : <p className="ofan-info-none">아직 고른 도토리 카드가 없어요</p>}
                  </section>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
