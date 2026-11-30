'use client';

import { useEffect, useState } from 'react';
import type { ClientGameState, SideId } from 'shared';
import { startHpOf } from 'shared';
import { LeafDecoration } from '@/components/ui/LeafDecoration';
import { spectatorTeamVars } from '@/lib/teamColors';
import { playerColorVars } from '@/lib/individual';
import { hpForecastOf, hpForecastText } from '@/lib/hpForecast';
import { AcornBadges, ShieldGauge } from './acorn/AcornBadges';
import { clearGameTimeout, gameTimeout } from '@/lib/gameClock';

/**
 * 눈금 간격 — 구슬이 가득 차는 값(winHp)이 작으면 1점마다, 커지면 선이 빽빽해져 읽히지 않으므로 넓힌다(모든 판 공통):
 * 20 이상 5점 · 50 이상 10점 · 100 이상 20점(2026-10-28) · 1000 이상 100점 · **5000 이상 500점**(2026-10-29) ·
 * 10000부터는 자릿수가 하나 늘 때마다 간격도 한 자리(1000점 …). 카드 강화 기본 400은 20점마다 19줄, 목표 상한 2500(승리선 5000)은 500점마다 9줄.
 */
// 카드 강화의 지속 효과 파티클 — 조각마다 자리·지연·길이를 정해 둔다(렌더마다 무작위면 매번 다른 모양으로 튄다).
// 출혈은 위에서 아래로 흘러내리는 핏방울, 지속 회복은 아래에서 위로 떠오르는 초록 십자가.
// 핏방울은 가운데를 축으로 좌우 대칭(6~94%) — 예전 다섯 개(12~84%, 왼쪽 끝 기준 배치)는 한쪽으로 쏠려 보였다(2026-10-31 요청 — 크기도 키웠다).
// 방울은 제 가운데가 이 % 자리에 오도록 CSS가 폭의 절반만큼 당긴다(.hp-orb-drop의 margin-left).
const BLEED_DROPS = [6, 20.5, 35, 50, 65, 79.5, 94].map((left, i) => ({ left, delay: ((i * 3) % 7) * 0.34, dur: 2.1 + (i % 3) * 0.45 }));
const HEAL_CROSSES = [16, 36, 55, 74, 88].map((left, i) => ({ left, delay: i * 0.5 + (i % 2) * 0.25, dur: 2.3 + (i % 3) * 0.4 }));
// 한 번 든 순간(dotPulse)의 크게 터지는 조각 — 가운데에서 퍼진다(출혈은 아래로, 회복은 위로 치우친다)
const DOT_BURST = Array.from({ length: 10 }, (_, i) => {
  const angle = (i / 10) * Math.PI * 2;
  return { dx: Math.cos(angle) * 42, dy: Math.sin(angle) * 34, delay: (i % 3) * 50 };
});

function segmentStepOf(winHp: number): number {
  if (winHp >= 10000) return 10 ** (String(Math.floor(winHp)).length - 2);
  if (winHp >= 5000) return 500;
  if (winHp >= 1000) return 100;
  return winHp >= 100 ? 20 : winHp >= 50 ? 10 : winHp >= 20 ? 5 : 1;
}

// 팀 체력(=점수) — 아래가 0, 위가 WIN_HP인 유리구슬. 중간(시작값)부터 차오르거나
// 줄어든다. 상표토끼로 오르면 연두색 기운이 샤라락 훑고, 특허랑이에게 뺏기면
// 붉은 기운이 빠직! 하고 금 가며 구슬이 흔들리고 파편이 튄다.
export function TeamTotalPanel({
  team,
  gameState,
  myTeam,
  pulse,
  dotPulse = null,
  acorns = true,
  color,
}: {
  team: SideId;
  gameState: ClientGameState;
  // 보는 사람의 팀 — null이면 관전 시점이라 "내 구슬/상대 구슬"이 아니라 두 구슬을
  // 각 팀 색(client/lib/teamColors.ts의 팔레트)으로 칠한다.
  myTeam: SideId | null;
  pulse?: { id: number; direction: 'gain' | 'loss' } | null;
  // 카드 강화 — 출혈·지속 회복이 방금 한 번 들었다(useAnimationQueue의 dotPulse)
  dotPulse?: { id: number; kind: 'bleed' | 'regen' } | null;
  // 도토리 배지를 구슬에 붙인다. PC 카드 강화 판(팀전 화면)은 가운데 줄에 따로 둔다 — 둘 다 그리면 얻기 연출의 착지 자리가 겹친다
  acorns?: boolean;
  /** 개인전 상대의 색(16진) — 주면 "상대 붉은색" 대신 그 사람이 고른 색으로 칠한다(PC 개인전 강화 3명+의 오른쪽 구슬, 2026-11-25).
   *  내 구슬(myTeam === team)에는 쓰지 않는다 — 내 체력은 언제나 초록이다(모바일 막대와 같다). */
  color?: string;
}) {
  const hp = gameState.teams[team].hp;
  // 구슬이 가득 차는 점수 — 승리선(targetScore × 2).
  const winHp = gameState.settings.targetScore * 2;
  const spectating = myTeam === null;
  // 사람 색 — 관전 시점과 같은 칠하기(.hp-orb-spectator — --spec-* 변수)에 그 사람 색을 넣는다
  const personal = color !== undefined && myTeam !== team;
  const toneClass = spectating || personal ? 'hp-orb-spectator' : myTeam === team ? 'hp-orb-mine' : 'hp-orb-enemy';
  const fillPct = Math.max(0, Math.min(100, (hp / winHp) * 100));
  // 카드 강화의 지속 효과 — gameState는 화면상 값(withDisplayedTeams)이라 연출 순간에 나타나고 줄어든다
  const enh = gameState.enhance;
  const bleed = enh?.bleed?.[team];
  const regen = enh?.regen?.[team];
  const bleeding = (bleed?.turns ?? 0) > 0;
  const healing = (regen?.turns ?? 0) > 0;
  const divisor = enh?.divisors?.[team] ?? 1;
  const divisorTurns = enh?.divisorTurns?.[team] ?? 0;
  // 회복 효율 감소(상대 특허랑이 Lv.6+ — 이 편의 다음 1턴)
  const healCut = (enh?.healCut?.[team]?.turns ?? 0) > 0 ? enh!.healCut[team].pct : 0;
  // 보호막 획득 감소(상대 특허랑이의 도토리 카드 — 이 편의 다음 1턴)
  const shieldCut = (enh?.shieldCut?.[team]?.turns ?? 0) > 0 ? enh!.shieldCut![team].pct : 0;
  // 기술 회피(내 디자인어 Lv.Max — 내 다음 차례까지)
  const evade = enh?.evade?.[team] ?? 0;

  // 카드 강화 — 마우스를 올리면 이번 차례 끝의 지속 효과(출혈 → 회복)로 움직일 몫을 깜빡여 보인다(오름 연두 · 깎임 붉은색 — lib/hpForecast.ts)
  const [hovered, setHovered] = useState(false);
  const forecast = hovered ? hpForecastOf(gameState, team) : null;
  const pctOf = (v: number) => Math.max(0, Math.min(100, (v / winHp) * 100));

  const [activePulse, setActivePulse] = useState<{ id: number; direction: 'gain' | 'loss' } | null>(null);
  const [shards, setShards] = useState<{ dx: number; dy: number }[]>([]);

  useEffect(() => {
    if (!pulse) {
      // 부모(useAnimationQueue)가 이 팀의 pulse를 먼저 정리해버리면(다음 액션이 예상보다
      // 빨리 도착하는 등) 여기서도 즉시 걷어내야 한다 — 그렇지 않으면 아래 700ms 타이머가
      // 이미 취소된 채로 activePulse가 영원히 남아 붉은 금(hp-orb-crack)이 계속 보인다.
      setActivePulse(null);
      setShards([]);
      return;
    }
    setActivePulse(pulse);
    if (pulse.direction === 'loss') {
      setShards(
        Array.from({ length: 6 }, () => {
          const angle = Math.random() * Math.PI * 2;
          const dist = 40 + Math.random() * 30;
          return { dx: Math.cos(angle) * dist, dy: Math.sin(angle) * dist };
        }),
      );
    }
    const t = gameTimeout(() => {
      setActivePulse(prev => (prev?.id === pulse.id ? null : prev));
      setShards([]);
    }, 700);
    return () => clearGameTimeout(t);
  }, [pulse]);

  // 눈금선 — 지금 몇 칸째인지 한눈에 보이도록 반투명한 선을 긋는다(간격은 segmentStepOf).
  const segmentStep = segmentStepOf(winHp);
  const startPct = (startHpOf(gameState.settings) / winHp) * 100;
  const segmentLines = Array.from({ length: Math.ceil(winHp / segmentStep) - 1 }, (_, i) => (((i + 1) * segmentStep) / winHp) * 100);

  const orb = (
    <div
      className={`hp-orb w-full shrink-0 h-full ${toneClass} ${bleeding ? 'hp-orb-bleeding' : ''} ${healing ? 'hp-orb-healing' : ''}`}
      data-hp-bar={team}
      style={personal ? playerColorVars(color!) : spectating ? spectatorTeamVars(team) : undefined}
      onPointerEnter={enh ? e => { if (e.pointerType !== 'touch') setHovered(true); } : undefined}
      onPointerLeave={enh ? () => setHovered(false) : undefined}
    >
      <LeafDecoration position="tl" size={30} swaying={activePulse !== null} />
      <LeafDecoration position="br" size={30} swaying={activePulse !== null} />
      <div className="hp-orb-liquid" style={{ height: `${fillPct}%` }}>
        <div className="hp-orb-wave" />
        {/* 액체 색의 밝은 기운이 천천히 피어오른다(globals.css .hp-orb-rise — 채워진 만큼만 보인다) */}
        <div className="hp-orb-rise" aria-hidden />
      </div>
      {forecast && forecast.delta !== 0 && (
        <div
          className={`hp-orb-forecast ${forecast.delta > 0 ? 'is-gain' : 'is-loss'}`}
          style={{
            bottom: `${pctOf(Math.min(forecast.hp, forecast.after))}%`,
            height: `${Math.abs(pctOf(forecast.after) - pctOf(forecast.hp))}%`,
          }}
          aria-hidden
        />
      )}
      <div className="hp-orb-segments" aria-hidden>
        {segmentLines.map(pct => (
          <span key={pct} className="hp-orb-segment-line" style={{ bottom: `${pct}%` }} />
        ))}
      </div>
      {/* 시작 체력 눈금 — PC 카드 강화 판만 켠다(.enh-frame). 그 판은 위의 촘촘한 눈금을 끈다 */}
      {startPct > 0 && startPct < 100 && <span className="hp-orb-start" style={{ bottom: `${startPct}%` }} aria-hidden />}
      <div className="hp-orb-sheen" />
      {activePulse?.direction === 'gain' && <div className="hp-orb-surge" />}
      {activePulse?.direction === 'loss' && (
        <>
          <div className="hp-orb-crack" />
          {shards.map((s, i) => (
            <span key={i} className="hp-orb-shard" style={{ '--shard-dx': `${s.dx}px`, '--shard-dy': `${s.dy}px` } as React.CSSProperties} />
          ))}
        </>
      )}
      {/* 지속 효과의 빨간·초록 그림자(globals.css .hp-orb-dot-glow) */}
      {(bleeding || healing) && <div className="hp-orb-dot-glow" aria-hidden />}
      {/* 출혈 — 핏방울이 위에서 흘러내린다 · 지속 회복 — 초록 십자가가 떠오른다(globals.css .hp-orb-bleed / .hp-orb-heal) */}
      {bleeding && (
        <div className="hp-orb-bleed" aria-hidden>
          {BLEED_DROPS.map((d, i) => (
            <span key={i} className="hp-orb-drop" style={{ left: `${d.left}%`, animationDelay: `${d.delay}s`, animationDuration: `${d.dur}s` }} />
          ))}
        </div>
      )}
      {healing && (
        <div className="hp-orb-heal" aria-hidden>
          {HEAL_CROSSES.map((c, i) => (
            <span key={i} className="hp-orb-cross" style={{ left: `${c.left}%`, animationDelay: `${c.delay}s`, animationDuration: `${c.dur}s` }} />
          ))}
        </div>
      )}
      {dotPulse && (
        <div key={dotPulse.id} className={`hp-orb-dot-burst is-${dotPulse.kind}`} aria-hidden>
          {DOT_BURST.map((p, i) => (
            <span
              key={i}
              className={dotPulse.kind === 'bleed' ? 'hp-orb-drop' : 'hp-orb-cross'}
              style={{ '--bx': `${p.dx}px`, '--by': `${p.dy}px`, animationDelay: `${p.delay}ms` } as React.CSSProperties}
            />
          ))}
        </div>
      )}
      <p className="hp-orb-value tabular-nums" style={{ '--fit-em': fitEm(String(hp)) } as React.CSSProperties}>{hp}</p>
      {forecast && (
        <p
          className={`hp-forecast-label ${forecast.delta > 0 ? 'is-gain' : forecast.delta < 0 ? 'is-loss' : 'is-none'} tabular-nums`}
          style={{ '--fit-em': fitEm(hpForecastText(forecast)) } as React.CSSProperties}
        >
          {hpForecastText(forecast)}
        </p>
      )}
      {/* 남은 턴 — 핏방울(출혈) · 초록 십자가(지속 회복) 아이콘 안에 숫자. 상대 디자인어의 효과 감소(÷N)도 함께 둔다 */}
      {(bleeding || healing || divisor > 1 || healCut > 0 || shieldCut > 0 || evade > 0) && (
        <div className="hp-orb-status">
          {bleeding && (
            <span className="hp-status hp-status-bleed" title={`출혈 — 차례를 마칠 때마다 체력 −${bleed!.amount} (${bleed!.turns}턴 남음)`}>
              <span className="hp-status-icon" aria-hidden />
              <b className="tabular-nums">{bleed!.turns}</b>
            </span>
          )}
          {healing && (
            <span className="hp-status hp-status-regen" title={`지속 회복 — 차례를 마칠 때마다 체력 +${regen!.amount} (${regen!.turns}턴 남음)`}>
              <span className="hp-status-icon" aria-hidden />
              <b className="tabular-nums">{regen!.turns}</b>
            </span>
          )}
          {divisor > 1 && (
            <span className="hp-status hp-status-divide" title={`효과 감소 — 고르는 기술 ÷${divisor}${divisorTurns > 0 ? ` (${divisorTurns}턴 남음)` : ''}`}>
              <span className="hp-status-icon" aria-hidden>÷{divisor}</span>
              {divisorTurns > 0 && <b className="tabular-nums">{divisorTurns}</b>}
            </span>
          )}
          {healCut > 0 && (
            <span className="hp-status hp-status-healcut" title={healCut >= 100 ? '회복 금지 — 이번 차례에는 체력이 오르지 않는다' : `회복 효율 감소 — 이번 차례의 회복 −${healCut}%`}>
              <span className="hp-status-icon" aria-hidden />
              <b className="tabular-nums">{healCut >= 100 ? '✕' : `-${healCut}%`}</b>
            </span>
          )}
          {shieldCut > 0 && (
            <span className="hp-status hp-status-shieldcut" title={`보호막 획득 감소 — 이번 차례에 얻는 보호막 −${shieldCut}%`}>
              <span className="hp-status-icon" aria-hidden />
              <b className="tabular-nums">-{shieldCut}%</b>
            </span>
          )}
          {evade > 0 && (
            <span className="hp-status hp-status-evade" title={`기술 회피 — 다음 내 차례까지 나를 노리는 기술을 ${evade}% 확률로 피한다`}>
              <span className="hp-status-icon" aria-hidden />
              <b className="tabular-nums">{evade}%</b>
            </span>
          )}
        </div>
      )}
    </div>
  );
  if (!enh?.acorn) return orb;
  return (
    <div className="hp-orb-wrap">
      {orb}
      {/* 보호막 — 체력 구슬에 겹쳐(체력 끝에서 보호막만큼 아래로) */}
      <ShieldGauge gameState={gameState} side={team} dir="v" />
      {/* 도토리 카드 — 팀 카드 정보와 체력 구슬 사이의 나무 알약(pill_wood) 안에 검은 도토리 배지(누르면 효과) */}
      {acorns && <AcornBadges gameState={gameState} side={team} className="hp-acorn-pill play-pill play-pill-wood" />}
    </div>
  );
}

/** 글자 폭 어림(em) — 구슬 폭에 맞춰 글자를 줄이는 CSS(.hp-orb-value · .hp-forecast-label의 --fit-em)가 쓴다. 한글 1 · 공백 0.3 · 그 밖 0.62 */
function fitEm(text: string): number {
  return [...text].reduce((w, c) => w + (/[\u3131-\ud79d]/.test(c) ? 1 : c === ' ' ? 0.3 : 0.62), 0);
}
