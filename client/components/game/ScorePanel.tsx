'use client';

import { useEffect, useRef, useState } from 'react';
import type { Animal, ClientGameState, SideId } from 'shared';
import { ANIMALS, ENHANCE_MAX_LEVEL, expProgressFor } from 'shared';
import { cooldownOf, cooldownShownOf } from '@/lib/skills';
import { SkillTooltip } from './SkillChoiceBar';
import { clearGameTimeout, gameTimeout } from '@/lib/gameClock';

// ── 동물별 표 — 왼쪽팀은 [얼굴|경험치 현황|레벨], 오른쪽팀은 [레벨|경험치 현황|얼굴]로
// 좌우 대칭 배치한다. 마우스를 올리면 해당 동물 행동의 한 줄 요약을 미리 보여준다.
function AnimalTable({
  animal,
  exp,
  isFlashing,
  isPopping,
  gameState,
  team,
  anchor = true,
  cry = false,
  onTap,
  tips = true,
}: {
  /** 마우스를 올리면 기술 설명 툴팁 — 내 정보 카드는 끈다 */
  tips?: boolean;
  /** 대상 고르기에서 노려지는 사람 — 얼굴이 우는 얼굴(*_cry.png) */
  cry?: boolean;
  /** 이 줄을 누르면(모바일 정보 카드 — 그 기술의 자세한 수치를 툴팁에) — 주면 카드 전체의 누름(고정 등)으로 번지지 않는다 */
  onTap?: (animal: Animal) => void;
  /** 연출 표식(data-team-score-row — 날아가는 카드의 목적지)을 단다. 같은 사람의 사본(상대 카드 펼치기)에는 달지 않는다 */
  anchor?: boolean;
  animal: Animal;
  exp: number;
  isFlashing: boolean;
  isPopping: boolean;
  gameState: ClientGameState;
  team: SideId;
}) {
  const isTeamB = team === 'B';
  // 분자는 "이번 레벨 안에서 쌓은 만큼"만 보여준다 — 누적 총량을 그대로 쓰면 레벨이
  // 오른 뒤에도 분모를 넘는 값(예: 18/10)이 찍혀 레벨이 오히려 먼저 오른 것처럼
  // 헷갈렸다. 레벨업 직후에는 항상 0으로 시작한다.
  // 카드 강화 판은 Lv.Max(11)에서 레벨이 멈추지만 막대는 계속 찬다 — 한 번 채울 때마다 별도 배수가 ×1씩 오른다(over).
  const enhance = !!gameState.enhance;
  const { level, inLevel: expInLevel, need, over } = expProgressFor(enhance, animal, exp);
  const isMax = enhance && level >= ENHANCE_MAX_LEVEL;
  const progressPct = need === null ? 100 : (expInLevel / need) * 100;
  const multiplier = gameState.teams[team].pendingMultiplier;
  const extraDraws = gameState.teams[team].pendingExtraDraws;
  // 카드 강화 — 쿨타임 중인 카드는 얼굴을 흑백으로(모바일 AnimalRail의 data-cooling과 같다). 남은 턴은 얼굴 위 작은 숫자
  const cooling = enhance ? cooldownOf(gameState, team, animal) : 0;
  const coolShown = cooling > 0 ? cooldownShownOf(gameState, team, animal) : 0;

  // 마우스를 올리면 그 기술의 자세한 설명 툴팁 — 기술 카드 툴팁(SkillTooltip — 지금 고르면 드는 실제 수치와 산출식)과 같다(2026-11-29 요청 —
  // 예전에는 기본값 한 줄 요약뿐이었다). 마우스 · 펜만 — 손가락으로 누르면 브라우저가 mouseenter를 흉내 내 툴팁이 카드 위에 붙어 남았다.
  const [tipAt, setTipAt] = useState<HTMLElement | null>(null);
  const handleMouseEnter = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || !tips) return;
    setTipAt(e.currentTarget);
  };

  // 레벨이 새로 오른 순간에만 "Lv UP!" 강조 + 흔들림을 짧게 재생한다.
  const prevLevelRef = useRef(level);
  const [isLevelUp, setIsLevelUp] = useState(false);
  useEffect(() => {
    if (level > prevLevelRef.current) {
      setIsLevelUp(true);
      const t = gameTimeout(() => setIsLevelUp(false), 750);
      prevLevelRef.current = level;
      return () => clearGameTimeout(t);
    }
    prevLevelRef.current = level;
  }, [level]);

  const face = (
    // 크기는 칸 폭에서 뽑는다(.exp-row-face) — 고정 px면 좁은 칸에서 숫자를 덮는다
    <div className="exp-row-face shrink-0 flex items-center justify-center relative" data-cooling={cooling > 0 || undefined}>
      {coolShown > 0 && <span className="exp-row-cool tabular-nums" title={`쿨타임 ${coolShown}턴`}>{coolShown}</span>}
      <img
        src={`/emoticon/default/${animal}_${cry ? 'cry' : level > 0 ? 'happy' : 'focus'}.png`}
        alt={animal}
        className="w-full h-full object-contain"
      />
    </div>
  );

  // 레벨 영역은 글자 주변만이 아니라 이 칸에 배정된 공간 전체(위아래 끝까지)를
  // 옅게 다른 색으로 채워, 얼굴/경험치와 시각적으로 확실히 구분되는 하나의 구역처럼 보이게 한다.
  const levelBadge = (
    <div className="exp-row-lv self-stretch shrink-0 flex flex-col items-center justify-center gap-0 bg-jungle-100 rounded-md">
      {/* 카드 강화의 마지막 단계는 숫자 대신 "Max" — 숫자와 거의 같은 크기로 쓴다(2026-10-30 요청 — 예전에는 칸 폭이 걱정돼
          0.55em으로 줄였더니 너무 작았다). 별도 배수(×N)는 그 **아래** 한 줄에 따로 쓴다 — 예전에는 "Max"를 작은 머리글로 밀어내고
          ×N이 숫자 자리를 차지했다. */}
      <span className="exp-row-lv-cap font-bold text-jungle-500 leading-none">Lv.</span>
      <span className={`exp-row-lv-num font-black leading-none tabular-nums text-jungle-700 ${isMax ? 'exp-row-lv-max' : ''}`}>
        {isMax ? 'Max' : level}
      </span>
      {isMax && over > 1 && (
        <span className="exp-row-lv-over font-black leading-none tabular-nums text-orange-500">×{over}</span>
      )}
    </div>
  );

  return (
    // 스티커(인어 배율·양 예약 뽑기)는 이 바깥 래퍼에 그린다 — 안쪽 박스는 모서리를
    // 둥글게 다듬으려고 overflow-hidden을 쓰는데, 스티커는 그 박스 밖으로 일부러
    // 삐져나오게 디자인돼 있어 안쪽에 두면 튀어나온 부분이 그대로 잘려 보인다.
    <div data-team-score-row={anchor ? `${team}:${animal}` : undefined} className="relative flex-1 min-h-0">
      {animal === 'mermaid' && multiplier > 1 && (
        <span className={`mermaid-multiplier-sticker ${isTeamB ? 'sticker-flip-right' : ''}`}>
          ×{multiplier}
        </span>
      )}
      {animal === 'sheep' && extraDraws > 0 && (
        <span
          className={`sheep-extra-draws-sticker ${isTeamB ? 'sticker-flip-right' : ''}`}
          title="다음 내 턴에 예약된 추가 뽑기"
        >
          +{extraDraws}
        </span>
      )}

      <div
        className={`exp-row h-full border border-gray-200 rounded-lg overflow-hidden bg-white flex items-center ${
          isLevelUp ? 'level-up-shake' : ''
        }`}
        onPointerEnter={handleMouseEnter}
        onPointerLeave={() => setTipAt(null)}
        onClick={onTap ? e => { e.stopPropagation(); onTap(animal); } : undefined}
      >
        {isTeamB ? levelBadge : face}

        <div className="exp-row-mid flex-1 min-w-0 flex flex-col items-center justify-center gap-1">
          {/* 분자(현재 경험치)와 분모(레벨업 기준)는 같은 크기·굵기로 두고 색으로만
              구분한다 — 크기까지 다르면 분모가 부가정보처럼 작아져 잘 안 읽힌다. */}
          <p
            className={`exp-row-value font-extrabold text-jungle-900 tabular-nums leading-tight ${isPopping ? 'score-pop' : ''}`}
            style={isFlashing ? { color: '#22c55e' } : undefined}
          >
            {need === null ? 'MAX' : <>{expInLevel}<span className="text-jungle-400 ml-0.5">/{need}</span></>}
          </p>
          <div className="exp-row-bar w-full bg-gray-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-jungle-500 transition-[width] duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {isTeamB ? face : levelBadge}

        {/* 레벨업 강조 — 불꽃 + 위 화살표가 짧고 강렬하게 튀어오른다 */}
        {isLevelUp && (
          <div className="level-up-burst absolute inset-0 flex items-center justify-center pointer-events-none z-20">
            <span className="level-up-text">🔥⬆️ Lv UP!</span>
          </div>
        )}
      </div>

      {/* 호버 툴팁 — 기술 카드 툴팁과 같은 자세한 설명(body portal · z 130 — 툴팁은 언제나 맨 위) */}
      {tipAt && <SkillTooltip anchor={tipAt} gameState={gameState} team={team} animal={animal} />}
    </div>
  );
}

export function ScorePanel({
  team,
  gameState,
  scoreFlash,
  displayedExp,
  anchors = true,
  cry = false,
  onAnimalTap,
  rowTips = true,
}: {
  /** 동물 줄의 설명 툴팁(마우스) — 내 정보 카드는 false(2026-11-29) */
  rowTips?: boolean;
  cry?: boolean;
  onAnimalTap?: (animal: Animal) => void;
  /** 연출 표식을 단다(false — 상대 카드 펼치기의 사본) */
  anchors?: boolean;
  team: SideId;
  gameState: ClientGameState;
  scoreFlash: ReadonlyMap<string, number>;
  // 서버 진실(gameState.teams[team].exp)은 페어가 맞는 즉시 반영되지만, 화면 숫자는
  // 그 페어 카드가 팀 칸에 실제로 도착한 뒤에야 올라가는 게 더 직관적이라 애니메이션
  // 큐가 별도로 지연시켜 넘겨주는 값을 대신 쓴다.
  displayedExp: Record<Animal, number>;
}) {
  const exp = displayedExp;

  // 경험치 팝 — flashKey 변경 시 re-trigger
  const [popKeys, setPopKeys] = useState<Set<Animal>>(new Set());
  const prevFlashRef = useRef<ReadonlyMap<string, number>>(new Map());

  useEffect(() => {
    const newPops = new Set<Animal>();
    scoreFlash.forEach((id, key) => {
      const [t, animal] = key.split(':') as [SideId, Animal];
      if (t === team && id !== (prevFlashRef.current.get(key) ?? -1)) {
        newPops.add(animal);
      }
    });
    prevFlashRef.current = scoreFlash;
    if (newPops.size === 0) return;
    setPopKeys(prev => new Set([...prev, ...newPops]));
    const timer = gameTimeout(() => {
      setPopKeys(prev => {
        const next = new Set(prev);
        newPops.forEach(a => next.delete(a));
        return next;
      });
    }, 450);
    return () => clearGameTimeout(timer);
  }, [scoreFlash, team]);

  return (
    <div className="score-rows flex flex-col gap-2 flex-1 min-h-0">
      {ANIMALS.map(a => (
        <AnimalTable
          key={a}
          animal={a}
          exp={exp[a]}
          isFlashing={scoreFlash.has(`${team}:${a}`)}
          isPopping={popKeys.has(a)}
          gameState={gameState}
          team={team}
          anchor={anchors}
          cry={cry}
          onTap={onAnimalTap}
          tips={rowTips}
        />
      ))}
    </div>
  );
}
