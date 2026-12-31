import { ANIMALS, TREE, levelOf, sheepPlan } from 'shared';
import type { Animal } from 'shared';
import { acornProcExtra } from '../acorn';
import { syncGrowth } from '../growth';
import type { Cast, CastResult } from './cast';

/** 🐑 추가 뽑기를 예약하고 카드에 경험치를 나눠 준 뒤, 그 경험치로 오른 레벨을 처리하고(기술 강화 · 넓은 안목) 다른 카드의 쿨타임을 줄인다 */
export function castSheep(c: Cast): CastResult {
  const { state, side, to, rng } = c;
  const enh = state.enhance!;
  const ben = state.teams[to];
  const plan = sheepPlan(state, side, c.opts);
  // 계획에 든 뒤에 지운다 — 기술 강화는 아래 syncGrowth가 실용신양 자신에게 새로 적을 수 있어 그 전이어야 한다
  if (!c.copy) {
    enh.tree[side].seed = 0;
    delete enh.tree[side].honed.sheep;
  }
  const out: CastResult = { myHpDelta: 0, oppHpDelta: 0, extraDrawsQueued: plan.draws, procs: [] };

  const extra = acornProcExtra(state, side, plan.draws, rng);
  if (extra > 0) {
    out.acornProc = extra;
    out.extraDrawsQueued += extra;
  }
  ben.pendingExtraDraws += out.extraDrawsQueued;
  state.teams[side].skillStats.sheep.totalExtraDraws += out.extraDrawsQueued;

  // 경험치 — 온전히 한 장 · 절반 together장 · 나머지 rest%. 가장 낮은 카드는 나눠 주기 전의 레벨로 본다
  const low = Math.min(...ANIMALS.map(a => levelOf(state, to, a)));
  const lowest = ANIMALS.filter(a => levelOf(state, to, a) === low);
  const pool: Animal[] = [...ANIMALS];
  const gains: Array<{ animal: Animal; amount: number }> = [];
  const give = (animal: Animal, pct: number) => gains.push({
    animal,
    amount: Math.max(1, Math.round((plan.exp * pct * (1 + (lowest.includes(animal) ? plan.lowest : 0) / 100)) / 100)),
  });
  for (let i = 0; i <= plan.together; i++) give(pool.splice(Math.floor(rng() * pool.length), 1)[0], i === 0 ? 100 : TREE.together);
  if (plan.rest > 0) for (const a of pool) give(a, plan.rest);
  for (const g of gains) ben.exp[g.animal] += g.amount;
  out.expGains = gains;

  const grown = syncGrowth(state, rng, { side: to, hone: plan.hone, wide: plan.wide });
  c.after.push(...grown);
  if (plan.hone > 0) {
    const honed = new Set(grown.flatMap(e => (e.type === 'growth' && e.team === to && e.kind !== 'token' ? [e.animal] : [])));
    for (const animal of honed) out.procs.push({ kind: 'hone', side: to, amount: plan.hone, animal });
  }

  // 쿨타임 — 남은 것이 가장 긴 카드부터 없애고, 그러고도 남은 카드 하나를 확률로 하나 줄인다
  const cds = enh.cooldowns[to];
  // 이번 차례에 쓴 카드는 1까지만 — 0이 되면 같은 차례에 다시 쓸 수 있다(다음 내 차례에 열린다)
  const floor = (a: Animal) => (to === side && enh.usedThisTurn?.includes(a) ? 1 : 0);
  const cooling = () => ANIMALS.filter(a => a !== 'sheep' && cds[a] > floor(a));
  const cuts: Array<{ animal: Animal; before: number; after: number }> = [];
  const reduce = (animal: Animal, after: number) => {
    cuts.push({ animal, before: cds[animal], after });
    cds[animal] = after;
  };
  for (const a of cooling().sort((x, y) => cds[y] - cds[x]).slice(0, plan.clear)) reduce(a, floor(a));
  const left = cooling();
  if (plan.tune > 0 && left.length > 0 && rng() * 100 < plan.tune) {
    const a = left[Math.floor(rng() * left.length)];
    reduce(a, cds[a] - 1);
  }
  if (cuts.length > 0) out.cooldownCuts = cuts;
  return out;
}
