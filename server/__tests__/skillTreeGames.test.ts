import {
  ANIMALS, ENHANCE_SETTINGS, PLACES, PLAYER_COLORS, TREE_CARDS, acornStats, canUseSkill, enhanceLevel, estimateAttack, hpCapOf, rankOf, targetSpec, tigerPlan,
} from 'shared';
import type { ClientGameState, GameEvent, GameState, SideId, SquadId, WinMode } from 'shared';
import { allyPreview, previewSkill } from '../../client/lib/skills';
import { autoPickAcorns, acornOfferOpen } from '../engine/acorn';
import { processGrowthPick, processGrowthToken, processPass, processPlayerAction, processSkillChoice } from '../engine/gameEngine';
import { initIndividualGame } from '../engine/turnManager';

/**
 * 스킬 트리를 얹은 판을 처음부터 끝까지 — 능력을 무작위로 고르는 봇끼리 두며, 수마다 불변조건과 "화면의 미리보기 = 엔진의 결과"를 확인한다.
 * 카드 하나하나의 규칙은 skillTreeCombat · skillTreeSupport · skillTreeGrowth가 재고, 여기서는 섞였을 때를 본다.
 */

const lcg = (seed: number) => {
  let s = seed >>> 0;
  return () => (s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 0x100000000;
};
type Applied = Extract<GameEvent, { type: 'skillApplied' }>;
const LAYOUTS = { '1:1': 2, '3명': 3, '4명': 4, '2:2': 4 } as const;
const TURN_GUARD = 400;

function newGame(layout: keyof typeof LAYOUTS, winMode: WinMode, rng: () => number): GameState {
  const players = Array.from({ length: LAYOUTS[layout] }, (_, i) => ({
    side: `p${i + 1}`, nickname: `봇${i + 1}`, color: PLAYER_COLORS[i].id, ...(layout === '2:2' ? { squad: `s${(i >> 1) + 1}` as SquadId } : {}),
  }));
  return initIndividualGame(players, rng, { ...ENHANCE_SETTINGS, firstTeam: 'random', winMode, ...(layout === '2:2' ? { targetScore: 600 } : {}) }, true);
}

/** 수 하나가 끝날 때마다 언제나 참이어야 하는 것 */
function check(s: GameState): void {
  const enh = s.enhance!;
  const bad: string[] = [];
  const whole = (what: string, v: number, max = Infinity) => { if (!Number.isInteger(v) || v < 0 || v > max) bad.push(`${what} = ${v}`); };
  for (const side of Object.keys(s.teams)) {
    const t = s.teams[side];
    whole(`${side} 체력`, t.hp, hpCapOf(s));
    whole(`${side} 보호막`, enh.shield?.[side] ?? 0, hpCapOf(s));
    whole(`${side} 예약 뽑기`, t.pendingExtraDraws);
    if (!(t.pendingMultiplier >= 1 && t.pendingMultiplier <= 4)) bad.push(`${side} 증폭 ${t.pendingMultiplier}`);
    for (const dot of [enh.bleed[side], enh.regen[side]]) { whole(`${side} 지속 효과 턴`, dot.turns); whole(`${side} 지속 효과 양`, dot.amount); }
    for (const a of ANIMALS) {
      whole(`${side} ${a} 경험치`, t.exp[a]);
      whole(`${side} ${a} 쿨타임`, enh.cooldowns[side][a], 5);
      const card = enh.tree[side].cards[a];
      if ((card.queue.length > 0) !== (card.offer !== null)) bad.push(`${side} ${a} 줄 ${card.queue.length} · 후보 ${card.offer ? '있음' : '없음'}`);
      if (enhanceLevel(a, t.exp[a]) >= 2 && !card.opened && s.phase === 'playing' && !t.finish) bad.push(`${side} ${a} Lv.2인데 잠겨 있다`);
      for (const c of TREE_CARDS) if (c.animal === a && (card.picks[c.id] ?? 0) > c.max) bad.push(`${side} ${c.id} ${card.picks[c.id]}단계`);
    }
  }
  if (bad.length > 0) throw new Error(`${s.turn}턴: ${bad.join(' · ')}`);
}

/** 이 공격에 무작위가 끼는가 — 치명 · 회피 · 추가 발동 · 반사 · 가시 · 쓰러짐 방지 · 위기 회복 · 출혈 무효는 미리보기가 세지 않는다 */
function chancy(s: GameState, side: SideId, foe: SideId): boolean {
  const mine = acornStats(s, side);
  const his = acornStats(s, foe);
  return tigerPlan(s, side, foe).critPct > 0 || (s.enhance!.evade?.[foe] ?? 0) + his.evade > 0 || mine.procPct > 0 || his.reflectPct > 0
    || rankOf(s, foe, 'RR1') > 0 || s.enhance!.acorn!.sides[foe].survive > 0 || s.enhance!.acorn!.sides[foe].lowHeal > 0 || s.enhance!.acorn!.sides[foe].bleedBlock > 0;
}

const seen = new Set<string>(); // 판에서 실제로 골라 본 카드
const used = new Set<string>(); // 고른 채로 그 기술을 써 본 카드
let compared = 0;
let hitsCompared = 0;

function play(layout: keyof typeof LAYOUTS, winMode: WinMode, seed: number, lazy: boolean): GameState {
  const rng = lcg(seed);
  let s = newGame(layout, winMode, rng);
  const pickAll = () => {
    for (const side of Object.keys(s.teams)) {
      for (const a of ANIMALS) {
        const card = s.enhance!.tree[side].cards[a];
        while (card.offer && !s.teams[side].finish && s.phase === 'playing') {
          if (card.tokens > 0 && rng() < 0.3) processGrowthToken(s, side, a, rng() < 0.5 ? 'reroll' : 'boost', rng);
          const id = card.offer.options[Math.floor(rng() * card.offer.options.length)];
          expect(processGrowthPick(s, side, a, id, rng).events).not.toEqual([]);
        }
        for (const id of Object.keys(card.picks)) seen.add(id);
      }
    }
  };
  let steps = 0;
  while (s.phase === 'playing') {
    if (s.turn > TURN_GUARD) throw new Error(`${TURN_GUARD}턴을 넘겼다 (${layout} · ${winMode} · ${seed})`);
    if (acornOfferOpen(s)) autoPickAcorns(s, rng);
    if (!lazy) pickAll();
    // 저장했다 되살린 판(재접속 · 탐색 봇의 복제)에서도 그대로 이어진다
    if (steps++ % 7 === 0) s = JSON.parse(JSON.stringify(s)) as GameState;
    if (s.pendingChoice === null) {
      const places = PLACES.filter(p => p !== s.lastPlace);
      processPlayerAction(s, places[Math.floor(rng() * places.length)], rng);
      check(s);
      continue;
    }
    const side = s.pendingChoice;
    const options = ANIMALS.filter(a => canUseSkill(s, side, a));
    // 둘에 하나는 공격 · 회복부터 — 판이 끝나게
    const animal = options.length === 0 ? null : rng() < 0.5 ? options.at(-1)! : options[Math.floor(rng() * options.length)];
    if (!animal) { processPass(s, false, rng); check(s); continue; }
    const spec = targetSpec(s, animal, side);
    const any = (xs: SideId[]) => xs[Math.floor(rng() * xs.length)];
    const target = spec.enemy ? any(Object.keys(s.teams).filter(x => x !== side && !s.teams[x].finish && !s.teams[x].rest && !Object.values(s.squads ?? {}).some(q => q!.sides.includes(side) && q!.sides.includes(x)))) : undefined;
    const ally = spec.ally ? any(Object.values(s.squads!).find(q => q!.sides.includes(side))!.sides.filter(x => x === side || !s.teams[x].rest)) : undefined;
    if (animal === 'tiger' && target === undefined) { processPass(s, false, rng); check(s); continue; }

    const to = ally ?? side;
    const view = s as unknown as ClientGameState;
    const preview = previewSkill(view, side, animal, to);
    const allied = ally ? allyPreview(view, side, animal, ally) : null;
    const guess = animal === 'tiger' && !chancy(s, side, target!) ? estimateAttack(s, side, target!) : null;
    const steal = rankOf(s, side, 'MR3') > 0;
    for (const id of Object.keys(s.enhance!.tree[side].cards[animal].picks)) used.add(id);

    const { events } = processSkillChoice(s, animal, target, ally, rng);
    const e = events.find((x): x is Applied => x.type === 'skillApplied');
    if (!e) throw new Error(`받지 않은 기술: ${animal} ${side} → ${target ?? '-'} / ${ally ?? '-'} (${layout} · ${winMode} · ${s.turn}턴)`);
    if (guess) {
      const at = `${layout} · ${winMode} · ${seed} · ${s.turn}턴`;
      expect({ at, hp: e.hpAfter![target!], absorbed: e.shieldAbsorbed ?? 0 }).toEqual({ at, hp: guess.hpAfter, absorbed: guess.absorbed });
      hitsCompared++;
    }
    if (!e.acornProc) {
      if (animal === 'rabbit') expect([e.myHpDelta, e.shieldAdded ?? 0]).toEqual([preview.myHpDelta, preview.rabbit!.shieldAdd]);
      if (animal === 'sheep') expect(e.extraDrawsQueued).toBe(preview.extraDraws);
      if (animal === 'mermaid' && !steal) expect(e.multiplierAfter).toBe(preview.multiplierAfter);
      if (allied && animal === 'sheep') expect(allied.draws).toBe(e.extraDrawsQueued);
      if (animal !== 'tiger') compared++;
    }
    check(s);
  }
  return s;
}

const MODES: WinMode[] = ['normal', 'annihilate', 'recovery'];
describe.each(Object.keys(LAYOUTS) as (keyof typeof LAYOUTS)[])('%s', layout => {
  it.each(MODES)('%s — 능력을 곧바로 고르는 판도, 한 번도 고르지 않아 서버가 대신 고르는 판도 끝까지 간다', winMode => {
    for (let i = 0; i < 16; i++) {
      const s = play(layout, winMode, 1000 * MODES.indexOf(winMode) + 100 * Object.keys(LAYOUTS).indexOf(layout) + i, i % 4 === 3);
      expect(s.phase).toBe('ended');
      if (!s.squads) expect(Object.values(s.teams).every(t => t.finish)).toBe(true);
    }
  });
});
it('그 판들에서 56장을 모두 고르고, 고른 채로 그 기술을 써 봤다', () => {
  const missing = (set: Set<string>) => TREE_CARDS.filter(c => !set.has(c.id)).map(c => c.id);
  expect({ seen: missing(seen), used: missing(used) }).toEqual({ seen: [], used: [] });
  // 견준 수가 줄면 위의 비교가 조용히 비어 버린 것이다
  console.log(`견준 기술 ${compared} · 공격 ${hitsCompared}`);
  expect(hitsCompared).toBeGreaterThan(300);
  expect(compared).toBeGreaterThan(3000);
});
