'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Animal, ClientGameState, SideId } from 'shared';
import type { AnimationState } from '@/hooks/useAnimationQueue';
import { finishLabel, finishTone, isFinished, sideColor, sideName } from '@/lib/individual';
import { groupBySquad, squadColor } from '@/lib/squads';
import { CardSpread, CardSpreadItem } from '@/components/ui/CardSpread';
import { PlayerCard } from './PlayerCard';
import { SelfPanel } from './SelfPanel';
import { SquadGauge } from './SquadGauge';
import { TipHpLine } from './TipHpLine';
import { PlayerInfoCols } from './PlayerInfoCols';
import { AcornSummaryTip } from './acorn/AcornSummaryTip';

/** 정보 칸의 차례 한 줄 — 지금 차례 · 다음 차례 · n번째 뒤(살아 있는 사람만 센다) · 순위가 정해졌으면 그 순위 */
function turnText(gameState: ClientGameState, side: SideId, activeSide: SideId): string {
  const done = finishLabel(gameState, side);
  if (done) return done;
  if (side === activeSide) return '지금 차례';
  const order = gameState.turnOrder;
  const at = order.indexOf(activeSide);
  let n = 0;
  for (let i = 1; i <= order.length; i++) {
    const s = order[(at + i) % order.length];
    if (isFinished(gameState, s)) continue;
    n++;
    if (s === side) return n === 1 ? '다음 차례' : `${n}번째 뒤 차례`;
  }
  return '';
}

/** 펼친 카드의 순서 — 지금 차례인 상대가 맨 왼쪽, 그다음 차례 순서대로. base = 차례 순서의 상대들(lib/squads.ts의 boardSides) */
export function fanOrder(base: SideId[], activeSide: SideId): SideId[] {
  const at = base.indexOf(activeSide);
  return at <= 0 ? base : [...base.slice(at), ...base.slice(0, at)];
}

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
  self = false,
  canPin = true,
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
  /**
   * 내 정보 카드 펼치기(PC — 2026-11-29 요청 "내 플레이어 카드도 확장"): sides의 한 사람(나)을 곧바로 초점으로 연다 — 목록 · 고정 · 미리보기가 없고,
   * 초점을 풀면(빈 곳 · Esc · 카드를 한 번 더) 접힌다
   */
  self?: boolean;
  /** 강화전 팀전의 우리 팀 펼치기에는 고정이 없다 */
  canPin?: boolean;
  onPreview: (side: SideId | null) => void;
  onPin: (side: SideId) => void;
  onClose: () => void;
}) {
  const noPin = self || !canPin;
  const [focusState, setFocus] = useState<SideId | null>(null);
  const focus = self ? (open ? (sides[0] ?? null) : null) : focusState;
  // 모바일(focus) 목록 — 한 번 누르면 그 카드가 앞으로(초점 표시), 한 번 더 누르면 자세히(2026-11-29 요청)
  const [tapFront, setTapFront] = useState<SideId | null>(null);
  // PC 목록에서 가리킨 카드 — 도토리 카드 요약 툴팁의 기준 자리(2026-11-29 요청 "도토리 툴팁이 안 뜬다" — 초점으로 바꾸며 걷었던 것을 되살렸다.
  // 설정의 툴팁 '도토리'를 따른다 — AcornSummaryTip)
  const [hoverEl, setHoverEl] = useState<HTMLElement | null>(null);
  const preview_ = (side: SideId | null) => {
    if (!self) onPreview(side);
  };
  // 초점 창의 기술 설명 — 고른 동물(동물 단추 · 카드의 동물 줄)
  const [skill, setSkill] = useState<Animal>('tiger');
  // 카드 비율 = 판의 **내 정보 카드**(그 칸을 재어 맞춘다). 카드는 내 카드 크기를 넘지 않되 판 안 높이에 들도록 같은 비율로 줄인다.
  const root = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !animState) return;
    const mine = root.current?.closest('.enh-frame')?.querySelector<HTMLElement>(':scope > .play-cell-exp-a .pcard-frame');
    const r = mine?.getBoundingClientRect();
    const rowH = root.current?.querySelector<HTMLElement>('.sq-box-row, .ofan-row:not([data-squads]), .ofan-detail')?.clientHeight ?? 0;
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
    setTapFront(null);
    preview_(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  // 초점 간 사람이 판에서 빠지면(탈락 — 목록에서 사라짐) 목록으로
  if (focusState !== null && !sides.includes(focusState)) setFocus(null);

  const unfocus = () => {
    if (self) {
      onClose();
      return;
    }
    setFocus(null);
    preview_(null);
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.pause-dim')) {
        e.preventDefault();
        e.stopPropagation();
        if (focus !== null && !self) unfocus();
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose, focus]);

  const front = focus ?? (mode === 'hover' ? preview : tapFront);
  const enter = (side: SideId) => (e: React.PointerEvent<HTMLElement>) => {
    if (mode !== 'hover' || e.pointerType === 'touch' || focus !== null) return;
    setHoverEl(e.currentTarget);
    preview_(side);
  };
  const pinAndClose = (side: SideId) => {
    if (!noPin) onPin(side);
    onClose();
  };
  const press = (side: SideId) => (e: React.MouseEvent<HTMLElement>) => {
    e.stopPropagation();
    if (focus !== side) {
      // 모바일 목록 — 첫 누름은 앞으로만(판의 오른쪽 · 기술 카드 띠는 그 사람으로), 같은 카드를 한 번 더 누르면 자세히
      if (mode === 'focus' && focus === null && tapFront !== side) {
        setTapFront(side);
        preview_(side);
        return;
      }
      setFocus(side);
      setHoverEl(null);
      preview_(side);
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
        // 순위가 정해진 사람 — 탈락 · 기권 회색, 그 밖에는 순위 색(금 · 은 · 구리 — lib/individual finishTone, 22-player-cards.css)
        data-finish={finishTone(gameState, side)}
        role="option"
        aria-selected={pinned === side}
        tabIndex={0}
        title={noPin && focused ? '한 번 더 누르면 접기' : self ? '' : focused ? '한 번 더 누르면 고정' : mode === 'focus' && tapFront !== side ? '누르면 앞으로' : '누르면 자세히'}
        onPointerEnter={enter(side)}
        onClick={press(side)}
        onKeyDown={e => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          if (focus !== side) {
            setFocus(side);
            preview_(side);
          } else pinAndClose(side);
        }}
      >
        <SelfPanel
          side={side}
          mySide={mySide}
          gameState={gameState}
          animState={animState}
          opponent={side !== mySide}
          card
          hpBar
          anchors={false}
          // 내 카드에는 핀이 없다(고정은 오른쪽 상대 칸의 일이다)
          pinned={noPin ? undefined : pinned === side}
          onPinClick={noPin ? undefined : () => pinAndClose(side)}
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

  const sizeVars = animState && dims ? { ['--w' as string]: `${dims.w}px`, ['--ch' as string]: `${dims.h}px` } : {};

  const slot = (side: SideId, i: number, list: SideId[]) => (
    <CardSpreadItem
      key={side}
      className="ofan-slot"
      data-front={front === side || undefined}
      // 앞 카드의 둥근 왼쪽 모서리 자리에 뒤 카드의 테 색을 깐다(25-card-spread.css — 뒤 카드의 까만 몸통이 비쳤다)
      prevColor={i > 0 ? sideColor(gameState, list[i - 1]) : undefined}
    >
      {card(side, false)}
    </CardSpreadItem>
  );
  // 겹친 귀퉁이 채우기 — PC(정보창 카드)만
  const corners = !!animState;

  return (
    <div ref={root} className={`ofan ${className}`} data-open={open || undefined} data-focus={focus !== null || undefined} inert={!open} aria-hidden={!open}>
      {open && <div className="ofan-scrim" onClick={onClose} onPointerDown={e => e.stopPropagation()} />}
      <div
        className="ofan-panel"
        role="listbox"
        aria-label="상대 정보 카드"
        onPointerLeave={mode === 'hover' && focus === null ? () => { setHoverEl(null); preview_(null); } : undefined}
        onClick={focus !== null ? unfocus : tapFront !== null ? () => { setTapFront(null); preview_(null); } : undefined}
      >
        <p className="ofan-tip">
          {self
            ? '빈 곳 · 바깥을 누르면 접기'
            : focus !== null
              ? `카드를 한 번 더 누르면 ${noPin ? '접기' : '고정'} · 빈 곳을 누르면 목록으로`
              : mode === 'hover'
                ? '가리키면 판에 그 사람의 정보 · 누르면 자세히'
                : tapFront !== null
                  ? '앞에 선 카드를 한 번 더 누르면 자세히'
                  : '누르면 앞으로 · 한 번 더 누르면 자세히'}
        </p>
        {focus === null ? (
          gameState.squads ? (
            <div className="ofan-row" data-variant={animState ? 'panel' : 'card'} data-squads="" style={{ ['--n' as string]: sides.length, ...sizeVars }}>
              {/* 강화전 팀전 — 팀마다 그 팀 색 상자 하나(머리에 팀 게이지), 상자마다 한 줄 */}
              {groupBySquad(gameState, sides).map(g => (
                <div key={g.squad} className="sq-box" style={{ ['--n' as string]: g.sides.length, ['--sq' as string]: squadColor(g.squad!) }}>
                  <SquadGauge gameState={gameState} side={g.sides[0]} mySide={mySide} />
                  <CardSpread className="sq-box-row" n={g.sides.length} corners={corners}>{g.sides.map(slot)}</CardSpread>
                </div>
              ))}
            </div>
          ) : (
            <CardSpread className="ofan-row" n={sides.length} corners={corners} data-variant={animState ? 'panel' : 'card'} style={sizeVars}>
              {sides.map(slot)}
            </CardSpread>
          )
        ) : (
          <div className="ofan-detail" data-variant={animState ? 'panel' : 'card'} style={sizeVars}>
            <div className="ofan-slot ofan-detail-card" data-front>
              {card(focus, true)}
            </div>
            {/* 오른쪽 — 자세한 정보. 누름이 빈 곳(목록으로)으로 번지지 않게 막는다 */}
            {/* PC는 세 칸(2026-11-29 요청 — 위아래로 쌓았더니 정보가 잘렸다): ① 색 · 닉네임 · 차례 · 체력 · 출혈/회복 ② 기술 카드 ③ 도토리 카드.
                모바일은 ①이 위 머리줄, ②③이 아래 두 칸 그대로다(22-player-cards.css) */}
            <div className="ofan-info" onClick={e => e.stopPropagation()}>
              <div className="ofan-info-meta">
                <p className="ofan-info-name">
                  <span className="ofan-info-dot" style={{ background: sideColor(gameState, focus) }} aria-hidden />
                  <span className="ofan-info-nick">{sideName(gameState, focus)}</span>
                  {self && <span className="ofan-info-pinned">나</span>}
                  {!self && pinned === focus && <span className="ofan-info-pinned">고정됨</span>}
                </p>
                <p className="ofan-info-turn">{turnText(gameState, focus, activeSide)}</p>
                <div className="ofan-info-hp"><TipHpLine gameState={gameState} side={focus} /></div>
                <p className="ofan-info-hint">
                  {noPin ? '카드를 한 번 더 누르거나 바깥을 누르면 접기' : '카드를 한 번 더 누르거나 핀을 누르면 고정 · 바깥을 누르면 판으로'}
                </p>
              </div>
              <PlayerInfoCols gameState={gameState} side={focus} skill={skill} onSkill={setSkill} />
            </div>
          </div>
        )}
      </div>
      {open && !self && mode === 'hover' && focus === null && preview !== null && hoverEl && (
        <AcornSummaryTip
          gameState={gameState}
          side={preview}
          anchor={hoverEl}
          placement="corner"
          hpLine={<TipHpLine gameState={gameState} side={preview} />}
        />
      )}
    </div>
  );
}
