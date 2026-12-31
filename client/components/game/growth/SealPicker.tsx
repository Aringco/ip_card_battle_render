'use client';

import type { Animal, ClientGameState, SideId } from 'shared';
import { ANIMALS, TREE, cardOpen, levelOf, mermaidPlan } from 'shared';
import { cooldownShownOf } from '@/lib/skills';
import { SKILL_TITLE } from '@/lib/skillInfo';
import { sideName } from '@/lib/individual';

/** 이 디자인어가 봉인을 걸고, 고를 카드가 둘 이상인가 — 아니면 묻지 않고 바로 쓴다 */
export function needsSeal(state: ClientGameState, me: SideId | null, animal: Animal, target: SideId | undefined): boolean {
  if (animal !== 'mermaid' || !state.enhance || me === null || target === undefined) return false;
  return mermaidPlan(state, me).seal > 0 && ANIMALS.filter(a => cardOpen(state, target, a)).length > 1;
}

/**
 * 봉인 — 상대의 어느 카드를 묶을지 고른다(디자인어를 쓰기로 한 뒤, 보내기 직전). 고르는 동안에도 시간은 흐르고,
 * 시간이 다 되면 창이 닫히며 디자인어를 쓰지 않은 채 차례가 끝난다(개인전 규칙 — processTimeout). 판을 막지 않는다 — 취소하거나 다른 기술을 누르면 봉인 고르기는 사라진다.
 */
export function SealPicker({ state, target, onPick, onCancel }: { state: ClientGameState; target: SideId; onPick: (seal: Animal) => void; onCancel: () => void }) {
  return (
    <section className="growth-panel seal-panel" aria-label="봉인할 카드 고르기">
      <header className="growth-tabs">
        <p className="growth-title">
          <strong>봉인</strong> {sideName(state, target)}의 카드 하나
          <span>고른 카드의 쿨타임 +{TREE.seal}</span>
        </p>
        <button type="button" className="growth-close" onClick={onCancel}>취소</button>
      </header>
      <div className="seal-row">
        {ANIMALS.map(a => {
          const open = cardOpen(state, target, a);
          const cd = cooldownShownOf(state, target, a);
          return (
            <button key={a} type="button" className="seal-pick" disabled={!open} onClick={() => onPick(a)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/howto/face_${a}.webp`} alt="" />
              <b>{SKILL_TITLE[a]}</b>
              <span>{open ? `Lv.${levelOf(state, target, a)}${cd > 0 ? ` · 쿨타임 ${cd}` : ''}` : '잠김'}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
