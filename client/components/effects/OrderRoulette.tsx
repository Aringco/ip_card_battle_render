'use client';

import { useEffect, useState } from 'react';
import type { ClientGameState, SideId } from 'shared';
import { squadOf } from 'shared';
import { clearGameTimeout, gameTimeout } from '@/lib/gameClock';
import { sideColor, sideName } from '@/lib/individual';
import { groupBySquad, squadColor, squadName } from '@/lib/squads';
import { playRouletteLand, playRouletteTick } from '@/lib/synthSfx';

/** 다 멈춘 뒤 순서를 보여 주는 시간(걷히는 0.3초 포함) */
const HOLD_MS = 1900;
const LEAVE_MS = 300;

/** 돌 시간 안에 들어가는 눈금 간격들 — 빠르게 시작해 점점 느려진다 */
function tickDelays(spinMs: number): number[] {
  const delays: number[] = [];
  for (let sum = 0; ;) {
    const d = 55 + 200 * (sum / spinMs) ** 2;
    if (sum + d > spinMs) return delays;
    delays.push(d);
    sum += d;
  }
}

/**
 * 강화전 팀전의 차례 순서 룰렛 — 자리마다 이름이 돌다가 첫 차례부터 하나씩 멈춘다. 순서는 이미 서버가 정했고(state.turnOrder) 여기서는 보여 주기만 한다.
 * 시작할 때는 서버가 그동안 판을 붙들고(ClientGameState.orderRouletteMs), 도토리 카드로 순서를 다시 정할 때는 연출 큐가 같은 길이를 기다린다.
 */
export function OrderRoulette({ state, me, ms, onDone }: { state: ClientGameState; me: SideId | null; ms: number; onDone?: () => void }) {
  const byTeam = state.settings.squadOrder === 'team';
  const order = state.turnOrder.filter(s => !state.teams[s].finish);
  const slots = byTeam
    ? groupBySquad(state, order).map(g => ({ name: squadName(g.squad!), color: squadColor(g.squad!), sides: g.sides }))
    : order.map(s => ({ name: sideName(state, s), color: squadColor(squadOf(state, s)!), sides: [s] }));
  const n = slots.length;
  const [tick, setTick] = useState(0);
  const [landed, setLanded] = useState(0); // 앞에서부터 몇 자리가 멈췄나
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const timers: ReturnType<typeof gameTimeout>[] = [];
    const at = (t: number, fn: () => void) => timers.push(gameTimeout(fn, t));
    const spin = ms - HOLD_MS;
    if (spin <= 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) at(0, () => setLanded(n));
    else {
      // 마지막 자리는 남은 하나라 함께 멈춘다. 첫 자리가 가장 오래 돈다
      const part = spin / n;
      let t = 0;
      for (let i = 0; i < n - 1; i++) {
        const len = i === 0 ? part * 2 : part;
        let k = t;
        for (const d of tickDelays(len)) at(k += d, () => { setTick(v => v + 1); playRouletteTick(k / spin); });
        at(t += len, () => {
          setLanded(i === n - 2 ? n : i + 1);
          if (i === n - 2) playRouletteLand();
        });
      }
    }
    at(Math.max(0, ms - LEAVE_MS), () => setLeaving(true));
    at(ms, () => onDone?.());
    return () => timers.forEach(clearGameTimeout);
    // 한 번만 돈다 — 순서는 이 룰렛 동안 바뀌지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const left = slots.slice(landed);
  return (
    <div className="order-roulette" data-leaving={leaving || undefined} role="dialog" aria-modal="true" aria-label="차례 순서 룰렛">
      <div className="order-panel">
        <p className="order-title">🎡 차례 순서 룰렛</p>
        <ol className="order-slots" style={{ ['--cols' as string]: byTeam || n <= 4 ? n : Math.ceil(n / 2) }}>
          {slots.map((slot, i) => {
            const stopped = i < landed;
            const shown = stopped ? slot : left[(tick + i) % left.length];
            return (
              <li key={i} className="order-slot" data-landed={stopped || undefined} style={{ ['--sq' as string]: shown.color }}>
                <span className="order-no">{i + 1}</span>
                <span key={stopped ? 'stop' : tick} className="order-name">{shown.name}{!byTeam && stopped && slot.sides[0] === me && ' ⭐'}</span>
                {byTeam && (
                  <span className="order-members" aria-hidden={!stopped}>
                    {slot.sides.map(s => (
                      <span key={s}><i style={{ background: sideColor(state, s) }} />{sideName(state, s)}{s === me && ' ⭐'}</span>
                    ))}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        <p className="order-sub">{landed === n ? `${slots[0].name}부터 ${state.turn === 1 ? '시작해요' : '이어 가요'}!` : '두구두구…'}</p>
      </div>
    </div>
  );
}
