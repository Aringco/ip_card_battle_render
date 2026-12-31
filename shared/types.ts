import type { PlayerColorId } from './constants';
import type { BadStatus, EnhanceState, EnhanceStatus } from './enhance';
import type { TreeCardId, TreeKind } from './skillTree';
import type { AcornTier } from './acorn';

export type Animal = 'sheep' | 'rabbit' | 'mermaid' | 'tiger';
export type Team = 'A' | 'B';

// 게임에서 "한 편"을 가리키는 id. 팀전은 'A'|'B' 둘뿐이고, 개인전은 'p1' … 'p8' —
// 한 사람이 한 편이다(INDIVIDUAL_MODE_ROADMAP.md §3). 엔진 상태(GameState)는 모두 이 타입으로
// 편을 가리킨다. `Team`은 **팀전 전용 코드**(대기실 팀 이름·시연·CPU)가 계속 쓴다.
//
// ⚠️ 그래서 `team === 'A' ? 'B' : 'A'` 같은 "반대편 뒤집기"는 string에서도 아무 문제 없이
//    컴파일되고, 개인전에서는 조용히 없는 편 'B'를 가리킨다. 상대는 반드시 shared/sides.ts의
//    opponentsOf로 구한다(server/__tests__/noTeamFlip.test.ts가 그물이다).
export type SideId = string;

/** 방의 종류 — 팀전(두 팀, 팀마다 여러 명) 또는 개인전(한 사람이 한 편, 순위전). */
export type GameMode = 'team' | 'individual';

/** 개인전에서 순위가 정해진 이유. 'forfeit'은 항복·나가기, 'last'는 끝까지 남은 한 명. */
export type FinishReason = 'win' | 'out' | 'forfeit' | 'turnLimit' | 'last';

/** 강화전 팀전의 팀(docs/TEAM_ENHANCE_ROADMAP.md) — 사람 한 명의 상태가 TeamState라 팀 묶음은 squad로 부른다. 색은 팀마다 고정(SQUADS) */
export type SquadId = 's1' | 's2' | 's3' | 's4';
export interface SquadState {
  sides: SideId[];
  /** 팀 게이지 — 팀원이 목표 체력에 닿으면 +1, 체력이 0이면 −1. 가득 차면 1위부터, 0이면 꼴찌부터 순위가 정해진다 */
  gauge: number;
  gaugeMax: number;
  finish?: { rank: number; reason: 'full' | 'wiped' | 'forfeit' | 'last' };
}

// ─── 자리(Seat) — 두 팀 + 관전석 ──────────────────────────────────────────────
// 로비에서 고를 수 있는 자리는 "팀 1 / 팀 2 / 관전자" 셋이다. 관전자는 게임 진행에
// 아무 영향도 주지 않고 구경만 하는 자리라, 게임 엔진(GameState/TeamState)에는 아예
// 존재하지 않는다 — Team은 여전히 'A'|'B' 둘뿐이고, 관전석은 방(Room)과 화면에만
// 있는 개념이다. 엔진 쪽 타입에 'spectator'를 섞지 말 것(정산·턴 교대·승패 판정이
// 전부 두 팀을 전제로 짜여 있다).
export const SPECTATOR = 'spectator';
// 개인전 방에는 팀이 없고 "플레이어석" 하나와 관전석뿐이다(INDIVIDUAL_MODE_ROADMAP.md T3-1).
// 팀전의 'A'/'B'에 해당하는 자리다 — 한 방 안에서 두 종류가 섞이는 일은 없다.
export const PLAYER_SEAT = 'player';
export type Seat = Team | typeof PLAYER_SEAT | typeof SPECTATOR;
// 팀전 대기실의 자리 목록. 개인전은 아래 INDIVIDUAL_SEATS를 쓴다.
export const SEATS: Seat[] = ['A', 'B', SPECTATOR];
export const INDIVIDUAL_SEATS: Seat[] = [PLAYER_SEAT, SPECTATOR];

/** 이 자리가 실제로 게임을 뛰는 자리인지(=관전석이 아닌지). 팀전의 팀이거나 개인전의 플레이어석이다. */
export function isPlayingSeat(seat: Seat): seat is Team | typeof PLAYER_SEAT {
  return seat !== SPECTATOR;
}

/** 이 자리가 팀전의 팀(A/B)인지 — 팀 이름·팀 색처럼 팀전에만 있는 것을 만질 때 쓴다. */
export function isTeamSeat(seat: Seat): seat is Team {
  return seat === 'A' || seat === 'B';
}
// 1은 카드 강화 모드에서만 나온다(모든 카드가 1 — shared/enhance.ts).
// 100 · 1000은 카드 강화 판의 배수 카드(shared/enhance.ts의 ENHANCE_CARD_DENOMS — 5 · 10도 그 판에서는 배수 카드다)
export type CardNum = 1 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 100 | 1000;
export type GamePhase = 'lobby' | 'playing' | 'ended';

// 맵 네 모서리의 장소 — 각 장소를 클릭하면 괄호 안 동물 중 하나가 무작위로 나온다.
export type Place = 'house' | 'forest_road' | 'dock' | 'river_road';

export const PLACES: Place[] = ['house', 'forest_road', 'dock', 'river_road'];

export const PLACE_ANIMALS: Record<Place, Animal[]> = {
  house: ['rabbit', 'sheep'],               // 오두막 — 토끼, 양
  forest_road: ['rabbit', 'sheep', 'tiger'], // 숲길 — 토끼, 양, 호랑이
  dock: ['mermaid', 'tiger'],                // 부둣가 — 인어, 호랑이
  river_road: ['mermaid', 'rabbit', 'sheep'], // 강가 — 인어, 토끼, 양 (호랑이는 나오지 않는다)
};

// 중앙 동물 스택에 쌓이는 카드 한 장. 뽑히는 즉시 공개되므로 숨김 상태가 없다.
export interface StackedCard {
  id: number;
  animal: Animal;
  num: CardNum;
  collectedBy: SideId | null;
}

// 동물별로 그 스킬을 몇 번, 총 몇 레벨어치 사용했는지 기록(결과 화면 통계용).
export interface SkillUsageStat {
  count: number;
  totalLevel: number;
  totalHpGained: number;   // 이 동물로 얻은 체력 총합 (토끼=회복분, 호랑이=강탈분, 양/인어=0)
  totalExtraDraws: number; // 양으로 예약한 추가 뽑기 총합 (양 외 0)
}

export interface TeamState {
  members: string[];
  exp: Record<Animal, number>;    // 동물별 누적 경험치 = 카드 숫자 합. 레벨 = floor(exp/threshold)
  hp: number;                      // 체력(=점수) — settings.targetScore에서 시작, 그 두 배 이상이면 승리, 0 이하면 패배
  pendingMultiplier: number;       // 디자인어가 키우는 대기 배율. 초기값 1, 인어를 쓸 때마다 그 레벨만큼
                                    // 더해진다(1 + 누적 레벨 = 다음 행동이 발동하는 총 횟수). 인어 외 스킬을 쓰면 1로 초기화
  pendingExtraDraws: number;       // 실용신양 스킬로 예약된, 다음 내 턴에 추가로 뽑을 카드 수
  pendingFestivalDraws: number;    // 도토리 축제로 예약된, 다음 내 턴에 추가로 뽑을 카드 수(실용신양과 동일한 방식)
  playerIndex: number;             // 팀 내 현재 차례 플레이어 인덱스 (N:N 로테이션)
  skillStats: Record<Animal, SkillUsageStat>; // 결과 화면에 표시할 스킬 사용 통계
  color?: PlayerColorId;           // 개인전만 — 이 사람이 고른 색
  // 개인전만 — 순위가 정해지면 채운다. 채워진 편은 판에서 빠진다(차례가 오지 않고, 특허랑이의
  // 대상이 될 수 없고, 체력이 더 이상 변하지 않는다).
  finish?: { rank: number; reason: FinishReason };
  // 강화전 팀전만 — 쉬어야 할 자기 차례 수와 그 까닭(쓰러짐 · 목표 체력 채움). 쉬는 동안에는 누구도 이 사람을 기술의 대상으로 고를 수 없다.
  rest?: number;
  restKind?: 'down' | 'reach';
  /** 강화전 팀전만 — 쓰러진 횟수 · 상대를 쓰러뜨린 횟수 · 목표 체력을 채운 횟수(휴식 길이의 기준이자 결과 화면의 통계) */
  stats?: { downs: number; kills: number; reaches: number };
}

// 방장이 방 생성 시 정하는 게임 규칙 — 기본값은 shared/constants.ts의 DEFAULT_* 참조.
export interface GameSettings {
  firstTeam: 'A' | 'B' | 'random'; // 선 플레이어(먼저 시작하는 팀) — 'random'이면 게임 시작 시 서버가 무작위로 정한다
  targetScore: number;    // 목표 점수 — 시작 체력이자 승리에 필요한 격차(시작 hp = targetScore, winHp = targetScore × 2)
  festivalTurn: number;   // 도토리 축제 시작 턴
  festivalDrawCount: number;           // 도토리 축제 랜덤 뽑기 발동 횟수(n) — festivalTurn에 n×1회 발동
  festivalDrawIncreaseInterval: number; // 이후 이 턴(k)마다 발동 횟수가 n×2, n×3...으로 늘어난다(기본 999=사실상 재발동 없음)
  drawTimeSec: number;    // 동물 뽑기(장소 클릭) 제한시간
  actionTimeSec: number;  // 행동 선택 제한시간 — 고를 수 있는 행동이 있을 때
  noActionTimeSec: number; // 행동 선택 제한시간 — 고를 수 있는 행동이 하나도 없을 때
  // 게임 중 메뉴(⏸)의 일시정지 제한 — **팀마다** 이 횟수까지 쓸 수 있고(0이면 아예 못 쓴다),
  // 한 번 멈춘 뒤 이 시간이 지나면 서버가 알아서 풀어준다(상대가 영영 기다리지 않도록).
  pauseMaxCount: number;  // 팀당 일시정지 가능 횟수
  pauseMaxMin: number;    // 한 번의 일시정지 최대 시간(분)
  // 카드 강화 판에서만 쓰는 "한 차례에 쓰는 기술 수 증가"(2026-10-30 — 방 만들기 옵션). 켜 두면 skillGrowthTurns턴마다
  // 하나씩 늘어 skillGrowthMax장까지 간다(shared/enhance.ts의 enhanceSkillsPerTurn). 끄면 판 끝까지 1장(개인전 5명+는 2장).
  // 일반 판은 이 셋을 읽지 않는다.
  skillGrowth: boolean;
  skillGrowthTurns: number;
  // 카드 강화 판 — 이 턴마다 장소에서 나오는 장수 +1(2026-11-07, 실용신양 예약 뽑기와 별개). 0이면 끈다. 일반 판은 읽지 않는다
  drawGrowthTurns: number;
  skillGrowthMax: number;
  // 카드 강화 판 — 승격 전(Lv.1~3) 카드가 짝 · 싹쓸이로 얻는 경험치 N배(2026-11-08, 1 = 그대로). 일반 판은 읽지 않는다
  expGainMult: number;
  // 카드 강화 판 — 후공 보상(2026-11-11): 늦게 두는 자리일수록 시작 경험치를 더 받는다(shared/enhance.ts enhanceSecondCompExp). 일반 판은 읽지 않는다
  secondComp: SecondComp;
  // 카드 강화 판 — 승리 방식(2026-11-17): 기본 · 섬멸전(체력 0으로만 끝) · 번영전(승리선 도달로만 끝). 일반 판은 읽지 않는다(shared/sides.ts winsByReach)
  winMode: WinMode;
  /** 강화전 팀전의 차례 순서 — 'team' 같은 팀이 연달아 · 'individual' 모두 섞는다. 어느 쪽이든 시작할 때 무작위다 */
  squadOrder: 'team' | 'individual';
  /** 카드 강화 판 — 기술 카드가 열리는 때: 'exp' 첫 경험치 한 칸을 채우면(Lv.2) · 'start' 처음부터. 한 번 열린 카드는 다시 잠기지 않는다 */
  cardUnlock: 'exp' | 'start';
}

/** 후공 보상 세기 — 끔 · 약 · 강 */
export type SecondComp = 'off' | 'weak' | 'strong';
/** 승리 방식 — 기본(둘 다) · 섬멸전(상대 체력 0만) · 번영전(내 체력 승리선만) */
export type WinMode = 'normal' | 'annihilate' | 'recovery';

export interface GameState {
  phase: GamePhase;
  turn: number;
  activeTeam: SideId;
  activePlayerIndex: number;
  stacks: Record<Animal, StackedCard[]>;      // 동물별 중앙 카드 스택 (수집된 카드도 기록으로 남음)
  // 직전에(어느 팀이든) 실제로 클릭해서 뽑은 장소 — 같은 장소만 계속 노리는 게 너무
  // 유리해서, 바로 다음 차례에는 이 장소를 고를 수 없다(server/engine/gameEngine.ts의
  // processPlayerAction 참고). 실용신양/도토리 축제로 예약된 추가 뽑기는 무작위 장소에서
  // 알아서 일어나는 것이라 여기에 영향을 주지 않는다 — 오직 "직접 클릭한" 장소만 기억한다.
  lastPlace: Place | null;
  festival: boolean;                          // settings.festivalTurn 이후 여부 — 이때부터 도토리 축제 랜덤 뽑기가 발동한다
  pendingChoice: SideId | null;               // 턴을 마친 팀이 5가지 선택지(행동 4종 + 패스) 중 하나를 고르길 기다리는 중
  teams: Record<SideId, TeamState>;
  winner: SideId | 'draw' | null;
  settings: GameSettings;                     // 방장이 정한(또는 기본값) 게임 규칙 — 방 생성 시 확정되어 게임 중 불변
  startingTeam: SideId;                       // 이 게임에서 실제로 먼저 시작한 팀 — settings.firstTeam이 'random'이어도 이미 추첨이 끝난 확정값
  startingTeamReason: 'setting' | 'random';   // startingTeam이 방장 설정으로 정해졌는지 무작위 추첨으로 정해졌는지
  // 항복하기/나가기로 게임을 포기한 팀 — 그렇게 끝난 게임에서만 채워진다(엔진은 이 값을
  // 절대 건드리지 않는다). 결과 화면이 "제한 턴 종료 — 체력 비교" 대신 "기권"이라고 말할 수
  // 있게 하는 단 하나의 단서라, winner만으로는 대신할 수 없다.
  forfeitedBy?: SideId | null;

  // ─ 개인전 일반화 필드 — 팀전에서는 모두 고정값이다(mode 'team', turnOrder [선, 후], 1, 0, {}) ─
  mode: GameMode;
  // 차례 순서. 팀전은 [startingTeam, 반대편], 개인전은 시작할 때 한 번 섞은 편 목록 —
  // 판 도중에는 바뀌지 않는다. 순위가 정해진 편도 목록에 남고 차례만 건너뛴다.
  turnOrder: SideId[];
  // 한 차례에 쓸 수 있는 기술 수. 개인전은 시작 인원이 5명 이상이면 2, 아니면 1이고 판 도중
  // 탈락으로 인원이 줄어도 바뀌지 않는다. 팀전은 언제나 1 — **카드 강화 판만 예외**로 settings.skillGrowthTurns턴마다
  // 하나씩 늘어 skillGrowthMax(최대 4)까지 간다(shared/enhance.ts의 enhanceSkillsPerTurn, advanceTurn이 턴이 오를 때 다시 정한다).
  skillsPerTurn: number;
  skillsUsedThisTurn: number; // 이번 차례에 지금까지 쓴 기술 수 — 차례가 넘어갈 때 0으로
  ranks: Record<SideId, number>; // 개인전 — 정해진 순위만. 팀전은 {}
  // 강화전 팀전에서만 — 있으면 개인전 판(한 사람 = 한 편) 위에 팀이 묶여 있다
  squads?: Partial<Record<SquadId, SquadState>>;

  // 혼자 놀기 '카드 강화'에서만 — 있으면 레벨·기술 효과·쿨타임이 강화 규칙(shared/enhance.ts)을 따르고, 카드 숫자는 모두 1이다.
  // 레벨은 skillLevelFor로 구한다(엔진과 화면이 같은 함수). ENHANCE_MODE.md.
  enhance?: EnhanceState;
}

/** 도토리 카드 — 쓰러짐 방지(survive) · 위기 회복(lowHeal)이 든 편과 회복량 */
export interface AcornRescue {
  side: SideId;
  kind: 'survive' | 'lowHeal';
  amount: number;
}
/** 도토리 카드를 고른 순간 바로 든 것 */
export interface AcornGains {
  exp?: Partial<Record<Animal, number>>;
  cd?: Array<{ animal: Animal; before: number; after: number }>;
  heal?: number;
  shield?: number;
  cleansed?: string[];
  purged?: SideId[];
  draws?: number;
  // 팀전 전용 카드 — 휴식이 바뀐 사람들 · 게이지가 깎인 팀 · 바뀐 차례 순서
  rest?: Array<{ side: SideId; rest: number }>;
  gauge?: { squad: SquadId; gauge: number };
  order?: SideId[];
}

// 게임 이벤트 (클라이언트 연출 및 시뮬레이션 로그용)
/** 특허랑이의 할퀴기 한 타 */
export interface SkillHit {
  /** 체력에 든 피해(가진 만큼만) · 보호막이 막은 피해 */
  damage: number;
  absorbed: number;
  crit?: true;
  evaded?: true;
  /** 이 타 뒤 맞은 사람의 체력 */
  hpAfter: number;
}
/**
 * 기술에 덧붙은 효과 하나 — side는 그 효과를 **받은** 사람이다.
 * bash 방패 치기로 더한 피해 · burst 터진 출혈 · thorns 가시로 돌아온 피해 · steal 훔친 증폭(%p) · cut 깎은 증폭(%p) · weak 약화(%) · vuln 빈틈(%) ·
 * worsen 약점 확대(%) · halve 효과 반감 · seal 봉인(animal) · linger 남은 증폭(%p) · hone 기술 강화(animal, 다음 효과 +%)
 */
export interface SkillProc {
  kind: 'bash' | 'burst' | 'thorns' | 'steal' | 'cut' | 'weak' | 'vuln' | 'worsen' | 'halve' | 'seal' | 'linger' | 'hone';
  side: SideId;
  amount?: number;
  animal?: Animal;
}

export type GameEvent =
  | { type: 'draw'; place: Place; card: StackedCard }
  | {
      type: 'collect';
      animal: Animal;
      team: SideId;
      exp: number;      // 카드 숫자 합 — 이 페어를 정산해 실제로 더해진 경험치
      cardIds: number[];
      shared?: Record<SideId, number>; // 팀전 전용 카드(크로스 라이선스) — 팀원들도 얻은 경험치
    }
  | { type: 'bonusDraws'; team: SideId; count: number; total?: number } // 실용신양 스킬로 예약해둔 추가 뽑기를 이번 턴에 소모(카드 강화 판: count = 배수 카드 장수, total = 뜻하는 장수)
  | { type: 'festivalDraws'; team: SideId; count: number } // 도토리 축제로 예약해둔 추가 뽑기를 이번 턴에 소모(실용신양과 동일한 방식)
  | {
      type: 'skillApplied';
      team: SideId;
      animal: Animal;
      level: number;            // 발동에 사용된(초기화 직전) 레벨. 0이면 아무 일도 없었다는 뜻
      expSpent: number;         // level × threshold — 소모된 경험치(카드 강화는 Lv.Max 별도 배수를 ×1로 되돌리며 깎은 몫, 없으면 0)
      multiplierUsed: number;   // 이번 발동에 실제로 곱해진 배율(=총 발동 횟수, 인어일 때는 항상 1)
      multiplierAfter: number;  // 발동 후 그 팀의 pendingMultiplier(인어면 레벨만큼 늘어난 값, 나머지는 1)
      myHpDelta: number;        // 내 체력 증감 — 항상 0 이상(가시로 잃은 체력은 procs의 thorns · 도토리 반사는 reflected)
      oppHpDelta: number;       // 상대 체력 증감 — 항상 0 이하(음수 그대로, 양수로 뒤집지 않는다)
      extraDrawsQueued: number; // 양을 골랐을 때, 다음 내 턴에 예약된 추가 뽑기 수(배율 반영 후 최종값)
      hpAfter: Record<SideId, number>; // 적용 직후 모든 편의 체력
      // 특허랑이의 대상(개인전). 팀전은 비워 둔다 — 화면은 "상대"를 스스로 계산하지 않고 이 값을 읽는다.
      target?: SideId;
      // 강화전 팀전 — 이로운 효과를 받은 아군(나 자신이면 비운다). myHpDelta · extraDrawsQueued · multiplierAfter(디자인어)가 그 사람의 것이다
      ally?: SideId;
      // 카드 강화 — 고른 기술이 아니라 **짝이 맞아 저절로 발동한** 효과다(정산 직후, collect 바로 뒤에 실린다).
      pair?: true;
      // ── 카드 강화 ──
      /** 특허랑이 — 타마다의 결과(순서대로). hpAfter는 그 타 뒤 맞은 사람의 체력 */
      hits?: SkillHit[];
      /** 부가 효과 — 일어난 순서대로. 여기 있는 체력 변화는 hpAfter에 이미 들어 있다 */
      procs?: SkillProc[];
      /** 이 이벤트는 디자인어의 복제로 나온 기술이다(효과 %) — 바로 앞 디자인어 이벤트 뒤에 따로 실린다. 쿨타임 · 사용 경험치 · 증폭은 쓰지 않는다 */
      copy?: number;
      /** 실용신양 — 카드마다 더한 경험치 */
      expGains?: Array<{ animal: Animal; amount: number }>;
      /** 디자인어 — 대상이 쌓아 둔 증폭(%p)이 깎인 양 */
      oppMultiplierCut?: number;
      /** 이 기술의 효과가 약화로 줄었다(%) · 효과 반감에 걸려 절반이 됐다 */
      weakUsed?: number;
      halvedUsed?: true;
      /** 쿨타임을 줄인 내 카드들(before → after, after 0이면 다시 쓸 수 있다) */
      cooldownCuts?: Array<{ animal: Animal; before: number; after: number }>;
      /** 상표토끼 — 남은 턴을 줄이거나 없앤 내 나쁜 효과(after 0이면 사라졌다) */
      cleanse?: Array<{ kind: BadStatus; before: number; after: number }>;
      // 카드 강화 — 상표토끼 지속 회복 · 특허랑이 출혈(상대에게): 더한 턴 수와 한 턴의 양
      regenAdded?: { turns: number; amount: number };
      bleedAdded?: { turns: number; amount: number };
      // 카드 강화 — 이번 효과의 회복이 상대 특허랑이의 "회복 효율 −N%"로 줄었다(N)
      healCutUsed?: number;
      // 카드 강화 — 특허랑이: 상대에게 건 회복 효율 감소(N%, 상대의 다음 1턴)
      healCutAdded?: { pct: number; turns: number };
      // 도토리 카드 — 특허랑이가 상대에게 건 보호막 획득 감소(N%, 상대의 다음 1턴) · 이번 효과의 보호막이 그것으로 줄었다(N)
      shieldCutAdded?: { pct: number; turns: number };
      shieldCutUsed?: number;
      // 카드 강화 — 대상이 이 기술을 피했다(상대에게 거는 것은 하나도 들지 않았다). 특허랑이는 **모든 타**를 피했을 때
      evaded?: true;
      // 카드 강화 — 이 효과를 적용한 직후의 지속 효과 묶음(화면이 연출 순간에 이 값으로 체력창 아이콘을 바꾼다)
      status?: EnhanceStatus;
      // 도토리 카드 — 대상의 보호막이 막은 피해 · 대상이 쓴 "다음 공격 피해 −%" · 반사로 내가 잃은 체력 · 추가 발동으로 더한 양 ·
      // 즉시 회복에서 생긴 내 보호막 · 그 카드의 경험치 발동 · 쿨타임 발동 · 쓰러짐 방지/위기 회복(그 회복은 hpAfter에 이미 들어 있다)
      shieldAbsorbed?: number;
      wardUsed?: number;
      reflected?: number;
      acornProc?: number;
      shieldAdded?: number;
      expProc?: number;
      /** 카드 강화 — 기술을 쓴 그 카드에 붙은 경험치(ENHANCE_USE_EXP) */
      useExp?: number;
      cdProc?: true;
      rescue?: AcornRescue[];
    }
  // 카드 강화 — 차례를 마친 편의 지속 효과가 한 번 들었다(출혈 → 회복 순). amount는 실제로 바뀐 체력(출혈은 깎인 양, 양수).
  | {
      type: 'enhanceTick';
      team: SideId;
      /** 'spring' 생명의 샘 · 'absorb' 피해 흡수 — 차례가 **시작될 때** 드는 회복 */
      kind: 'bleed' | 'regen' | 'spring' | 'absorb';
      /** 흡혈 — 이 출혈을 건 사람이 회복한 양(hpAfter에 이미 들어 있다) */
      drain?: { side: SideId; amount: number };
      amount: number;
      turnsLeft: number;
      // 지속 회복이 상대 특허랑이의 "회복 효율 −N%"로 줄었다(N)
      healCutUsed?: number;
      hpAfter: Record<SideId, number>;
      status: EnhanceStatus;
      // 도토리 카드 — 출혈을 보호막이 막은 양 · 출혈 무효로 막았다 · 지속 회복에서 생긴 보호막 · 쓰러짐 방지/위기 회복
      shieldAbsorbed?: number;
      blocked?: true;
      shieldAdded?: number;
      rescue?: AcornRescue[];
    }
  // 스킬 트리(server/engine/growth.ts) — 카드의 레벨이 올라 고를 것이 생겼다(kind) · Max 뒤로 토큰만 받았다('token'). opened는 이때 카드가 열렸다
  | { type: 'growth'; team: SideId; animal: Animal; level: number; kind: TreeKind | 'token'; opened?: true }
  // 하나를 골랐다 — rank는 고른 뒤의 단계, granted는 함께 받은 효과(없으면 쓸모없는 희귀), auto는 서버가 대신 골랐다
  | { type: 'growthPicked'; team: SideId; animal: Animal; id: TreeCardId; rank: number; granted?: TreeCardId; auto?: true }
  // 토큰을 썼다 — 후보를 모두 새로 뽑았다 · 기본 능력을 조금 올렸다
  | { type: 'growthToken'; team: SideId; animal: Animal; use: 'reroll' | 'boost' }
  // 도토리 축제 — 도토리 카드 고르기가 열렸다(모든 사람이 같은 단계 · 사람마다 후보 셋 — state.enhance.acorn.offer)
  | { type: 'acornOffer'; no: number; tier: AcornTier }
  // 도토리 카드 하나를 골랐다(auto = 시간초과로 대신 골랐다 · closed = 이 고르기로 모두 끝나 판이 다시 흐른다)
  | {
      type: 'acornPicked';
      team: SideId;
      id: string;
      tier: AcornTier;
      auto?: true;
      closed?: true;
      gains: AcornGains;
      hpAfter: Record<SideId, number>;
      status?: EnhanceStatus;
    }
  // 도토리 카드 리롤 — 그 편의 slot번째 후보가 id로 바뀌었다(칸마다 축제에 한 번)
  | { type: 'acornReroll'; team: SideId; slot: number; id: string }
  // 도토리 카드의 턴마다 효과(턴이 오를 때)
  | { type: 'acornRound'; team: SideId; id: string; kind: 'exp' | 'cleanse'; animal?: Animal; amount?: number; cleansed?: string }
  // 카드 강화 — 이 장소를 눌러 이번에 count장이 한꺼번에 나온다(뒤따르는 draw count개가 그 카드들이다). 화면은 겹쳐서 빠르게 띄운다.
  // 카드 강화 판은 장수(total)를 배수 카드(splitEnhanceCount)로 묶어 내므로 count는 실제로 나오는 카드 장수, total은 그 카드들이 뜻하는 장수다.
  // festival은 이번 뽑기에 걸린 도토리 축제 배율(×N — 없으면 빠진다).
  | { type: 'placeDraws'; place: Place; count: number; total?: number; festival?: number; team?: SideId }
  // 싹쓸이 — 이번 정산으로 필드가 비었다. bonus는 네 동물 각각에 더한 보너스 경험치, cards는 빈 필드에 새로 깐 카드(서로 다른 동물).
  // 정산(collect·짝 효과) 바로 뒤에 실린다(shared/constants.ts의 SWEEP_*).
  | { type: 'sweep'; team: SideId; bonus: Record<Animal, number>; cards: StackedCard[] }
  | { type: 'skillPassed'; team: SideId; auto: boolean } // "아무것도 하지 않음"을 선택(auto=true면 고를 수 있는 행동이 없어 화면에 알리지 않고 자동 처리)
  | { type: 'festival' } // FESTIVAL_TURN 도달 — 이때부터 도토리 축제 랜덤 뽑기가 발동한다
  // reason: 'forfeit'은 엔진이 만들지 않는다 — 항복·나가기는 방(Room)에서 일어나는 일이라
  // Room.forfeit이 이 이벤트를 직접 만들어 보낸다(엔진은 두 팀이 끝까지 두는 경우만 안다).
  // 개인전의 reason 'ranked'는 "순위가 정해지지 않은 사람이 1명 이하가 됐다"는 뜻이다.
  | { type: 'gameEnd'; winner: SideId | 'draw'; reason: 'knockout' | 'turnLimit' | 'forfeit' | 'ranked' }
  // 개인전 — 한 사람의 순위가 정해졌다(승리선 도달·체력 0·항복·마지막 한 명).
  | { type: 'ranked'; team: SideId; rank: number; reason: FinishReason }
  // 강화전 팀전 — 한 사람이 목표 체력을 채우거나(reach) 쓰러져(down) 팀 게이지가 움직였다. 그 사람은 체력이 시작값으로 돌아가고 rest번 쉰다
  | { type: 'squadGauge'; squad: SquadId; side: SideId; reason: 'reach' | 'down'; gauge: number; rest: number; by?: SideId; guarded?: true; hpAfter: Record<SideId, number>; status?: EnhanceStatus }
  // 채운 사람(by)의 덤 — 쉬던 팀원들의 남은 휴식이 줄었다
  | { type: 'restReduced'; by: SideId; changes: Array<{ side: SideId; rest: number }> }
  // 쉬는 사람의 차례가 와서 건너뛰었다(rest = 남은 휴식)
  | { type: 'restSkipped'; side: SideId; rest: number }
  // 팀전 전용 카드로 차례 순서가 바뀌었다(바퀴가 시작될 때)
  | { type: 'orderChanged'; turnOrder: SideId[] }
  | { type: 'squadFinished'; squad: SquadId; rank: number; reason: 'full' | 'wiped' | 'forfeit' | 'last' }
  | { type: 'timeout'; place: Place }
  | { type: 'timeoutChoice'; animal: Animal | null }; // 행동 선택 제한시간 초과 — null이면 고를 행동이 없어 자동 패스
