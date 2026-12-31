// 기술 카드의 "지금 고르면 실제로 얼마인가" — PC의 기술 카드 툴팁(SkillChoiceBar의 SkillTooltip)과 모바일 카드 상세 창(StatusSheet)이 함께 쓴다
// (2026-11-02 요청: 특허랑이면 지금 들어가는 피해, 출혈이면 턴당 깎이는 양을 쓰고, 그 옆 괄호에 배율이 어떻게 들었는지 풀어 쓴다).
// 숫자는 모두 previewSkill(lib/skills.ts — 서버와 같은 함수)에서 온다. 여기서는 문장으로만 옮긴다.
import type { Animal, ClientGameState, SideId } from 'shared';
import type { CastFactors } from 'shared';
import { ENHANCE_BLEED_MAX_TURNS, ENHANCE_REGEN_MAX_TURNS, TREE, TREE_BASE, enhanceCooldownOf, opponentsOf, struckAmp } from 'shared';
import { ampText, cooldownOf, cooldownShownOf, previewSkill } from './skills';

export interface SkillDetailLine {
  /** 무엇 — "공격", "출혈" … */
  label: string;
  /** 지금 고르면 실제로 드는 값 — "상대 체력 −176" */
  value: string;
  /** 그 값이 어떻게 나왔는지 — "기본 44 × 배율 ×4" (괄호는 그리는 쪽이 씌운다) */
  note?: string;
}

/** 산출식 — 값마다 무엇인지 괄호로 붙인다("60(기본)×2(카드의 힘)×1.4(증폭)", 2026-11-02 요청). 1인 배수는 뺀다 */
function factorNote(base: number, f: CastFactors | undefined): string {
  const r = (v: number) => Math.round(v * 100) / 100;
  const names: Array<[Exclude<keyof CastFactors, 'total' | 'copy'>, string]> = [
    ['strength', '카드의 힘'], ['amp', '증폭'], ['acorn', '도토리'], ['weak', '약화'], ['halved', '반감'], ['honed', '기술 강화'], ['buff', '승리 방식'],
  ];
  return `${base}(기본)${f ? names.filter(([k]) => r(f[k]) !== 1).map(([k, name]) => `×${r(f[k])}(${name})`).join('') : ''}`;
}

/**
 * 이 편의 이 기술을 지금 고르면 드는 것들 — 한 줄에 하나씩. gameState는 화면상 값(withDisplayedExp · withDisplayedTeams)을 넣는다.
 * 레벨이 0(일반 판에서 아직 못 쓰는 카드)이면 빈 배열.
 */
export function skillDetailLines(gameState: ClientGameState, team: SideId, animal: Animal): SkillDetailLine[] {
  const p = previewSkill(gameState, team, animal);
  if (p.level <= 0) return [];
  const me = gameState.teams[team];
  const mult = me?.pendingMultiplier ?? 1;
  const lines: SkillDetailLine[] = [];

  if (!gameState.enhance) {
    // 일반 판 — 효과 = 레벨 × 배율(디자인어). 특허랑이는 상대가 가진 만큼만 빼앗는다.
    const note = `${p.level}(레벨)${mult > 1 ? `×${mult}(배율)` : ''}`;
    if (animal === 'sheep') lines.push({ label: '추가 뽑기', value: `다음 턴 카드 +${p.extraDraws}회`, note });
    else if (animal === 'rabbit') lines.push({ label: '회복', value: `내 체력 +${p.myHpDelta}`, note });
    else if (animal === 'tiger') {
      lines.push({ label: '강탈', value: `상대 체력 ${p.oppHpIsMax ? '최대 ' : ''}${p.oppHpDelta} · 내 체력 +${p.myHpDelta}`, note });
    } else {
      lines.push({ label: '배율', value: `다음 행동 ×${mult} → ×${p.multiplierAfter}`, note: `${mult}(지금 배율)+${p.level}(레벨)` });
    }
    return lines;
  }

  // 카드 강화 판 — 숫자는 모두 서버와 같은 계획(shared/skillPower.ts)이다
  const enh = gameState.enhance;
  const foes = opponentsOf(gameState, team);
  const soleFoe = foes.length === 1 ? foes[0] : undefined;
  const note = factorNote(TREE_BASE[animal], p.factors);

  if (p.sheep) {
    const s = p.sheep;
    lines.push({ label: '추가 카드', value: `다음 턴 카드 +${s.draws}장`, note });
    lines.push({
      label: '경험치',
      value: `무작위 카드 하나 +${Math.round(s.exp)}`,
      note: [s.together ? `다른 카드 ${s.together}장도 ${TREE.together}%` : '', s.rest ? `나머지도 ${s.rest}%` : '', s.lowest ? `레벨이 가장 낮은 카드면 +${s.lowest}%` : ''].filter(Boolean).join(' · ') || undefined,
    });
    if (s.clear) lines.push({ label: '쿨타임 초기화', value: `다른 카드 ${s.clear}장`, note: '남은 턴이 가장 긴 카드부터' });
    if (s.tune) lines.push({ label: '쿨타임 단축', value: `${s.tune}% 확률로 다른 카드 하나 −1턴` });
    if (s.hone) lines.push({ label: '기술 강화', value: `이것으로 레벨이 오른 카드의 다음 효과 +${s.hone}%` });
  } else if (p.rabbit) {
    const r = p.rabbit;
    lines.push({ label: '즉시 회복', value: `내 체력 +${p.myHpDelta}`, note: `${note}${r.healCut ? `×${Math.round(100 - r.healCut) / 100}(회복 감소)` : ''}` });
    if (r.shieldPct) lines.push({ label: '보호막', value: `+${r.shieldAdd}`, note: `회복량의 ${r.shieldPct}%` });
    if (r.regen) {
      const had = enh.regen?.[team]?.turns ?? 0;
      lines.push({ label: '지속 회복', value: `턴당 +${r.regen.tick} · 남은 ${Math.min(ENHANCE_REGEN_MAX_TURNS, had + r.regen.turns)}턴`, note: `회복량의 ${TREE.regen}%` });
    }
    if (r.staunch) lines.push({ label: '지혈', value: `내 출혈 −${r.staunch}턴` });
    if (r.cleanse) lines.push({ label: '정화', value: '나쁜 효과 하나 제거' });
    if (r.guard) lines.push({ label: '피해 감소', value: `받는 공격 피해 −${r.guard}%`, note: '다음 내 차례까지' });
    if (r.cap) lines.push({ label: '불가침', value: `공격 한 번에 ${r.cap}까지만`, note: '다음 내 차례까지' });
    if (r.absorb) lines.push({ label: '피해 흡수', value: `받은 피해의 ${r.absorb}%를 되돌려 받는다`, note: '다음 내 차례 시작에' });
    if (r.spring) lines.push({ label: '생명의 샘', value: `체력 +${r.spring}`, note: '다음 내 차례 시작에' });
  } else if (p.mermaid) {
    const m = p.mermaid;
    lines.push({ label: '증폭', value: `다음 기술 ${ampText(true, mult)} → ${ampText(true, p.multiplierAfter)}`, note: `${note} · 최대 +${m.cap}%` });
    if (m.weak) lines.push({ label: '약화', value: `상대 기술 효과 −${m.weak}%`, note: '상대의 다음 1턴' });
    if (m.vuln) lines.push({ label: '빈틈', value: `상대가 받는 피해 +${m.vuln}%`, note: '다음 내 차례까지' });
    if (m.steal || m.cut) {
      const before = soleFoe === undefined ? null : gameState.teams[soleFoe].pendingMultiplier;
      lines.push({
        label: m.steal ? '증폭 훔치기' : '증폭 깎기',
        value: before === null ? [m.steal ? `${m.steal}% 훔친다` : '', m.cut ? `${m.cut}% 깎는다` : ''].filter(Boolean).join(' · ') : `상대 ${ampText(true, before)} → ${ampText(true, struckAmp(before, m).left)}`,
      });
    }
    if (m.seal) lines.push({ label: '봉인', value: `상대 기술 하나의 쿨타임 +${m.seal}턴` });
    if (m.worsen) lines.push({ label: '약점 확대', value: `상대에게 걸린 나쁜 효과 +${m.worsen}%` });
    if (m.halve) lines.push({ label: '반감', value: '상대의 다음 기술 효과가 절반' });
    if (m.echo) lines.push({ label: '겹무늬', value: '증폭이 다음 기술 두 개에 든다' });
    if (m.copy) lines.push({ label: '복제', value: `직전 기술을 ${m.copy.pct}% 효과로 한 번 더` });
  } else if (p.tiger) {
    const t = p.tiger;
    lines.push({ label: '공격', value: `${soleFoe ? '상대' : '대상'} 체력 ${p.oppHpIsMax ? '최대 ' : ''}−${Math.abs(p.oppHpDelta)}`, note });
    if (t.hits.length > 1) lines.push({ label: '할퀴기', value: t.hits.join(' + '), note: `${t.hits.length}번 · 상대의 방어 전` });
    if (t.absorbed) lines.push({ label: '보호막', value: `상대 보호막이 ${t.absorbed} 막는다` });
    if (t.critPct) lines.push({ label: '치명타', value: `${t.critPct}% 확률로 ×${t.critMult}`, note: '할퀴기마다' });
    if (t.frenzyMax) lines.push({ label: '광란', value: `치명타마다 ${t.frenzyHit} 한 번 더`, note: `최대 ${t.frenzyMax}번` });
    if (t.bleed) {
      const had = soleFoe ? enh.bleed?.[soleFoe]?.turns ?? 0 : 0;
      lines.push({
        label: '출혈',
        value: t.bleedTick === 0 ? '없음 — 보호막에 모두 막힌다'
          : `턴당 ${soleFoe ? '' : '최대 '}−${t.bleedTick} · ${t.bleed.endless ? '끝없이' : `남은 ${Math.min(ENHANCE_BLEED_MAX_TURNS, had + t.bleed.turns)}턴`}`,
        note: `체력에 든 피해의 ${Math.round(t.bleed.pct)}%`,
      });
    }
    if (t.burst) lines.push({ label: '출혈 폭발', value: t.burstDamage ? `걸린 출혈이 터져 −${t.burstDamage}` : `걸린 출혈을 ${t.burst}%로 터뜨린다` });
    if (t.healCut) lines.push({ label: '회복 감소', value: `상대 회복 −${t.healCut}%`, note: '상대의 다음 1턴' });
    if (t.shieldCut) lines.push({ label: '보호막 감소', value: `상대가 얻는 보호막 −${t.shieldCut}%`, note: '상대의 다음 1턴' });
  }

  // 쿨타임 — 지금 남은 것 · 쓰면 걸리는 것
  const cdNow = cooldownOf(gameState, team, animal);
  const cd = enhanceCooldownOf(gameState, team, animal);
  lines.push({
    label: '쿨타임',
    value: cdNow > 0 ? `${cooldownShownOf(gameState, team, animal)}턴 남음` : cd === 0 ? '없음' : `쓰면 ${cd}턴`,
  });
  return lines;
}
