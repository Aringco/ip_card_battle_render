import { ENHANCE_SETTINGS } from 'shared';
import type { ClientGameState, EnhanceDot, GameSettings } from 'shared';
import { hpForecastOf } from '../../client/lib/hpForecast';
import { advanceTurn, initEnhanceGame } from '../engine/turnManager';

// 화면이 미리 보여 주는 "이번 차례 끝의 체력"(client/lib/hpForecast)이 서버가 실제로 깎고 올린 결과와 같은지 — 양은 같은 shared 함수로 세지만
// 순서(출혈 먼저 · 0이 되면 회복 없음)는 두 곳에 있다.
const dot = (turns: number, amount: number, fresh = 0): EnhanceDot => ({ turns, amount, fresh });

test.each<[string, { hp?: number; bleed?: EnhanceDot; regen?: EnhanceDot; cut?: number; settings?: Partial<GameSettings> }, number]>([
  ['출혈만', { bleed: dot(2, 30) }, -30],
  ['회복만', { regen: dot(2, 20) }, 20],
  ['둘 다', { bleed: dot(2, 30), regen: dot(2, 20) }, -10],
  ['출혈로 0이 되면 회복하지 않는다', { hp: 25, bleed: dot(2, 30), regen: dot(2, 20) }, -25],
  ['번영전은 0이 되어도 회복한다', { hp: 25, bleed: dot(2, 30), regen: dot(2, 20), settings: { winMode: 'recovery' } }, -5],
  ['이번 차례에 건 회복은 들지 않는다', { bleed: dot(2, 30), regen: dot(1, 20, 1) }, -30],
  ['회복 효율 감소 50%', { regen: dot(2, 20), cut: 50 }, 10],
  ['섬멸전은 목표 체력까지만', { hp: 795, regen: dot(2, 20), settings: { winMode: 'annihilate' } }, 5],
])('%s', (_name, c, expected) => {
  const state = initEnhanceGame(['나'], ['상대'], () => 0, { ...ENHANCE_SETTINGS, targetScore: 400, festivalTurn: 999, firstTeam: 'A', secondComp: 'off', ...c.settings });
  const enh = state.enhance!;
  state.teams.A.hp = c.hp ?? 300;
  if (c.bleed) enh.bleed.A = { ...c.bleed };
  if (c.regen) enh.regen.A = { ...c.regen };
  if (c.cut) enh.healCut.A = { turns: 1, pct: c.cut };
  const before = state.teams.A.hp;
  const forecast = hpForecastOf(state as unknown as ClientGameState, 'A')!;
  advanceTurn(state, () => 0);
  expect([forecast.delta, state.teams.A.hp - before]).toEqual([expected, expected]);
});
