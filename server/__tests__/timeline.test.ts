import type { GameEvent } from 'shared';
import { settleGraceMs } from '../settleTiming';

// 서버의 연출 유예 — 화면의 연출이 끝나기 전에 컴퓨터의 다음 수가 오지 않게 하는 길이다. 연출 길이는 shared/timeline.ts 한 곳에 있고,
// 여기 숫자는 그 길이로 센 결과다. 연출 길이를 **일부러** 바꿨을 때만 함께 고친다.
const ev = (...list: unknown[]) => list as GameEvent[];
const draw = (id: number) => ({ type: 'draw', team: 'p1', card: { id, animal: 'sheep', num: 1 }, place: 'house', source: 'place' });
const collect = (animal: string) => ({ type: 'collect', team: 'p1', animal, cards: [], expGained: 2 });
const skill = (animal: string, hpAfter: Record<string, number>) => ({ type: 'skillApplied', team: 'p1', animal, level: 1, myHpDelta: 0, oppHpDelta: -10, hpAfter });
const tick = (hpAfter: Record<string, number>) => ({ type: 'enhanceTick', team: 'p2', kind: 'bleed', amount: 12, turnsLeft: 0, hpAfter });

test.each([
  ['카드 세 장 뽑기', 4290, 4290, ev(draw(1), draw(2), draw(3))],
  ['짝 셋(동물 둘) + 싹쓸이', 6240, 6240, ev(collect('sheep'), collect('sheep'), collect('tiger'), { type: 'sweep', team: 'p1', bonus: {}, cards: [] })],
  ['상표토끼 + 지속 효과 둘', 4500, 4500, ev(skill('rabbit', { p1: 50, p2: 40 }), tick({ p1: 50, p2: 40 }), tick({ p1: 50, p2: 28 }))],
  ['특허랑이 — 1:1', 1500, 1500, ev(skill('tiger', { p1: 50, p2: 40 }))],
  ['특허랑이 — 셋 이상에서 쓰러뜨림', 7860, 7860, ev(skill('tiger', { p1: 50, p2: 0, p3: 40 }), { type: 'ranked', team: 'p2', rank: 3, reason: 'out' })],
  ['첫 도토리 고르기', 2600, 2600, ev({ type: 'acornOffer', no: 1 })],
  ['도토리 축제(일반전)', 900, 900, ev({ type: 'festival' })],
  ['마지막 사람이 도토리 카드를 고름', 4400, 4400, ev({ type: 'acornPicked', closed: true })],
] as [string, number, number, GameEvent[]][])('%s — 강화전 %dms · 일반전 %dms', (_name, enhance, normal, events) => {
  expect([settleGraceMs(events, true), settleGraceMs(events, false)]).toEqual([enhance, normal]);
});
