'use client';

import { useId, type CSSProperties } from 'react';
import type { SideId } from 'shared';
import type { AnimationState } from '@/hooks/useAnimationQueue';

// 특허랑이의 할퀴기(2026-12-05 요청 — reference의 「할퀴기 공격 이펙트 구현 가이드」).
// 발톱 자국 한 줄 = 중심선(2차 베지어) 양쪽으로 벌린 **초승달 도형**(양끝이 저절로 뾰족하다). 같은 중심선을 굵은 선으로 그린
// <mask>가 한쪽 끝부터 열리며(stroke-dashoffset 1 → 0, pathLength 1) 자국이 그어지듯 나타난다. 같은 모양을 굵게 깐 뒤층이 가장자리 색이다.
// 움직임은 모두 CSS 애니메이션이라 일시정지(lib/gameClock — getAnimations)에 함께 멈춘다. 시간은 03-game-banners.css의 .claw-*.
//  · 정보 카드(ClawMarks) — 맞는 사람 누구에게나. 언제나 오른쪽 위 → 왼쪽 아래
//  · 화면 전체(TigerClawLayer) — **내가 맞을 때만**. 왼쪽 위 → 오른쪽 아래 + 화면 가장자리의 붉은 안쪽 그림자

type Pt = [number, number];
interface ClawLine {
  s: Pt;
  c: Pt;
  e: Pt;
  w: number;
}

/** 오른쪽 위 → 왼쪽 아래 세 줄(가운데가 가장 굵다) — 가로 폭 width 안에서 */
function clawLines(width: number, top: number, bottom: number, gap: number, w: number, center: number): ClawLine[] {
  const half = width * 0.3;
  return [0, 1, 2].map(i => {
    const x = center + (i - 1) * gap;
    const s: Pt = [x + half, top + i * 3];
    const e: Pt = [x - half, bottom - i * 2];
    // 휘는 기준점 — 중심선의 가운데에서 오른쪽 아래로 비켜 발톱처럼 굽는다
    const c: Pt = [x + width * 0.08, (top + bottom) / 2 + (bottom - top) * 0.07];
    return { s, c, e, w: w - Math.abs(i - 1) * w * 0.25 };
  });
}

const mirror = (lines: ClawLine[], width: number): ClawLine[] =>
  lines.map(l => ({ ...l, s: [width - l.s[0], l.s[1]], c: [width - l.c[0], l.c[1]], e: [width - l.e[0], l.e[1]] }));

const crescent = ({ s, c, e }: ClawLine, w: number) => `M${s} Q${c[0] + w},${c[1]} ${e} Q${c[0] - w},${c[1]} ${s}Z`;

// 정보 카드(세로 5:7) · 화면(16:9, 잘라 채움)
const CARD_W = 100;
const CARD_H = 140;
const CARD_LINES = clawLines(CARD_W, 10, 130, 18, 5, 50);
const SCREEN_W = 160;
const SCREEN_H = 90;
const SCREEN_LINES = mirror(clawLines(SCREEN_W, -2, 92, 22, 7, 80), SCREEN_W);

// shade — 발톱 아래 비켜 깐 짙은 그림자 한 겹(화면). CSS filter(drop-shadow)는 사라지는 동안 매 프레임 흐림을 다시 계산해 GPU 부하가 두 배였다(2026-12-05 실측)
function Slashes({ lines, width, height, edge, hot, shade }: { lines: ClawLine[]; width: number; height: number; edge: number; hot?: boolean; shade?: boolean }) {
  // 줄마다 마스크가 따로 있어야 한다 — id가 겹치면 모든 줄이 첫 마스크를 따른다
  const uid = useId().replace(/[^\w-]/g, '');
  return (
    <>
      {lines.map((l, i) => {
        const id = `claw${uid}-${i}`;
        const style = { ['--i' as string]: i } as CSSProperties;
        return (
          <g key={i} className="claw-line" style={style}>
            <mask id={id} maskUnits="userSpaceOnUse" x={-width} y={-height} width={width * 3} height={height * 3}>
              <path className="claw-reveal" d={`M${l.s} Q${l.c} ${l.e}`} pathLength={1} fill="none" stroke="#fff" strokeWidth={l.w * edge * 1.6} />
            </mask>
            <g className="claw-cut" mask={`url(#${id})`}>
              {shade && <path className="claw-shade" d={crescent(l, l.w * edge)} transform="translate(0.6 1.4)" />}
              <path className="claw-edge" d={crescent(l, l.w * edge)} />
              <path className="claw-core" d={crescent(l, l.w)} />
              {hot && <path className="claw-hot" d={crescent(l, l.w * 0.35)} />}
            </g>
          </g>
        );
      })}
    </>
  );
}

/** 다 그은 뒤 그림째 긋던 쪽으로 밀리는 양(상자의 %) — 세 줄의 평균 방향의 8%. 줄마다 움직이면 svg를 매 프레임 다시 그린다(.claw-fx) */
function fadeShift(lines: ClawLine[], width: number, height: number): CSSProperties {
  const avg = (k: 0 | 1) => lines.reduce((s, l) => s + (l.e[k] - l.s[k]), 0) / lines.length;
  return {
    ['--fx-dx' as string]: `${((avg(0) * 0.08 * 100) / width).toFixed(2)}%`,
    ['--fx-dy' as string]: `${((avg(1) * 0.08 * 100) / height).toFixed(2)}%`,
  } as CSSProperties;
}
const CARD_SHIFT = fadeShift(CARD_LINES, CARD_W, CARD_H);
const SCREEN_SHIFT = fadeShift(SCREEN_LINES, SCREEN_W, SCREEN_H);

/** 맞는 사람의 정보 카드 위 할퀴기 — 카드에는 GuardFxLayer의 CardFx가 단다(보호막 · 회복과 함께) — 카드(.play-panel-body · 폰의 동물 열) 안에 겹쳐 그린다. 카드와 함께 흔들린다 */
export function ClawMarks() {
  return (
    // 번쩍 · 남는 자국 · 발톱은 따로 된 상자다 — 상자째 투명도 · 위치만 움직여야 svg를 다시 그리지 않는다(부하, 2026-12-05)
    <div className="claw-card" aria-hidden>
      <div className="claw-flash" />
      {/* 남는 자국 — 0.5초쯤 남았다가 사라진다 */}
      <svg className="claw-marks" viewBox={`0 0 ${CARD_W} ${CARD_H}`} preserveAspectRatio="none">
        {CARD_LINES.map((l, i) => (
          <path key={i} className="claw-mark" d={`M${l.s} Q${l.c} ${l.e}`} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      <svg className="claw-fx" style={CARD_SHIFT} viewBox={`0 0 ${CARD_W} ${CARD_H}`} preserveAspectRatio="none">
        <Slashes lines={CARD_LINES} width={CARD_W} height={CARD_H} edge={1.9} />
      </svg>
    </div>
  );
}

/**
 * 화면 전체의 할퀴기 — 내가 맞을 때만(왼쪽 위 → 오른쪽 아래) + 화면 가장자리의 안쪽 그림자.
 * 가장자리는 붉은색, 내 보호막이 다 막아 체력이 그대로면 흰색이다(2026-12-05 요청 — 보호막 아이콘은 GuardFxLayer가 발톱 위에 겹친다)
 */
export function TigerClawLayer({ animState, me }: { animState: AnimationState; me: SideId | null }) {
  if (!tigerHitsMe(animState, me)) return null;
  const slash = animState.tigerSlash!;
  return (
    <div className="tiger-hurt" aria-hidden>
      <div className="tiger-hurt-edge" data-tone={slash.guard && !slash.hurt ? 'white' : undefined} />
      <svg className="claw-fx claw-screen" style={SCREEN_SHIFT} viewBox={`0 0 ${SCREEN_W} ${SCREEN_H}`} preserveAspectRatio="xMidYMid slice">
        <Slashes lines={SCREEN_LINES} width={SCREEN_W} height={SCREEN_H} edge={1.7} hot shade />
      </svg>
    </div>
  );
}

/** 지금 특허랑이에게 맞고 있는 것이 나인가 — 화면 전체 연출(발톱 · 붉은 가장자리 · 화면 흔들림)의 조건. 관전자(me = null)는 언제나 아니다 */
export function tigerHitsMe(animState: AnimationState, me: SideId | null): boolean {
  return me !== null && animState.tigerSlash?.onTeam === me;
}

/** 내가 맞는 동안의 화면 흔들림 세기(예전에는 모든 공격에 2였다) — 다른 흔들림과 겹치면 큰 쪽 */
export const shakeLevelWithTiger = (animState: AnimationState, me: SideId | null): number =>
  Math.max(animState.screenShakeLevel, tigerHitsMe(animState, me) ? 2 : 0);
