'use client';

import type { CSSProperties } from 'react';
import type { SideId } from 'shared';
import type { AnimationState, GuardFx, TigerSlash } from '@/hooks/useAnimationQueue';
import { GAME_ICON, preloadGameIcons } from '@/lib/gameIcons';
import { ClawMarks } from './TigerClawLayer';

// 상표토끼의 회복 · 보호막 연출(2026-12-05 요청). 시간 · 모양은 03-game-banners.css의 .guard-* · .gicon-* · .cardfx-*.
//  · 내가 받으면 화면(GuardFxLayer): 회복 — 가장자리 초록 빛 + 아래에서 올라가는 십자 / 보호막 — 화면을 채우는 방어 아이콘 + 빛 두 번
//  · 다른 사람이 받으면 그 사람의 정보 카드(CardFx): 초록 빛 + 카드 안 십자 / 카드 위 방어 아이콘 + 빛 두 번
//  · 특허랑이가 보호막을 때리면(tigerSlash.guard) — 막고 남음: 방어 아이콘 + 빛 두 번 · 깨짐: 번쩍 + 깨진 방패(카드는 파편까지).
//    가장자리는 체력이 그대로면 흰색, 깎였으면 붉은색. 화면 쪽은 TigerClawLayer, 카드 쪽은 여기(CardFx)
// 모두 한 번만 도는 CSS 애니메이션이라 일시정지(lib/gameClock)에 함께 멈추고, 걷는 시각은 useAnimationQueue(GUARD_FX_DUR · TIGER_HIT_DUR)다.

preloadGameIcons();

/** 아이콘 팩의 그림 하나 — 흰 그림을 mask로 쓰고 색을 입힌다. sweep이면 그 모양 안으로 빛이 두 번 지나간다 */
export function GuardIcon({ kind, className = '', mirror = false }: { kind: 'shield' | 'broken'; className?: string; mirror?: boolean }) {
  const src = kind === 'shield' ? GAME_ICON.shield : GAME_ICON.slashedShield;
  return (
    // 바깥 상자가 그림자(filter) · 등장 움직임, 안쪽이 mask — mask 안에 그림자를 두면 그림자가 잘린다.
    // mirror — 좌우 반전(내 보호막이 깨질 때 화면 전체의 깨진 방패 — 2026-12-05 요청. 카드는 뒤집지 않는다). 뒤집기는 안쪽에 건다(바깥은 등장 움직임의 transform을 쓴다)
    <span className={`gicon-wrap gicon-${kind} ${className}`} data-mirror={mirror || undefined} aria-hidden>
      <span className="gicon" style={{ ['--icon' as string]: `url("${src}")` } as CSSProperties} />
    </span>
  );
}

// 십자 입자 — 자리 · 크기 · 시각은 고정 씨앗 난수(그릴 때마다 바뀌지 않게). 마지막 입자도 회복 연출 길이(1150ms) 안에 끝난다
function seeded(n: number, seed: number) {
  let x = seed;
  const r = () => (x = (x * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: n }, () => ({ x: r(), s: r(), d: r(), t: r(), w: r() }));
}
const SCREEN_CROSSES = seeded(26, 11).map(p => ({
  left: 3 + p.x * 94,
  size: 1.6 + p.s * p.s * 5.4, // 작은 것이 많고 큰 것이 드물다(vmin)
  delay: Math.round(p.d * 280),
  dur: Math.round(620 + p.t * 240),
  rise: Math.round(45 + p.w * 55), // vh
  drift: ((p.w - 0.5) * 6).toFixed(1), // vmin
}));
const CARD_CROSSES = seeded(9, 5).map(p => ({
  left: 8 + p.x * 84,
  size: 9 + p.s * 13, // 카드 폭의 %
  delay: Math.round(p.d * 300),
  dur: Math.round(620 + p.t * 220),
  rise: Math.round(55 + p.w * 55), // 카드 높이의 %
  drift: ((p.w - 0.5) * 10).toFixed(1),
}));

function Crosses({ list, unit }: { list: typeof SCREEN_CROSSES; unit: 'screen' | 'card' }) {
  return (
    <div className={`heal-crosses heal-crosses-${unit}`}>
      {list.map((c, i) => (
        <span
          key={i}
          className="heal-cross"
          style={{
            left: `${c.left}%`,
            ['--size' as string]: c.size,
            ['--rise' as string]: c.rise,
            ['--drift' as string]: c.drift,
            animationDelay: `${c.delay}ms`,
            animationDuration: `${c.dur}ms`,
          } as CSSProperties}
        />
      ))}
    </div>
  );
}

const mineOf = (fx: GuardFx[], side: SideId | null) => (side === null ? [] : fx.filter(f => f.side === side));

/** 화면 — 내가 회복하거나 내 보호막이 생기거나 내 보호막이 특허랑이를 맞을 때만(관전자는 없다) */
export function GuardFxLayer({ animState, me }: { animState: AnimationState; me: SideId | null }) {
  const mine = mineOf(animState.guardFx, me);
  const slash = me !== null && animState.tigerSlash?.onTeam === me && animState.tigerSlash.guard ? animState.tigerSlash : null;
  if (mine.length === 0 && !slash) return null;
  return (
    <>
      {/* 발톱(TigerClawLayer z 66) 위 */}
      {slash && (
        <div className="guard-screen guard-hit" aria-hidden>
          <ScreenGuardHit slash={slash} />
        </div>
      )}
      {mine.map(f =>
        f.kind === 'heal' ? (
          <div key={f.id} className="guard-screen guard-heal" aria-hidden>
            <div className="guard-edge" data-tone="green" />
            <Crosses list={SCREEN_CROSSES} unit="screen" />
          </div>
        ) : (
          <div key={f.id} className="guard-screen guard-shield-add" aria-hidden>
            <GuardIcon kind="shield" className="gicon-screen gicon-add" />
          </div>
        ),
      )}
    </>
  );
}

/** 특허랑이가 내 보호막을 때린 순간 화면에 겹치는 것 — 막고 남음: 방어 아이콘 + 빛 두 번 · 깨짐: 번쩍 + 좌우로 뒤집은 깨진 방패 */
function ScreenGuardHit({ slash }: { slash: TigerSlash }) {
  if (slash.guard === 'block') return <GuardIcon kind="shield" className="gicon-screen gicon-block" />;
  if (slash.guard === 'break') {
    return (
      <>
        <div className="guard-flash" />
        <GuardIcon kind="broken" className="gicon-screen gicon-break" mirror />
      </>
    );
  }
  return null;
}

// 깨진 방패의 파편 — 카드 가운데에서 바깥으로(카드 폭의 %)
const CARD_SHARDS = Array.from({ length: 10 }, (_, i) => {
  const a = (i / 10) * Math.PI * 2 + (i % 2) * 0.3;
  const d = 38 + (i % 3) * 9;
  return { dx: (Math.cos(a) * d).toFixed(1), dy: (Math.sin(a) * d * 1.2).toFixed(1), r: (i % 2 ? 1 : -1) * (120 + i * 17), delay: (i % 4) * 18 };
});

/**
 * 정보 카드 위의 연출 — 판 위의 진짜 카드에만 단다(SelfPanel anchors · TeamPanel · 폰의 동물 열).
 * 할퀴기(ClawMarks)와 보호막 맞음은 누구의 카드든, 회복 · 보호막 생김은 **남의 카드만**(mine — 내 것은 화면 전체로 보인다)
 */
export function CardFx({ animState, side, mine }: { animState: AnimationState; side: SideId; mine: boolean }) {
  const slash = animState.tigerSlash?.onTeam === side ? animState.tigerSlash : null;
  const fx = mine ? [] : mineOf(animState.guardFx, side);
  if (!slash && fx.length === 0) return null;
  // 맞은 카드의 가장자리 — 체력이 깎였으면 붉은색, 보호막이 다 막았으면 흰색
  const tone = slash ? (slash.hurt ? 'red' : slash.guard ? 'white' : null) : null;
  return (
    <>
      {slash && <ClawMarks />}
      {slash && (tone || slash.guard) && (
        <div className="card-fx cardfx-hit" aria-hidden>
          {tone && <div className="cardfx-edge" data-tone={tone} />}
          {slash.guard === 'block' && <GuardIcon kind="shield" className="gicon-card gicon-block" />}
          {slash.guard === 'break' && (
            <>
              <div className="cardfx-flash" />
              {/* 카드의 깨진 방패는 누구든 같은 방향 — 좌우 반전은 내 화면 전체의 것만(2026-12-05 요청) */}
              <GuardIcon kind="broken" className="gicon-card gicon-break" />
              {CARD_SHARDS.map((sh, i) => (
                <span
                  key={i}
                  className="cardfx-shard"
                  style={{ ['--dx' as string]: sh.dx, ['--dy' as string]: sh.dy, ['--r' as string]: `${sh.r}deg`, animationDelay: `${120 + sh.delay}ms` } as CSSProperties}
                />
              ))}
            </>
          )}
        </div>
      )}
      {fx.map(f =>
        f.kind === 'heal' ? (
          <div key={f.id} className="card-fx cardfx-heal" aria-hidden>
            <div className="cardfx-edge" data-tone="green" />
            <Crosses list={CARD_CROSSES} unit="card" />
          </div>
        ) : (
          <div key={f.id} className="card-fx cardfx-shield" aria-hidden>
            <GuardIcon kind="shield" className="gicon-card gicon-add" />
          </div>
        ),
      )}
    </>
  );
}
