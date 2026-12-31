import type { Animal, CastOpts, GameEvent, GameState, SideId, SkillProc } from 'shared';
import type { RNG } from '../places';

/** 기술 한 번(또는 복제 한 번)의 효과를 적용할 때 동물마다의 파일이 받는 것 */
export interface Cast {
  state: GameState;
  /** 쓰는 사람 · 이로운 효과를 받는 사람(강화전 팀전의 아군, 평소에는 나) · 고른 상대(없을 수 있다) */
  side: SideId;
  to: SideId;
  target: SideId | undefined;
  rng: RNG;
  /** shared/skillPower.ts의 계획 함수에 그대로 넘긴다 */
  opts: CastOpts;
  /** 복제로 나온 기술인가 — 한 번 쓰고 사라지는 것(방패 치기 · 씨앗 …)을 쓰지도 지우지도 않는다 */
  copy: boolean;
  /** 봉인할 상대 카드 — 고르지 않았으면 디자인어가 정한다 */
  seal?: Animal;
  /** 이 기술 이벤트 **뒤에** 실을 이벤트(실용신양으로 오른 레벨 — growth) */
  after: GameEvent[];
}
type Applied = Extract<GameEvent, { type: 'skillApplied' }>;
/** 동물마다의 파일이 돌려주는 것 — skillApplied에 그대로 펼쳐 싣는다(체력은 이미 state에 들었다) */
export type CastResult = Pick<Applied, 'myHpDelta' | 'oppHpDelta' | 'extraDrawsQueued'> & Partial<Applied> & { procs: SkillProc[] };
