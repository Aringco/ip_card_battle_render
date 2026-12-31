'use client';

import type { ClientGameState, SideId } from 'shared';
import { ampText, type TargetPreview } from '@/lib/skills';
import { finishLabel, finishTone, sideColor, sideName } from '@/lib/individual';
import { PinIcon } from './PinIcon';
import { TargetInfo } from './TargetInfo';

/** 출혈 · 지속 회복(남은 턴) — 걸려 있는 것만. 정보 카드 · 펼친 상대 칸(SelfPanel hpBar)이 함께 쓴다 */
export function HpDots({ gameState, side }: { gameState: ClientGameState; side: SideId }) {
  const enh = gameState.enhance;
  const bleed = enh?.bleed?.[side]?.turns ?? 0;
  const regen = enh?.regen?.[side]?.turns ?? 0;
  if (bleed <= 0 && regen <= 0) return null;
  return (
    <span className="pcard-dots">
      {bleed > 0 && (
        <span className="hp-status hp-status-bleed" title={`출혈 ${bleed}턴`}>
          <span className="hp-status-icon" aria-hidden />
          <b className="tabular-nums">{bleed}</b>
        </span>
      )}
      {regen > 0 && (
        <span className="hp-status hp-status-regen" title={`지속 회복 ${regen}턴`}>
          <span className="hp-status-icon" aria-hidden />
          <b className="tabular-nums">{regen}</b>
        </span>
      )}
    </span>
  );
}

/**
 * 대상 고르기의 미리보기 줄(R10) — 남은 체력 → 맞은 뒤 체력(증감) · 보호막이 받아 낼 양 · 출혈/지속 회복(디자인어면 배율). 카드 **밖**(형제)에 그린다 —
 * 노려지는 카드는 떨므로 안에 두면 글자까지 흔들린다. 자리는 부모 칸(position: relative)을 기준으로 카드 위.
 */
export function TargetPreviewTag({ gameState, side, preview }: { gameState: ClientGameState; side: SideId; preview: TargetPreview }) {
  return (
    <span className="pcard-preview" aria-live="polite">
      {preview.draws !== undefined ? (
        <span className="tabular-nums">추가 뽑기 <b>+{preview.draws}장</b></span>
      ) : preview.multBefore !== undefined ? (
        <span className="tabular-nums">
          {gameState.enhance ? '증폭' : '배율'} {ampText(!!gameState.enhance, preview.multBefore)} → <b>{ampText(!!gameState.enhance, preview.multAfter ?? 1)}</b>
        </span>
      ) : (
        <span className="tabular-nums">
          ♥ {preview.hp} → <b>{preview.hpAfter}</b>
          <em className="pcard-delta" data-up={(preview.hpAfter ?? 0) > preview.hp || undefined}> ({(preview.hpAfter ?? preview.hp) - preview.hp > 0 ? `+${preview.hpAfter! - preview.hp}` : preview.hpAfter === preview.hp ? '±0' : `−${preview.hp - (preview.hpAfter ?? preview.hp)}`})</em>
          {preview.shieldHit ? <span className="pcard-shield-hit"> · 보호막 −{preview.shieldHit}</span> : null}
          {preview.shieldAdd ? <span className="pcard-shield-hit"> · 보호막 +{preview.shieldAdd}</span> : null}
        </span>
      )}
      <HpDots gameState={gameState} side={side} />
    </span>
  );
}

/**
 * 플레이어 정보 카드(docs/OPPONENT_CARDS_ROADMAP.md) — 한 사람의 정보를 카드 한 장으로: 이름 상자(R9) · 고정 핀(R5) · 체력과 출혈/지속 회복 ·
 * 동물 넷(기술 카드의 레벨 · 경험치 게이지 · 배율 · 쿨타임과 걸린 상태 — TargetInfo).
 *
 * 상대 펼치기(OpponentFan)와 대상 고르기(TargetPicker — PC hover · 모바일 focus)가 함께 쓴다. 누름 · hover · focus는 부모가 정한다 —
 * 이 카드는 보이는 모양만 맡는다(data-focus = 맨 앞 · 떨림은 부모의 CSS 맥락에서).
 * gameState는 화면상 값(체력 · 지속 효과가 연출 순간까지 가려진 것 — withDisplayedHp)을 넘길 것.
 */
export function PlayerCard({
  gameState,
  side,
  active = false,
  pinned,
  crying = false,
  focus = false,
  preview = null,
  index,
  lethal = false,
  ...rest
}: {
  gameState: ClientGameState;
  side: SideId;
  /** 지금 차례인 사람 — 이름 앞에 ▶ */
  active?: boolean;
  /** 고정 여부 — 주면 오른쪽 위에 핀(빈 핀 · 채운 핀), 안 주면 핀을 그리지 않는다 */
  pinned?: boolean;
  /** 대상 고르기에서 노려지고 있다 — 동물 얼굴이 우는 얼굴(R8) */
  crying?: boolean;
  focus?: boolean;
  /** 대상 고르기의 미리보기 — 카드 위에 남은 체력 · 증감 · 출혈/지속 회복(R10) */
  preview?: TargetPreview | null;
  /** 숫자 키 번호(PC 대상 고르기) */
  index?: number;
  /** 이 기술로 끝낼 수 있는 상대 */
  lethal?: boolean;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'>) {
  const color = sideColor(gameState, side);
  const hp = Math.max(0, gameState.teams[side]?.hp ?? 0);
  const winHp = gameState.settings.targetScore * 2;
  const finished = finishLabel(gameState, side);
  const dots = <HpDots gameState={gameState} side={side} />;

  // 미리보기는 카드 **밖**(형제)에 그린다 — 노려지는 카드는 떨므로(R8) 안에 두면 글자까지 흔들려 읽히지 않는다.
  // 자리는 부모 칸(position: relative — .ofan-slot · .tpick-slot)을 기준으로 카드 위에 선다.
  return (
    <>
      {preview && <TargetPreviewTag gameState={gameState} side={side} preview={preview} />}
    <button
      type="button"
      {...rest}
      className={`pcard ${rest.className ?? ''}`}
      data-focus={focus || undefined}
      data-crying={crying || undefined}
      data-finished={finished ? '' : undefined}
      data-lethal={lethal || undefined}
      style={{ ['--pc' as string]: color, ...rest.style }}
    >
      <span className="pcard-head">
        {index !== undefined && <span className="pcard-index tabular-nums">{index}</span>}
        {/* R9 — 색 · 닉네임 줄의 상자(도토리 카드 영역과 같은 고동색 · radius 15px · padding 2px). 색만으로 구분하지 않는다 — 언제나 닉네임이 함께 */}
        <span className="pcard-namebox">
          <span className="pcard-chip" aria-hidden />
          <b className="pcard-name">
            {active && <span aria-hidden>▶ </span>}
            {sideName(gameState, side)}
          </b>
        </span>
        {finished ? (
          <span className="pcard-rank" data-tone={finishTone(gameState, side)}>{finished}</span>
        ) : (
          pinned !== undefined && <PinIcon filled={pinned} className="pcard-pin" />
        )}
      </span>
      <span className="pcard-hp">
        {/* 출혈 · 지속 회복은 왼쪽 고정 칸(막대 길이가 바뀌지 않게) */}
        <span className="pcard-dotslot">{!preview && dots}</span>
        <span className="tabular-nums">♥ {hp}</span>
        <span className="pcard-hpbar" aria-hidden>
          <span style={{ width: `${Math.max(0, Math.min(100, (hp / winHp) * 100))}%` }} />
        </span>
      </span>
      {lethal && (
        <span className="pcard-tags">
          <span className="pcard-lethal">마무리</span>
        </span>
      )}
      <TargetInfo gameState={gameState} side={side} cry={crying} />
    </button>
    </>
  );
}
