import { MAX_PLAYERS } from './constants';
import type { GameSettings, SquadId } from './types';

/** 강화전 팀전의 팀 — 이름 · 색은 고정이다(색은 PLAYER_COLORS의 같은 이름) */
export const SQUADS: ReadonlyArray<{ id: SquadId; name: string; color: 'red' | 'blue' | 'green' | 'yellow' }> = [
  { id: 's1', name: '빨강 팀', color: 'red' },
  { id: 's2', name: '파랑 팀', color: 'blue' },
  { id: 's3', name: '초록 팀', color: 'green' },
  { id: 's4', name: '노랑 팀', color: 'yellow' },
];
/** 방의 팀 수 — 언제나 앞의 두 팀(1:1 · 2:2, 2026-12-31). 엔진은 네 팀까지 돌지만 방에서는 열지 않는다 */
export const SQUAD_COUNT = 2;
/** 시작할 때 한 팀의 최대 인원 — 두 팀의 인원이 같아야 하므로 MAX_PLAYERS(4)의 절반이다 */
export const SQUAD_SIZE_MAX = MAX_PLAYERS / SQUAD_COUNT;

/**
 * 팀 게이지의 칸 수와 시작값 — 기본은 한 사람 1칸(최소 2칸)의 절반에서, 섬멸전은 한 사람 1칸의 가득에서(줄기만), 번영전은 0에서(차기만).
 * 기본이 한 사람 2칸 · 절반에서였을 때 4:4 판이 봇끼리 약 160차례로 길었다(2026-12-08 — 지금 약 94차례, 설계서 §12).
 */
export function squadGaugeOf(settings: Pick<GameSettings, 'winMode'>, size: number): { gauge: number; gaugeMax: number } {
  if (settings.winMode === 'annihilate') return { gauge: size, gaugeMax: size };
  if (settings.winMode === 'recovery') return { gauge: 0, gaugeMax: size };
  const max = Math.max(2, size);
  return { gauge: Math.ceil(max / 2), gaugeMax: max };
}

/** 강화전 팀전의 기본 목표 점수(= 시작 체력 600 · 화면의 "체력" 1200) — 방을 팀전으로 바꿀 때 강화 기본값(1600)이면 이 값으로 바꾼다(2026-12-08) */
export const SQUAD_TARGET_SCORE = 600;

/** 팀 순서(같은 팀이 연달아)의 후공 보상 배율 — 시뮬레이션으로 맞춘다(설계서 §6 · §12). 1.5이면 뒤 팀이 56%(체력 1200이면 60%)로 유리했다 — 0.5에서 4:4 · 2:2 · 2:2:2:2 모두 50% 안팎 */
export const SQUAD_SECOND_COMP_SCALE = 0.5;
