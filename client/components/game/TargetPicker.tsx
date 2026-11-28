'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ClientGameState, SideId } from 'shared';
import { targetPreview } from '@/lib/skills';
import { PlayerCard } from './PlayerCard';

/** 상대를 고르는 기술 — 특허랑이(언제나)와 디자인어(개인전 강화 방 Lv.6+ — shared의 needsTarget) */
export type TargetSkill = 'tiger' | 'mermaid';

const TEXT: Record<TargetSkill, { aria: string; title: string; sub: string }> = {
  tiger: { aria: '특허랑이로 노릴 상대 고르기', title: '누구에게서 빼앗을까요?', sub: '🐯 특허랑이가 상대의 체력을 빼앗아 와요' },
  mermaid: { aria: '디자인어로 노릴 상대 고르기', title: '누구의 배율을 깎을까요?', sub: '🧜‍♀️ 디자인어가 상대의 배율을 나눠요(Lv.Max는 효과까지)' },
};

/** 마감 시각까지 남은 초(올림) — 멈춰 있으면 그대로 둔다. */
function useSecondsLeft(deadline: number, paused: boolean): number {
  const [left, setLeft] = useState(() => Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
  useEffect(() => {
    if (paused) return;
    const tick = () => setLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [deadline, paused]);
  return left;
}

/** 고른 기술 카드를 1.3배로 키워 화면 아래 가운데로 옮겨 놓는 배율 · 아래 여백(px) */
const LIFT_SCALE = 1.3;
const LIFT_BOTTOM = 18;

/**
 * 고른 기술 카드 들어 올리기(docs/OPPONENT_CARDS_ROADMAP.md R7) — 그 카드(.holo-cell)를 **복제해** 이 막 위에 같은 자리 · 같은 크기로 놓고,
 * 화면 아래 가운데로 1.3배 키우며 옮긴다. 원래 카드는 그동안 숨기고, 막이 닫히면 되살린다(대상을 고르면 원래 카드가 그 자리에서 바닥에 찍힌다 —
 * SkillChoiceBar의 미룬 slam). 카드의 크기 · 글자는 물려받는 CSS 변수(--sv · --card-r …)로 정해지므로 원래 카드의 변수를 복제에 옮겨 적는다.
 * 돌려주는 값 = 들어 올린 카드가 차지하는 아래쪽 높이(그 위로 정보 카드를 놓는다).
 */
function useSkillLift(layer: React.RefObject<HTMLDivElement | null>, cell: HTMLElement | null | undefined): number {
  const [liftH, setLiftH] = useState(0);
  useLayoutEffect(() => {
    const host = layer.current;
    if (!host || !cell || !cell.isConnected) return;
    const r = cell.getBoundingClientRect();
    if (r.width === 0) return;
    const cs = getComputedStyle(cell);
    const wrap = document.createElement('div');
    wrap.className = 'tpick-lift';
    for (let i = 0; i < cs.length; i++) {
      const name = cs[i];
      if (name.startsWith('--')) wrap.style.setProperty(name, cs.getPropertyValue(name));
    }
    wrap.style.fontSize = cs.fontSize;
    Object.assign(wrap.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    const clone = cell.cloneNode(true) as HTMLElement;
    for (const a of ['data-hover', 'data-slam', 'data-flat', 'style']) clone.removeAttribute(a);
    clone.querySelectorAll('[data-guide], .guide-finger').forEach(n => n.remove());
    clone.setAttribute('aria-hidden', 'true');
    clone.setAttribute('inert', '');
    wrap.appendChild(clone);
    host.appendChild(wrap);
    cell.style.visibility = 'hidden';
    // 1.3배 — 다만 화면 높이의 42%를 넘지 않게(가로 폰은 높이가 390px 남짓이라 1.3배면 정보 카드가 들어갈 자리가 없다)
    const scale = Math.min(LIFT_SCALE, (window.innerHeight * 0.42) / r.height);
    const dx = window.innerWidth / 2 - (r.left + r.width / 2);
    const dy = window.innerHeight - LIFT_BOTTOM - (r.height * scale) / 2 - (r.top + r.height / 2);
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    wrap.animate(
      [{ transform: 'none' }, { transform: `translate(${dx}px, ${dy}px) scale(${scale})` }],
      { duration: still ? 0 : 420, easing: 'cubic-bezier(0.2, 0.8, 0.25, 1)', fill: 'forwards' },
    );
    setLiftH(r.height * scale + LIFT_BOTTOM * 2);
    return () => {
      wrap.remove();
      cell.style.visibility = '';
    };
  }, [layer, cell]);
  return liftH;
}

/**
 * 개인전 — 상대를 고르는 기술(특허랑이 · 강화 방 Lv.6+ 디자인어)의 대상 고르기(요구 G2 → 2026-11-28 정보 카드 — docs/OPPONENT_CARDS_ROADMAP.md R6~R10).
 *
 * - 화면이 어두워지고(검정 0.6) 고른 기술 카드가 1.3배로 커지며 화면 아래 가운데로 옮겨 가고(useSkillLift), 상대 정보 카드(PlayerCard)가 나열된다.
 * - PC(mode 'hover'): 가리킨 카드가 좌우로 떨고 · 동물 얼굴이 우는 얼굴 · 위에 남은 체력 → 맞은 뒤 체력(증감) · 출혈/지속 회복. 누르면 확정.
 *   숫자 키 1~7로도 고른다. ESC · 바깥 클릭 · [취소]로 닫는다(다른 기술로 바꿀 수 있게).
 * - 모바일(mode 'focus'): 한 번 누르면 focus(떨림 · 우는 얼굴 · 미리보기), focus된 카드를 한 번 더 누르면 확정. focus는 부모가 쥔다
 *   (고른 채 오른쪽 → 왼쪽으로 밀면 그 상대의 카드 상세 — MobileIndividualLayout).
 * - 대상은 **순위가 정해지지 않은 다른 사람**이다(서버도 같은 규칙으로 거른다). 1:1 판에서는 이 화면을 띄우지 않는다.
 * - ⚠️ **턴 타이머는 멈추지 않는다.** 남은 시간을 함께 보인다. 차례가 끝나면 부모가 닫는다.
 * - ⚠️ 일시정지 창이 떠 있으면 키를 받지 않는다 — 멈춤 창은 화면만 덮고 키보드는 덮지 못한다.
 */
export function TargetPicker({
  gameState,
  previewState,
  team,
  animal = 'tiger',
  targets,
  lethalTargets = [],
  turnDeadline,
  paused,
  sourceCell,
  mode = 'hover',
  focus: focusProp,
  onFocus,
  onPick,
  onCancel,
}: {
  /** 화면상 값(체력 · 지속 효과 — withDisplayedHp) — 카드가 그린다 */
  gameState: ClientGameState;
  /** 미리보기 계산용(내 화면상 경험치 · 배율) — 없으면 gameState */
  previewState?: ClientGameState;
  /** 기술을 쓰는 편(나) — 미리보기 계산 */
  team: SideId | null;
  animal?: TargetSkill;
  /** 고를 수 있는 편들(왼쪽부터 = 숫자 키 순서) */
  targets: SideId[];
  /** 이번 기술로 끝낼 수 있는 상대 — "마무리" */
  lethalTargets?: SideId[];
  turnDeadline?: number;
  paused: boolean;
  /** 고른 기술 카드(.holo-cell) — 복제해 화면 아래 가운데로 들어 올린다 */
  sourceCell?: HTMLElement | null;
  mode?: 'hover' | 'focus';
  focus?: SideId | null;
  onFocus?: (side: SideId | null) => void;
  onPick: (target: SideId) => void;
  onCancel: () => void;
}) {
  const secondsLeft = useSecondsLeft(turnDeadline ?? 0, paused || turnDeadline === undefined);
  const layer = useRef<HTMLDivElement>(null);
  const liftH = useSkillLift(layer, sourceCell);
  const [hover, setHover] = useState<SideId | null>(null);
  const aimed = mode === 'focus' ? (focusProp ?? null) : hover;

  useEffect(() => {
    if (mode !== 'hover') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      // 멈춰 있거나 일시정지 메뉴가 열려 있으면 이 판의 키를 받지 않는다(메뉴 뒤에서 기술이 나가 버린다).
      if (paused || document.querySelector('.pause-dim')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
        return;
      }
      const i = Number(e.key) - 1;
      if (!Number.isInteger(i) || i < 0 || i >= targets.length) return;
      e.preventDefault();
      onPick(targets[i]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, paused, targets, onPick, onCancel]);

  const calc = previewState ?? gameState;
  return (
    <div
      ref={layer}
      className="tpick"
      data-mode={mode}
      role="dialog"
      aria-label={TEXT[animal].aria}
      style={{ ['--lift-h' as string]: `${liftH}px`, ['--n' as string]: targets.length }}
      onClick={e => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="tpick-head" onClick={e => { if (e.target === e.currentTarget) onCancel(); }}>
        <p className="tpick-title">{TEXT[animal].title}</p>
        <p className="tpick-sub">
          {TEXT[animal].sub}
          {turnDeadline !== undefined && (
            <> · 남은 시간 <strong className="tabular-nums">{secondsLeft}</strong>초</>
          )}
          {mode === 'focus' && <> · {aimed ? '한 번 더 누르면 확정' : '상대 카드를 누르세요'}</>}
        </p>
      </div>
      <div className="tpick-row" onClick={e => { if (e.target === e.currentTarget) onCancel(); }}>
        {targets.map((side, i) => {
          const on = aimed === side;
          return (
            <div key={side} className="tpick-slot" data-aimed={on || undefined}>
              <PlayerCard
                gameState={gameState}
                side={side}
                index={mode === 'hover' ? i + 1 : undefined}
                crying={on}
                focus={on}
                lethal={lethalTargets.includes(side)}
                preview={on && team ? targetPreview(calc, team, animal, side) : null}
                aria-keyshortcuts={mode === 'hover' ? String(i + 1) : undefined}
                onPointerEnter={mode === 'hover' ? e => { if (e.pointerType !== 'touch') setHover(side); } : undefined}
                onPointerLeave={mode === 'hover' ? () => setHover(h => (h === side ? null : h)) : undefined}
                onFocus={mode === 'hover' ? () => setHover(side) : undefined}
                onClick={() => {
                  if (mode === 'focus' && focusProp !== side) {
                    onFocus?.(side);
                    return;
                  }
                  onPick(side);
                }}
              />
            </div>
          );
        })}
      </div>
      <button type="button" className="tpick-cancel" onClick={onCancel}>
        취소{mode === 'hover' ? ' (Esc)' : '(다른 기술 고르기)'}
      </button>
    </div>
  );
}
