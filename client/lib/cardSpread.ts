/**
 * 카드 겹침 — 모든 판 공통 규칙(docs/TEAM_ENHANCE_ROADMAP.md §8-0 · REFACTOR_ROADMAP.md R4-7).
 *
 * 카드를 한 줄에 늘어놓을 때 **폭이 모자랄 때만** 겹친다: 줄에 다 들어가면 사이를 `maxGap`까지 띄우고, 넘치면 그만큼 겹친다.
 * 돌려주는 값은 둘째 카드부터의 왼쪽 여백이다(양수 = 띄움 · 음수 = 그만큼 겹침).
 *
 * CSS로 같은 식을 쓰는 자리는 `.card-spread`(25-card-spread.css)가 같은 계산을 한다 — 식을 고치면 두 곳을 함께 고친다.
 * 이 함수는 줄 폭을 JS로 재야 하는 자리(대상 고르기 — 판 폭 · 팀 상자 여럿)가 쓴다.
 */
export function spreadGap({
  n,
  w,
  avail,
  maxGap,
  groups = 0,
  groupPad = 0,
  groupGap = 0,
}: {
  /** 카드 장수(모든 묶음 합) */
  n: number;
  /** 카드 폭 */
  w: number;
  /** 줄 폭 */
  avail: number;
  /** 다 들어갈 때 카드 사이의 최대 간격 */
  maxGap: number;
  /** 묶음(팀 상자) 수 — 0이면 묶음 없이 한 줄. 묶음이 있으면 모든 묶음이 같은 간격을 쓴다 */
  groups?: number;
  /** 묶음 하나의 좌우 안여백 합 */
  groupPad?: number;
  /** 묶음 사이 간격 */
  groupGap?: number;
}): number {
  const rows = Math.max(1, groups);
  const free = avail - groups * groupPad - Math.max(0, groups - 1) * groupGap;
  return n > rows ? Math.min(maxGap, (free - rows * w) / (n - rows) - w) : 0;
}
