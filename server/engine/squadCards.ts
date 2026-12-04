import {
  ACORN_DIAMOND_SLOT_CHANCE, ACORN_OFFER_SQUAD, ACORN_SQUAD_CARDS, ACORN_SQUAD_SLOT_CHANCE, ENHANCE_BLEED_MAX_TURNS,
  acornCard, acornHpPct, acornSideOf, capHeal, drawAcornOptions, enhanceHealAfterCut, enhanceHealCutOf, squadOf, squadPassiveOf,
} from 'shared';
import type { AcornCardDef, AcornGains, AcornSquad, AcornStatKey, AcornTier, Animal, GameState, SideId, SquadEffect, SquadId } from 'shared';
import { addShield } from './acorn';
import type { RNG } from './places';
import { rollTurnOrder } from './squads';

// 팀전 전용 도토리 카드의 엔진 쪽(목록 · 문구는 shared/acornSquad.ts). 한 번 쓰는 효과는 팀의 상태(acorn.squads)에 세어 두고,
// 늘 드는 효과는 팀원들이 가진 카드에서 그때그때 읽는다.

/** 고르면서 함께 정한 대상 — 생략하거나 틀리면 서버가 고른다 */
export interface SquadChoice {
  squad?: SquadId;
  ally?: SideId;
}

export function squadCardsOf(state: GameState, side: SideId): AcornCardDef[] {
  return (acornSideOf(state, side)?.owned ?? []).map(o => acornCard(o.id)).filter((c): c is AcornCardDef => c?.scope === 'squad');
}
const teamCards = (state: GameState, id: SquadId) => state.squads![id]!.sides.flatMap(s => squadCardsOf(state, s));
const boxOf = (state: GameState, id: SquadId): AcornSquad => ((state.enhance!.acorn!.squads ??= {})[id] ??= { guard: 0, bonus: 0, aura: [] });
const enemySquads = (state: GameState, mine: SquadId) =>
  (Object.keys(state.squads!) as SquadId[]).filter(id => id !== mine && !state.squads![id]!.finish);

// ─── 후보 ───────────────────────────────────────────────────────────────────

/** 이 사람에게 나올 수 있는 팀전 전용 카드 하나 — 팀원이 이미 가졌거나 팀원의 후보에 보이는 카드는 빼고 */
function rollSquadCard(state: GameState, side: SideId, tier: AcornTier, shown: Record<SideId, string[]>, rng: RNG): string | undefined {
  const mates = state.squads![squadOf(state, side)!]!.sides;
  const taken = new Set(mates.flatMap(s => [...squadCardsOf(state, s).map(c => c.id), ...(shown[s] ?? [])]));
  const diamond = rng() < ACORN_DIAMOND_SLOT_CHANCE;
  const pool = ACORN_SQUAD_CARDS.filter(c => (diamond ? c.family === 'diamond' : c.tier === tier) && !taken.has(c.id));
  return pool[Math.floor(rng() * pool.length)]?.id;
}

/** 팀전 축제의 후보 넷 — 칸마다 30%로 팀전 전용 카드가 섞인다(나머지는 기존 카드) */
export function squadOffer(state: GameState, side: SideId, tier: AcornTier, shown: Record<SideId, string[]>, rng: RNG): string[] {
  const ids = drawAcornOptions(acornSideOf(state, side)!, tier, rng, ACORN_OFFER_SQUAD);
  ids.forEach((_, i) => {
    if (rng() < ACORN_SQUAD_SLOT_CHANCE) ids[i] = rollSquadCard(state, side, tier, { ...shown, [side]: ids }, rng) ?? ids[i];
  });
  return ids;
}

/** 리롤 한 칸 — 팀전 전용 여부도 다시 굴린다 */
export function squadReroll(state: GameState, side: SideId, tier: AcornTier, now: string[], shown: Record<SideId, string[]>, rng: RNG): string | undefined {
  const team = rng() < ACORN_SQUAD_SLOT_CHANCE ? rollSquadCard(state, side, tier, shown, rng) : undefined;
  return team ?? drawAcornOptions(acornSideOf(state, side)!, tier, rng, 1, now)[0];
}

// ─── 고른 순간 ──────────────────────────────────────────────────────────────

export function applySquadEffect(state: GameState, side: SideId, e: SquadEffect, choice: SquadChoice, gains: AcornGains): void {
  const mine = squadOf(state, side);
  if (mine === undefined) return;
  const acorn = state.enhance!.acorn!;
  const foes = enemySquads(state, mine);
  /** 고른 적 팀 — 고르지 않았거나 고를 수 없는 팀이면 게이지가 가장 많은 팀 */
  const chosen = (ok: (id: SquadId) => boolean = () => true): SquadId | undefined => {
    const list = foes.filter(ok).sort((a, b) => state.squads![b]!.gauge - state.squads![a]!.gauge);
    return list.find(id => id === choice.squad) ?? list[0];
  };
  const targets = (scope: 'squad' | 'all') => (scope === 'all' ? foes : [chosen()].filter((id): id is SquadId => id !== undefined));
  const setRest = (s: SideId, rest: number) => {
    state.teams[s].rest = rest;
    (gains.rest ??= []).push({ side: s, rest });
    if (rest === 0) wakeUp(state, s);
  };

  switch (e.k) {
    case 'reorder':
      acorn.reorder = true;
      break;
    case 'reverse': {
      // 지금 차례인 사람의 자리를 축으로 뒤집는다 — 그래야 한 바퀴에 모두 한 번씩 두고 턴도 한 번만 오른다
      const order = state.turnOrder;
      const at = order.indexOf(state.activeTeam);
      state.turnOrder = order.map((_, i) => order[(2 * at - i + 2 * order.length) % order.length]);
      if (acorn.baseOrder) acorn.baseOrder = [...acorn.baseOrder].reverse();
      gains.order = [...state.turnOrder];
      break;
    }
    case 'teamFirst':
      (acorn.first ??= []).push(mine);
      break;
    case 'restAdd':
      for (const id of targets(e.scope)) {
        for (const s of state.squads![id]!.sides) if ((state.teams[s].rest ?? 0) > 0) setRest(s, state.teams[s].rest! + e.n);
      }
      break;
    case 'restAura':
      boxOf(state, mine).aura.push(...targets(e.scope));
      break;
    case 'restCut': {
      const resting = state.squads![mine]!.sides.filter(s => (state.teams[s].rest ?? 0) > 0).sort((a, b) => state.teams[b].rest! - state.teams[a].rest!);
      const who = resting.find(s => s === choice.ally) ?? resting[0];
      if (who !== undefined) setRest(who, Math.max(0, state.teams[who].rest! - e.n));
      break;
    }
    case 'gaugeGuard':
      boxOf(state, mine).guard += 1;
      break;
    case 'gaugeBonus':
      boxOf(state, mine).bonus += 1;
      break;
    case 'gaugeHit': {
      const id = chosen(q => state.squads![q]!.gauge > 1);
      if (id !== undefined) gains.gauge = { squad: id, gauge: (state.squads![id]!.gauge -= 1) };
      break;
    }
    case 'teamStat':
      for (const s of state.squads![mine]!.sides) {
        const team: Partial<Record<AcornStatKey, number>> = (acornSideOf(state, s)!.team ??= {});
        team[e.stat] = (team[e.stat] ?? 0) + e.v;
      }
      break;
    default:
      break; // 늘 드는 효과 — 아래 함수들이 가진 카드에서 읽는다
  }
}

// ─── 판이 흐르는 동안 ─────────────────────────────────────────────────────────

/** 짝으로 얻은 경험치를 팀원에게도(크로스 라이선스) — 나눠 준 것이 없으면 null */
export function shareExp(state: GameState, side: SideId, animal: Animal, exp: number): Record<SideId, number> | null {
  const gain = Math.floor((exp * squadPassiveOf(squadCardsOf(state, side), 'expShare')) / 100);
  if (gain <= 0) return null;
  const mates = state.squads![squadOf(state, side)!]!.sides.filter(s => s !== side);
  for (const s of mates) state.teams[s].exp[animal] += gain;
  return mates.length > 0 ? Object.fromEntries(mates.map(s => [s, gain])) : null;
}

/** 휴식 길이 — 적의 정지 카드만큼 길어지고, 쓰러진 사람은 우리 팀의 회복 카드만큼 짧아진다(최소 1) */
export function restLengthOf(state: GameState, id: SquadId, kind: 'down' | 'reach', base: number): number {
  if (!state.enhance?.acorn) return base;
  const longer = enemySquads(state, id).reduce((n, foe) => n + boxOf(state, foe).aura.filter(q => q === id).length, 0);
  const shorter = kind === 'down' ? squadPassiveOf(teamCards(state, id), 'restCutAura') : 0;
  return Math.max(1, base + longer - shorter);
}

/** 게이지 충전을 하나 쓴다 — 남은 것이 있었으면 true */
export function takeGaugeCharge(state: GameState, id: SquadId, kind: 'guard' | 'bonus'): boolean {
  if (!state.enhance?.acorn) return false;
  const box = boxOf(state, id);
  if (box[kind] <= 0) return false;
  box[kind] -= 1;
  return true;
}

/** 휴식에서 돌아왔다 — 신속 복귀의 보호막 */
export function wakeUp(state: GameState, side: SideId): void {
  if (!state.enhance?.acorn) return;
  const pct = squadPassiveOf(teamCards(state, squadOf(state, side)!), 'returnShield');
  if (pct > 0) addShield(state, side, acornHpPct(state, pct));
}

/** 팀원이 쓰러졌다 — 쓰러뜨린 적(by)에게 출혈 · 남은 팀원 회복 */
export function avenge(state: GameState, id: SquadId, fallen: SideId, by: SideId | undefined): void {
  const enh = state.enhance;
  if (!enh?.acorn) return;
  const cards = teamCards(state, id);
  for (const e of cards.flatMap(c => c.fx)) {
    if (e.k !== 'avengeBleed' || by === undefined) continue;
    const d = enh.bleed[by];
    enh.bleed[by] = { ...d, turns: Math.min(ENHANCE_BLEED_MAX_TURNS, d.turns + e.turns), amount: Math.max(d.amount, e.amount), by: fallen };
  }
  const heal = acornHpPct(state, squadPassiveOf(cards, 'avengeHeal'));
  if (heal <= 0) return;
  for (const s of state.squads![id]!.sides) {
    if (s === fallen || (state.teams[s].rest ?? 0) > 0) continue;
    state.teams[s].hp += capHeal(state, state.teams[s].hp, enhanceHealAfterCut(heal, enhanceHealCutOf(state, s)));
  }
}

/** 새 바퀴의 차례 순서 — 지난 바퀴만 앞당긴 것을 되돌리고, 다시 정하기 · 맨 먼저를 들인다. 바뀌었으면 true */
export function newOrderForRound(state: GameState, rng: RNG): boolean {
  const acorn = state.enhance?.acorn;
  if (!acorn || !(acorn.baseOrder || acorn.reorder || acorn.first)) return false;
  if (acorn.baseOrder) state.turnOrder = acorn.baseOrder;
  if (acorn.reorder) state.turnOrder = rollTurnOrder(state, rng);
  const first = acorn.first ?? [];
  delete acorn.baseOrder;
  delete acorn.reorder;
  delete acorn.first;
  if (first.length > 0) {
    acorn.baseOrder = state.turnOrder;
    const rank = (s: SideId) => {
      const i = first.indexOf(squadOf(state, s)!);
      return i < 0 ? first.length : i;
    };
    state.turnOrder = [...state.turnOrder].sort((a, b) => rank(a) - rank(b));
  }
  return true;
}
