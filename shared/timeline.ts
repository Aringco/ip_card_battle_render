// 화면 연출의 길이(ms) — 화면(useAnimationQueue · AcornLayer)이 이 길이로 재생하고, 서버(settleTiming)가 같은 길이로 다음 차례의 시계를 늦춘다.
// 서버가 짧게 세면 컴퓨터의 다음 수가 연출 도중에 와서 화면이 재생하던 판을 걷어낸다. **둘 다 쓰는 길이만** 여기 둔다
// (뽑기는 drawPlan.ts, 마무리 연출은 finisher.ts). ⚠️ "CSS와 일치"라고 적힌 값은 그 CSS도 함께 고친다.

/** 연출과 연출 사이의 틈 */
export const EMPTY_GAP = 80;

// ── 정산 — 짝이 맞은 카드가 떨리고(SHAKE_CHECK) 팀 쪽으로 날아간다(COLLECT_FLING)
/** .stack-card-shake-* CSS 지속시간과 일치해야 함 */
export const SHAKE_CHECK_DUR = 550;
/** .stack-card-fling-* CSS 지속시간과 일치해야 함 — 원래 750ms의 60%(페어 카드가 팀 쪽으로 날아가는 연출만 단축) */
export const COLLECT_FLING_DUR = 450;
/** 동물이 바뀔 때의 쉼 */
export const COLLECT_GROUP_GAP = 150;

// ── 싹쓸이 — 카드가 다 날아가 필드가 빈 뒤 "싹쓸이!"가 뜨고(그때 보너스 경험치가 오른다), 이어 새 카드가 한 장씩 깔린다
export const SWEEP_BANNER_DUR = 1300;
export const SWEEP_CARD_STEP = 260;
export const SWEEP_TAIL = 300;

// ── 기술 효과
export const EFFECT_DUR = 1200;
/** 특허랑이 — 공격자의 반동 뒤에 맞는다(체력은 맞는 순간 움직인다) */
export const TIGER_RECOIL_DUR = 500;
export const TIGER_HIT_DUR = 900;
/** 개인전 3명+에서 특허랑이에 맞은 사람을 오른쪽에 세운 채 체력이 깎이는 것을 보여 주는 여운 */
export const ATTACK_FOCUS_LINGER_MS = 700;
/** 출혈 · 지속 회복 한 번 */
export const TICK_DUR = 1000;
/** 한 사람의 "n위 확정!" 알림 — 한 기술에서 둘이 정해지면 차례로 하나씩 띄운다 */
export const RANK_BANNER_DUR = 1700;

// ── 강화전 팀전(state.squads)
/** 쓰러지거나 채운 순간 — 팀 게이지가 움직이고, 체력이 시작값으로 돌아가고, 카드가 휴식으로 뒤집힌다 */
export const SQUAD_GAUGE_DUR = 1600;
/** 휴식이 하나 줄어드는 순간(건너뛴 차례 · 채움의 덤) */
export const SQUAD_REST_DUR = 900;
/** 차례 순서 룰렛 — 판을 시작할 때와 도토리 카드로 순서를 다시 정할 때 */
export const ORDER_ROULETTE_MS = 6000;

// ── 도토리 축제
/** 축제 규칙 안내 배너 — 두 줄이라 다른 배너보다 조금 더 오래 보여준다. 첫 도토리 카드 고르기 앞에도 뜬다 */
export const FESTIVAL_START_INFO_DUR = 2600;
/** 안내가 뜨지 않는 축제(둘째부터)의 길이 */
export const FESTIVAL_DUR = 900;
/** 고른 도토리 카드가 얻기 연출 끝무렵(FLY_AT)에 빛으로 뭉쳐 제자리로 날아가 앉는다(FLY_MS) */
export const ACORN_FLY_AT = 3500;
export const ACORN_FLY_MS = 800;
