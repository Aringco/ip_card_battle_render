'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Animal, ClientGameState, SideId } from 'shared';
import { allyPreview, targetPreview } from '@/lib/skills';
import { spreadGap } from '@/lib/cardSpread';
import { groupBySquad, squadColor } from '@/lib/squads';
import { CardSpread, CardSpreadItem } from '@/components/ui/CardSpread';
import type { AnimationState } from '@/hooks/useAnimationQueue';
import { sideColor } from '@/lib/individual';
import { TargetPreviewTag } from './PlayerCard';
import { SelfPanel } from './SelfPanel';
import { SquadGauge } from './SquadGauge';
import { AcornSummaryTip } from './acorn/AcornSummaryTip';
import { TipHpLine } from './TipHpLine';
import { TurnTimer } from './TurnTimer';

/** 상대를 고르는 기술은 특허랑이(언제나)와 상대에게 거는 능력을 고른 디자인어, 아군을 고르는 것은 강화전 팀전의 나머지 셋(shared의 targetSpec) */
const TEXT: Record<string, { aria: string; title: string; sub: string }> = {
  'ally:sheep': { aria: '실용신양을 받을 우리 팀 고르기', title: '누가 더 뽑을까요?', sub: '🐑 실용신양이 다음 차례의 추가 뽑기를 줘요' },
  'ally:rabbit': { aria: '상표토끼를 받을 우리 팀 고르기', title: '누구를 회복할까요?', sub: '🐰 상표토끼가 체력과 보호막을 채워요' },
  'ally:mermaid': { aria: '디자인어를 받을 우리 팀 고르기', title: '누구의 배율을 올릴까요?', sub: '🧜‍♀️ 디자인어가 다음 기술을 더 강하게 해요' },
  'enemy:tiger': { aria: '특허랑이로 노릴 상대 고르기', title: '누구에게서 빼앗을까요?', sub: '🐯 특허랑이가 상대의 체력을 빼앗아 와요' },
  'enemy:mermaid': { aria: '디자인어로 노릴 상대 고르기', title: '누구의 배율을 깎을까요?', sub: '🧜‍♀️ 디자인어가 상대의 배율을 나눠요(Lv.Max는 효과까지)' },
};

/** 고른 기술 카드 — 1.3배로 키워 화면 아래 가운데에 **위쪽 20%만** 보이게 걸쳐 둔다(2026-11-29 요청) */
const LIFT_SCALE = 1.3;
const LIFT_PEEK = 0.2;
/** 정보 카드 비율(판의 내 정보 카드를 재지 못할 때 — 모바일) — 내 정보 카드와 같은 약 5:7 */
const CARD_RATIO = 0.698;

/**
 * 고른 기술 카드 들어 올리기(docs/OPPONENT_CARDS_ROADMAP.md R7) — 그 카드(.holo-cell)를 **복제해** 이 막 위에 같은 자리 · 같은 크기로 놓고
 * 1.3배로 키워 화면 아래 가운데로 옮긴다 — 위쪽 20%만 보이고 나머지는 화면 아래로 숨는다(정보 카드 목록이 화면에 다 들게, 2026-11-29 요청).
 * 누르면 화면 가운데로 올라와 전체가 보이고(centered), 배경을 누르면 다시 내려간다(부모가 centered를 정한다).
 * 원래 카드는 그동안 숨기고 막이 닫히면 되살린다(대상을 고르면 원래 카드가 그 자리에서 바닥에 찍힌다 — SkillChoiceBar의 미룬 slam).
 * 카드의 크기 · 글자는 물려받는 CSS 변수(--sv · --card-r …)로 정해지므로 원래 카드의 변수를 복제에 옮겨 적는다.
 * 돌려주는 값 = 화면 아래에서 보이는 높이(그 위로 정보 카드를 놓는다).
 */
function useSkillLift(
  layer: React.RefObject<HTMLDivElement | null>,
  cell: HTMLElement | null | undefined,
  centered: boolean,
  onPress: () => void,
): number {
  const [peekH, setPeekH] = useState(0);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const geo = useRef<{ peek: string; center: string } | null>(null);
  const press = useRef(onPress);
  press.current = onPress;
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
    wrap.setAttribute('role', 'button');
    wrap.setAttribute('aria-label', '고른 기술 카드 크게 보기');
    wrap.addEventListener('click', e => {
      e.stopPropagation();
      press.current();
    });
    host.appendChild(wrap);
    wrapRef.current = wrap;
    cell.style.visibility = 'hidden';
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cx = vw / 2 - (r.left + r.width / 2);
    // 아래에 걸친 자리 — 1.3배 카드의 위쪽 20%만 화면 안
    const hS = r.height * LIFT_SCALE;
    const peekCenterY = vh - hS * LIFT_PEEK + hS / 2;
    // 가운데 — 화면 높이의 86%를 넘지 않게
    const centerScale = Math.min(LIFT_SCALE, (vh * 0.86) / r.height);
    geo.current = {
      peek: `translate(${cx}px, ${peekCenterY - (r.top + r.height / 2)}px) scale(${LIFT_SCALE})`,
      center: `translate(${cx}px, ${vh / 2 - (r.top + r.height / 2)}px) scale(${centerScale})`,
    };
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    wrap.style.transition = still ? 'none' : 'transform 0.42s cubic-bezier(0.2, 0.8, 0.25, 1)';
    // 한 프레임 뒤에 옮겨야 제자리에서 미끄러져 간다
    const raf = requestAnimationFrame(() => { wrap.style.transform = geo.current!.peek; });
    setPeekH(hS * LIFT_PEEK);
    return () => {
      cancelAnimationFrame(raf);
      wrap.remove();
      wrapRef.current = null;
      cell.style.visibility = '';
    };
  }, [layer, cell]);
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || !geo.current) return;
    wrap.style.transform = centered ? geo.current.center : geo.current.peek;
    wrap.toggleAttribute('data-centered', centered);
  }, [centered]);
  return peekH;
}

/**
 * 개인전 — 상대를 고르는 기술(특허랑이 · 상대에게 거는 능력을 고른 디자인어)의 대상 고르기(docs/OPPONENT_CARDS_ROADMAP.md R6~R10 · 2026-11-29 다시 짬).
 *
 * - 화면이 어두워지고(검정 0.6) 상대 정보 카드가 **한 줄로, 도토리 카드 여러 장처럼 반쯤 겹쳐** 놓인다(네 장 폭 안 — 펼치기와 같은 식).
 *   카드는 판의 정보 카드와 같다(SelfPanel — PC는 내 정보 카드 크기, 모바일은 화면 높이에 맞춘 같은 비율).
 * - 고른 기술 카드는 1.3배로 화면 아래 가운데에 위쪽 20%만 보이게 걸린다. 누르면 가운데로 올라와 전체가 보이고, 배경을 누르면 다시 내려간다.
 *   층 — 내 기술 카드가 정보 카드보다 앞(가려도 된다), 다만 **초점이 간(노리는) 정보 카드가 맨 앞**.
 * - PC(mode 'hover'): 가리키면 초점(떨림 · 우는 얼굴 · 위에 맞은 뒤 체력 · 곁에 도토리 요약), 누르면 그 상대에게 쓴다. 숫자 키 1~7 · Esc.
 * - 모바일(mode 'focus'): 한 번 누르면 초점, 초점 간 카드를 한 번 더 누르면 쓴다(focus는 부모가 쥔다 — 고른 채 밀면 카드 상세).
 * - 대상은 **순위가 정해지지 않은 다른 사람**이다(서버도 같은 규칙으로 거른다). 1:1 판에서는 이 화면을 띄우지 않는다.
 * - ⚠️ **턴 타이머는 멈추지 않는다.** 남은 시간을 함께 보인다. 차례가 끝나면 부모가 닫는다.
 * - ⚠️ 일시정지 창이 떠 있으면 키를 받지 않는다 — 멈춤 창은 화면만 덮고 키보드는 덮지 못한다.
 */
export function TargetPicker({
  gameState,
  previewState,
  team,
  animal = 'tiger',
  kind = 'enemy',
  shown,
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
  animState,
  mySide = null,
}: {
  /** 화면상 값(체력 · 지속 효과 — withDisplayedHp) — 카드가 그린다 */
  gameState: ClientGameState;
  /** 미리보기 계산용(내 화면상 경험치 · 배율) — 없으면 gameState */
  previewState?: ClientGameState;
  /** 기술을 쓰는 편(나) — 미리보기 계산 */
  team: SideId | null;
  animal?: Animal;
  /** 강화전 팀전은 아군을 고르기도 한다 */
  kind?: 'ally' | 'enemy';
  /** 놓을 편들 — targets에 없는 사람(쉬는 중)은 누를 수 없다 */
  shown: SideId[];
  /** 고를 수 있는 편들(왼쪽부터 = 숫자 키 순서) */
  targets: SideId[];
  /** 이번 기술로 끝낼 수 있는 상대 — "마무리" */
  lethalTargets?: SideId[];
  turnDeadline: number;
  paused: boolean;
  /** 고른 기술 카드(.holo-cell) — 복제해 화면 아래 가운데로 들어 올린다 */
  sourceCell?: HTMLElement | null;
  mode?: 'hover' | 'focus';
  focus?: SideId | null;
  onFocus?: (side: SideId | null) => void;
  onPick: (target: SideId) => void;
  onCancel: () => void;
  animState: AnimationState;
  mySide?: SideId | null;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const [centered, setCentered] = useState(false);
  const peekH = useSkillLift(layer, sourceCell, centered, () => setCentered(true));
  const [hover, setHover] = useState<SideId | null>(null);
  const aimed = mode === 'focus' ? (focusProp ?? null) : hover;
  // 노리는 카드 곁의 도토리 카드 요약 툴팁(AcornSummaryTip) — 그 카드의 자리
  const [tipAnchor, setTipAnchor] = useState<HTMLElement | null>(null);

  const boxes = gameState.squads ? groupBySquad(gameState, shown).length : 0;
  // 정보 카드 크기 — PC는 판의 내 정보 카드를 재어 같게, 없으면(모바일) 줄 높이에 맞춘 같은 비율
  const rowRef = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState<{ w: number; h: number; ml: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const row = rowRef.current;
      if (!row) return;
      const mine = document.querySelector<HTMLElement>('.enh-frame > .play-cell-exp-a .pcard-frame')?.getBoundingClientRect();
      // 강화전 팀전은 카드가 팀 상자(게이지 · 안여백) 안에 놓인다
      const g = boxes;
      const pad = mode === 'focus' ? 14 : 20;
      const availH = row.clientHeight - 8 - (g && (mode === 'focus' ? 60 : 110));
      let h = mine && mine.width > 0 ? Math.min(mine.height, availH) : availH;
      let w = mine && mine.width > 0 ? (mine.width * h) / mine.height : h * CARD_RATIO;
      // 한 줄 — **게임 판의 폭**만큼 펼친다(2026-11-29 요청 — 그 전에는 네 장 폭 안에서 반쯤 겹쳤다). 판 폭에 다 들어가면 그 폭을 고루 나눠
      // 띄우고(사이는 카드 폭의 60%까지 — 두세 장이 판 양 끝으로 흩어지지 않게), 넘치면 그만큼 겹친다. PC가 아니면(판이 없으면) 화면 폭의 94%
      const n = shown.length;
      const maxW = window.innerWidth * 0.94;
      if (w > maxW) { h = (h * maxW) / w; w = maxW; }
      const board = document.querySelector<HTMLElement>('.enh-frame')?.getBoundingClientRect().width ?? 0;
      const avail = Math.min(board > 0 ? board : maxW, maxW);
      // 모바일(focus)은 고루 띄우지 않고 좁은 간격으로 **가운데에 모은다**(2026-11-29 요청 — 두세 장이 화면 양 끝으로 흩어졌다)
      const ml = spreadGap({ n, w, avail, maxGap: mode === 'focus' ? 10 : w * 0.6, groups: g, groupPad: pad, groupGap: 10 });
      setDims({ w, h, ml });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [shown.length, boxes, peekH, mode]);

  useEffect(() => {
    if (mode !== 'hover') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      // 멈춰 있거나 일시정지 메뉴가 열려 있으면 이 판의 키를 받지 않는다(메뉴 뒤에서 기술이 나가 버린다).
      if (paused || document.querySelector('.pause-dim')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation(); // 일시정지 메뉴(PauseMenu)도 Esc를 듣는다 — 먼저 받아 거기서 끝낸다
        if (centered) setCentered(false);
        else onCancel();
        return;
      }
      const i = Number(e.key) - 1;
      if (!Number.isInteger(i) || i < 0 || i >= targets.length) return;
      e.preventDefault();
      onPick(targets[i]);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mode, paused, targets, onPick, onCancel, centered]);

  // 배경 — 기술 카드가 가운데에 올라와 있으면 내려 보내고, 아니면 닫는다
  const onBackdrop = () => {
    if (centered) setCentered(false);
    else onCancel();
  };

  const calc = previewState ?? gameState;
  const text = TEXT[`${kind}:${animal}`];
  const previewOf = (side: SideId) => (kind === 'ally' ? allyPreview(calc, team!, animal, side) : targetPreview(calc, team!, animal === 'mermaid' ? 'mermaid' : 'tiger', side));
  const cardOf = (side: SideId) => {
    const i = targets.indexOf(side);
    const off = i < 0;
    const on = aimed === side;
    if (!dims) return null;
    const pick = (e: React.SyntheticEvent<HTMLElement>) => {
      if (mode === 'focus' && focusProp !== side) {
        onFocus?.(side);
        setTipAnchor(e.currentTarget);
        return;
      }
      onPick(side);
    };
    return (
      <CardSpreadItem key={side} className="tpick-slot" data-aimed={on || undefined}>
        {on && team && <TargetPreviewTag gameState={gameState} side={side} preview={previewOf(side)} />}
        <div
          className="pcard-frame tpick-cell"
          role="button"
          tabIndex={0}
          inert={off}
          aria-label={off ? '쉬는 중' : `${i + 1}번 ${kind === 'ally' ? '우리 팀' : '상대'}`}
          aria-keyshortcuts={mode === 'hover' ? String(i + 1) : undefined}
          data-crying={(on && kind === 'enemy') || undefined}
          data-helped={(on && kind === 'ally') || undefined}
          data-lethal={lethalTargets.includes(side) || undefined}
          style={{ ['--pc' as string]: sideColor(gameState, side) }}
          onPointerEnter={mode === 'hover' ? e => { if (e.pointerType !== 'touch') { setHover(side); setTipAnchor(e.currentTarget); } } : undefined}
          onPointerLeave={mode === 'hover' ? () => setHover(h => (h === side ? null : h)) : undefined}
          onFocus={mode === 'hover' ? e => { setHover(side); setTipAnchor(e.currentTarget); } : undefined}
          onClick={pick}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(side); } }}
        >
          {mode === 'hover' && !off && <span className="tpick-index tabular-nums">{i + 1}</span>}
          {lethalTargets.includes(side) && <span className="tpick-lethal">{kind === 'ally' ? '목표 달성' : '마무리'}</span>}
          <SelfPanel side={side} mySide={mySide} gameState={gameState} animState={animState} opponent card hpBar anchors={false} cry={on && kind === 'enemy'} />
        </div>
      </CardSpreadItem>
    );
  };
  return (
    <div
      ref={layer}
      className="tpick"
      data-mode={mode}
      data-centered={centered || undefined}
      role="dialog"
      aria-label={text.aria}
      style={{ ['--peek-h' as string]: `${peekH}px`, ['--n' as string]: shown.length }}
      onClick={e => {
        if (e.target === e.currentTarget) onBackdrop();
      }}
    >
      <div className="tpick-head" onClick={e => { if (e.target === e.currentTarget) onBackdrop(); }}>
        <p className="tpick-title">{text.title}</p>
        <p className="tpick-sub">
          {text.sub}
          {mode === 'focus' ? <> · {aimed ? '한 번 더 누르면 확정' : `${kind === 'ally' ? '우리 팀' : '상대'} 카드를 누르세요`}</> : <> · 가리킨 {kind === 'ally' ? '사람을' : '상대를'} 누르면 확정</>}
        </p>
        {/* 판의 타이머가 이 막에 가린다 — 같은 게이지를 여기에도(2026-12-04 요청) */}
        <div className="play-timer-window tpick-timer" data-part="timer">
          <TurnTimer deadline={turnDeadline} paused={paused} totalMs={gameState.turnTotalMs} />
        </div>
      </div>
      {/* 한 줄(팀전은 팀 상자마다 한 줄) — 겹침은 공통 부품(CardSpread), 간격은 위에서 잰 dims.ml */}
      {gameState.squads ? (
        <div
          ref={rowRef}
          className="tpick-row"
          data-variant="panel"
          style={dims ? { ['--w' as string]: `${dims.w}px`, ['--ch' as string]: `${dims.h}px` } : undefined}
          onClick={e => { if (e.target === e.currentTarget) onBackdrop(); }}
        >
          {groupBySquad(gameState, shown).map(g => (
            <div key={g.squad} className="sq-box" style={{ ['--n' as string]: g.sides.length, ['--sq' as string]: squadColor(g.squad!) }}>
              <CardSpread className="sq-box-row" n={g.sides.length} gap={dims?.ml}>{g.sides.map(cardOf)}</CardSpread>
              <SquadGauge gameState={gameState} side={g.sides[0]} mySide={mySide} />
            </div>
          ))}
        </div>
      ) : (
        <CardSpread
          ref={rowRef}
          className="tpick-row"
          n={shown.length}
          gap={dims?.ml}
          data-variant="panel"
          style={dims ? { ['--w' as string]: `${dims.w}px`, ['--ch' as string]: `${dims.h}px` } : undefined}
          onClick={e => { if (e.target === e.currentTarget) onBackdrop(); }}
        >
          {shown.map(cardOf)}
        </CardSpread>
      )}
      {/* 카드 위는 맞은 뒤 체력 줄 자리라 도토리 요약은 옆에. 모바일(focus)은 띄우지 않는다 — 정보 카드만(2026-11-29 요청).
          PC는 설정의 툴팁 '도토리'를 끄면 띄우지 않는다 */}
      {aimed && mode === 'hover' && (
        <AcornSummaryTip
          gameState={gameState}
          side={aimed}
          anchor={tipAnchor}
          placement="side"
          hpLine={team ? <TipHpLine gameState={gameState} side={aimed} preview={previewOf(aimed)} /> : undefined}
        />
      )}
      <button type="button" className="tpick-cancel" onClick={onCancel}>
        취소{mode === 'hover' ? ' (Esc)' : '(다른 기술 고르기)'}
      </button>
    </div>
  );
}
