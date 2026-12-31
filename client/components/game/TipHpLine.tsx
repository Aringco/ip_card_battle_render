'use client';

import type { ReactNode } from 'react';
import type { ClientGameState, SideId } from 'shared';
import { hpForecastOf } from '@/lib/hpForecast';
import { ampText, type TargetPreview } from '@/lib/skills';

/**
 * 정보 카드 툴팁(AcornSummaryTip)의 체력 증감 줄(2026-11-29 요청 — PC hover · 모바일 focus 모두). **언제나 두 줄**이다(같은 날 요청):
 * 윗줄은 증감량까지, 아랫줄은 늘 "출혈 −N · 회복 +N"(이번 차례 끝의 지속 효과 — lib/hpForecast, 서버 tickEnhanceStatus와 같은 식. 없으면 0).
 * - preview가 있으면(대상 고르기) 윗줄은 이 기술을 맞은 뒤: ♥ 1534 → 1490 (−44), 보호막에 막히는 몫은 아랫줄 맨 앞. 디자인어면 배율 ×a → ×b
 * - 없으면(펼치기 · 내 정보) 윗줄은 차례 끝: ♥ 1534 → 1520 (−14)
 */
export function TipHpLine({ gameState, side, preview }: { gameState: ClientGameState; side: SideId; preview?: TargetPreview | null }) {
  const sign = (d: number) => (d > 0 ? `+${d}` : d < 0 ? `−${-d}` : '±0');
  const f = hpForecastOf(gameState, side);
  const hp = Math.max(0, gameState.teams[side]?.hp ?? 0);
  const dots = (
    <span className="tip-hp-dots">
      {preview?.shieldHit ? <>보호막 −{preview.shieldHit} · </> : null}
      출혈 −{f?.bleed ?? 0} · 회복 +{f?.regen ?? 0}
    </span>
  );
  let top: ReactNode;
  if (preview?.draws !== undefined) {
    top = <>이 기술을 쓰면 추가 뽑기 <b>+{preview.draws}장</b></>;
  } else if (preview?.multBefore !== undefined) {
    top = <>이 기술을 쓰면 {gameState.enhance ? '증폭' : '배율'} {ampText(!!gameState.enhance, preview.multBefore)} → <b>{ampText(!!gameState.enhance, preview.multAfter ?? 1)}</b></>;
  } else if (preview) {
    const after = preview.hpAfter ?? preview.hp;
    top = <>이 기술을 쓰면 ♥ {preview.hp} → <b>{after}</b> <em data-down={after < preview.hp || undefined}>({sign(after - preview.hp)})</em></>;
  } else {
    const delta = f?.delta ?? 0;
    top = <>차례 끝 ♥ {f?.hp ?? hp} → <b>{f?.after ?? hp}</b> <em data-down={delta < 0 || undefined}>({sign(delta)})</em></>;
  }
  return (
    <span className="tip-hp tabular-nums">
      <span className="tip-hp-top">{top}</span>
      {dots}
    </span>
  );
}
