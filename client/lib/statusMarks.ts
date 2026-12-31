// 카드 강화 — 그 사람에게 걸린 비율 효과(약화 · 빈틈 · 약점 확대 · 효과 반감 · 회복 효율 감소 · 보호막 획득 감소)와 두른 보호를 글자 배지로.
// 체력 막대(MobileHpBar) · 정보 카드(TargetInfo · OpponentList) · 체력 칸(TeamTotalPanel)이 같은 목록을 그린다. 출혈 · 지속 회복 · 보호막은 저마다의 자리가 따로 있다.
// gameState는 화면상 값(withDisplayedTeams)을 넣는다 — 효과 연출보다 먼저 뜨지 않게.
import type { ClientGameState, EnhanceHealCut, SideId } from 'shared';

export interface StatusMark {
  key: 'weak' | 'vuln' | 'worsen' | 'halved' | 'healcut' | 'shieldcut' | 'guard' | 'evade';
  /** 한 글자 이름과 값 — "약" · "15%" */
  icon: string;
  value: string;
  title: string;
}

export function statusMarksOf(gameState: ClientGameState, side: SideId): StatusMark[] {
  const enh = gameState.enhance;
  if (!enh) return [];
  const out: StatusMark[] = [];
  const pct = (key: StatusMark['key'], icon: string, c: EnhanceHealCut | undefined, title: (p: number) => string) => {
    if (c && c.turns > 0 && c.pct > 0) out.push({ key, icon, value: `${c.pct}%`, title: `${title(c.pct)} (${c.turns}턴 남음)` });
  };
  pct('weak', '약', enh.weak?.[side], p => `약화 — 고르는 기술의 효과 −${p}%`);
  pct('vuln', '틈', enh.vuln?.[side], p => `빈틈 — 받는 공격 피해 +${p}%`);
  pct('worsen', '확', enh.worsen?.[side], p => `약점 확대 — 걸려 있는 나쁜 효과 +${p}%`);
  if (enh.halved?.[side]) out.push({ key: 'halved', icon: '반', value: '½', title: '효과 반감 — 다음에 고르는 기술 하나의 효과가 절반' });
  pct('healcut', '회', enh.healCut?.[side], p => `회복 효율 감소 — 회복 −${p}%`);
  pct('shieldcut', '막', enh.shieldCut?.[side], p => `보호막 획득 감소 — 얻는 보호막 −${p}%`);
  const s = enh.shelter?.[side];
  if (s && (s.guard > 0 || s.cap > 0)) {
    out.push({
      key: 'guard', icon: '갑', value: s.cap > 0 ? `≤${s.cap}` : `${s.guard}%`,
      title: `다음 내 차례까지 — ${[s.guard > 0 ? `받는 공격 피해 −${s.guard}%` : '', s.cap > 0 ? `공격 한 번에 받는 피해 ${s.cap}까지` : ''].filter(Boolean).join(' · ')}`,
    });
  }
  const evade = enh.evade?.[side] ?? 0;
  if (evade > 0) out.push({ key: 'evade', icon: '피', value: `${evade}%`, title: `기술 회피 — 다음 차례까지 노리는 기술을 ${evade}% 확률로 피한다` });
  return out;
}
