import type { GameSettings } from './types';

// 동물별 레벨 임계값 — level = floor(exp / threshold)
export const THRESHOLDS = { sheep: 10, rabbit: 10, mermaid: 20, tiger: 20 } as const;

// 체력(=점수) 규칙 — 시작 체력은 목표 점수(GameSettings.targetScore) 그 자체이고,
// 그 두 배(=시작 체력 + 목표 점수)에 닿으면 즉시 승리, 0 이하면 즉시 패배다.
// 아래 INITIAL_HP/WIN_HP는 "기본 규칙(targetScore=DEFAULT_TARGET_SCORE)일 때의 값"을
// 나타내는 참고용 상수일 뿐, 실제 게임 로직은 항상 state.settings.targetScore로 계산한다
// (server/engine/turnManager.ts의 winHpOf, initGame 참조).
export const INITIAL_HP = 10;
export const WIN_HP = 20;
export const LOSE_HP = 0;

// 축제 시작 턴(기본값) — 방장이 방 생성 시 바꿀 수 있다(GameSettings.festivalTurn) —
// "축제가 시작되는 첫 턴"이라 turn >= festivalTurn으로 판정한다.
export const FESTIVAL_TURN = 6;

// 축제가 열리면 실용신양과 동일한 방식(무작위 장소에서 카드 뽑기)의 "도토리 뽑기"가
// festivalDrawCount(n)회 발동한다. 이후 festivalDrawIncreaseInterval(k)턴마다
// 발동 횟수가 n×1 → n×2 → n×3 ... 처럼 등차수열로 늘어난다(server/engine/turnManager.ts 참조).
export const DEFAULT_FESTIVAL_DRAW_COUNT = 1;
export const DEFAULT_FESTIVAL_DRAW_INCREASE_INTERVAL = 2;

// 방장이 방 생성 시 정할 수 있는 게임 규칙의 기본값 — GameSettings 참조.
// firstTeam 기본값은 'A' — 이 설정이 생기기 전부터 항상 A팀이 먼저 시작했던 기존 동작을
// 그대로 유지한다(방장이 명시적으로 바꿔야만 B/무작위로 바뀐다).
export const DEFAULT_FIRST_TEAM: 'A' | 'B' | 'random' = 'A';
// targetScore(목표 점수) — 시작 체력이자 승리에 필요한 격차(시작 체력 = targetScore,
// winHp = targetScore × 2). 기본값 10이면 체력 10에서 시작해 20 이상이면 즉시 승리.
export const DEFAULT_TARGET_SCORE = 7;
export const DEFAULT_FESTIVAL_TURN = FESTIVAL_TURN;
export const DEFAULT_DRAW_TIME_SEC = 30;
export const DEFAULT_ACTION_TIME_SEC = 15;
export const DEFAULT_NO_ACTION_TIME_SEC = 3;
// 게임 중 메뉴(⏸)의 일시정지 제한 — 팀마다 3회, 한 번에 최대 5분.
// 횟수는 **요청하는 순간** 깎인다(상대가 고르는 20초 동안에도 판이 멈춰 있으므로,
// 수락 여부와 무관하게 그 요청 자체가 판을 멈춘 것이다 — server/room.ts 참고).
export const DEFAULT_PAUSE_MAX_COUNT = 3;
export const DEFAULT_PAUSE_MAX_MIN = 5;

// 방 생성 화면에서 입력값을 이 범위로 잘라낸다(서버도 방어적으로 다시 clamp한다).
export const SETTINGS_LIMITS = {
  // 저장값은 시작 체력(화면에 보이는 목표 점수 = 승리선은 ×2 — 최대 10만, 2026-11-17 요청)
  targetScore: { min: 1, max: 50000 },
  // MAX_TURN(20)보다 크게 입력해도 막지 않는다 — 그런 값은 engine/turnManager.ts가
  // 내부적으로 MAX_TURN으로 취급해(암묵적으로 clamp) 마지막 턴에 축제가 열리게 한다.
  festivalTurn: { min: 1, max: 999 },
  festivalDrawCount: { min: 1, max: 20 },
  festivalDrawIncreaseInterval: { min: 1, max: 999 },
  drawTimeSec: { min: 5, max: 120 },
  actionTimeSec: { min: 5, max: 60 },
  noActionTimeSec: { min: 2, max: 30 },
  // 0이면 그 방에서는 일시정지를 아예 쓸 수 없다(항복·나가기는 그대로 남는다).
  pauseMaxCount: { min: 0, max: 10 },
  pauseMaxMin: { min: 1, max: 30 },
  // 카드 강화 판의 기술 수 증가 — 몇 턴마다 · 최대 몇 장(기술 카드가 넷이라 4장이 끝이다). 주기 0 = 처음부터 최대 장수(2026-11-28)
  skillGrowthTurns: { min: 0, max: 999 },
  skillGrowthMax: { min: 2, max: 4 },
  // 카드 강화 판의 장소 장수 증가 — 이 턴마다 +1장(0 = 끔)
  drawGrowthTurns: { min: 0, max: 999 },
  // 카드 강화 판의 승격 전 획득 경험치 배율
  expGainMult: { min: 1, max: 10 },
} as const;

/** 항목별 입력 범위 — 판에 따라 범위를 바꿔 넘길 때 쓴다(카드 강화 판은 목표 점수 상한이 2500이다 — shared/enhance.ts ENHANCE_SETTINGS_LIMITS). */
export type SettingsLimits = { readonly [K in keyof typeof SETTINGS_LIMITS]: { readonly min: number; readonly max: number } };

export const DEFAULT_SETTINGS: GameSettings = {
  firstTeam: DEFAULT_FIRST_TEAM,
  targetScore: DEFAULT_TARGET_SCORE,
  festivalTurn: DEFAULT_FESTIVAL_TURN,
  festivalDrawCount: DEFAULT_FESTIVAL_DRAW_COUNT,
  festivalDrawIncreaseInterval: DEFAULT_FESTIVAL_DRAW_INCREASE_INTERVAL,
  drawTimeSec: DEFAULT_DRAW_TIME_SEC,
  actionTimeSec: DEFAULT_ACTION_TIME_SEC,
  noActionTimeSec: DEFAULT_NO_ACTION_TIME_SEC,
  pauseMaxCount: DEFAULT_PAUSE_MAX_COUNT,
  pauseMaxMin: DEFAULT_PAUSE_MAX_MIN,
  // 카드 강화 판의 기술 수 증가 기본값 — 15턴마다 +1장, 최대 3장(2026-10-29 규칙 그대로). 일반 판은 읽지 않는다.
  skillGrowth: true,
  skillGrowthTurns: 15,
  skillGrowthMax: 3,
  drawGrowthTurns: 0,
  expGainMult: 2,
  secondComp: 'off',
  winMode: 'normal',
  squadOrder: 'team',
};

/** 방장 입력값을 SETTINGS_LIMITS 범위로 잘라내고, 정수가 아니면 반올림한다. */
export function clampSettings(
  input: Partial<typeof DEFAULT_SETTINGS> | undefined,
  limits: SettingsLimits = SETTINGS_LIMITS,
): typeof DEFAULT_SETTINGS {
  const merged = { ...DEFAULT_SETTINGS, ...input };
  const clamp = (key: keyof typeof SETTINGS_LIMITS) => {
    const { min, max } = limits[key];
    const v = Math.round(Number(merged[key]));
    return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : DEFAULT_SETTINGS[key];
  };
  const firstTeam =
    merged.firstTeam === 'A' || merged.firstTeam === 'B' || merged.firstTeam === 'random'
      ? merged.firstTeam
      : DEFAULT_SETTINGS.firstTeam;
  return {
    firstTeam,
    targetScore: clamp('targetScore'),
    festivalTurn: clamp('festivalTurn'),
    festivalDrawCount: clamp('festivalDrawCount'),
    festivalDrawIncreaseInterval: clamp('festivalDrawIncreaseInterval'),
    drawTimeSec: clamp('drawTimeSec'),
    actionTimeSec: clamp('actionTimeSec'),
    noActionTimeSec: clamp('noActionTimeSec'),
    pauseMaxCount: clamp('pauseMaxCount'),
    pauseMaxMin: clamp('pauseMaxMin'),
    skillGrowth: typeof merged.skillGrowth === 'boolean' ? merged.skillGrowth : DEFAULT_SETTINGS.skillGrowth,
    skillGrowthTurns: clamp('skillGrowthTurns'),
    skillGrowthMax: clamp('skillGrowthMax'),
    drawGrowthTurns: clamp('drawGrowthTurns'),
    expGainMult: clamp('expGainMult'),
    secondComp: (['off', 'weak', 'strong'] as const).includes(merged.secondComp) ? merged.secondComp : DEFAULT_SETTINGS.secondComp,
    winMode: (['normal', 'annihilate', 'recovery'] as const).includes(merged.winMode) ? merged.winMode : DEFAULT_SETTINGS.winMode,
    squadOrder: merged.squadOrder === 'individual' ? 'individual' : 'team',
  };
}

export const MAX_TURN = 20;
export const TURN_TIME_SEC = 30;

/** festivalDrawInfoAt의 결과 — "이번 턴 몇 회, 그리고 언제 몇 회로 올라가는지". */
export interface FestivalDrawInfo {
  /** 그 턴에 예약되는 도토리 뽑기 횟수(n × 단계). 축제 시작 전이면 0. */
  count: number;
  /** 다음 강화까지 남은 턴 수. MAX_TURN 안에서 강화될 일이 없으면 null. */
  turnsToNextStage: number | null;
  /** 강화된 뒤의 뽑기 횟수. turnsToNextStage가 null이면 같이 null. */
  nextCount: number | null;
}

/**
 * 어떤 턴에 예약되는 도토리 축제 랜덤 뽑기 정보 — 서버의 예약 계산(engine/turnManager.ts)과
 * 클라이언트 헤더 안내가 반드시 같은 식을 쓰도록 여기 한 곳에 모아둔다.
 *
 * 단계는 festivalTurn부터 k(festivalDrawIncreaseInterval)턴마다 한 칸씩 올라가고,
 * 그 턴의 횟수는 n(festivalDrawCount) × 단계다. k가 크거나 이미 막판이라 다음 단계 턴이
 * MAX_TURN을 넘으면 "강화될 일이 없다"는 뜻이므로 예고값을 null로 돌려준다.
 */
export function festivalDrawInfoAt(turn: number, settings: GameSettings, maxTurn: number = MAX_TURN): FestivalDrawInfo {
  const { festivalDrawCount, festivalDrawIncreaseInterval } = settings;
  // MAX_TURN을 넘는 festivalTurn은 advanceTurn과 동일하게 MAX_TURN 그 자체로 취급한다
  // (그렇지 않으면 축제가 열렸는데도 매번 0회로 잘못 계산될 수 있다).
  // maxTurn — 그 판의 턴 상한(shared/sides.ts의 maxTurnOf).
  const festivalTurn = Math.min(settings.festivalTurn, maxTurn);
  if (turn < festivalTurn) return { count: 0, turnsToNextStage: null, nextCount: null };

  const stage = Math.floor((turn - festivalTurn) / festivalDrawIncreaseInterval) + 1;
  const nextStageTurn = festivalTurn + stage * festivalDrawIncreaseInterval;
  const reachable = nextStageTurn <= maxTurn;
  return {
    count: festivalDrawCount * stage,
    turnsToNextStage: reachable ? nextStageTurn - turn : null,
    nextCount: reachable ? festivalDrawCount * (stage + 1) : null,
  };
}

// 실용신양 스킬로 예약된 추가 뽑기 1회 소모당 상한 (무한루프/과도한 뽑기 방지)
export const SHEEP_SAFETY_CAP = 40;

// ─── 뽑기 연출 간격 — 화면(client/lib/drawTiming.ts → useAnimationQueue)과 서버의 연출 유예(room.ts settleGraceMs)가 같은 값을 쓴다 ───
// ⚠️ 서버가 연출 길이를 짧게 잡으면 컴퓨터의 다음 수가 연출 도중에 도착하고, 화면은 그 갱신을 받는 순간 진행 중이던 연출을
//    걷어내고 서버 상태로 맞춘다 — 뽑기 도중에 판이 "초기화"되는 것처럼 보인다(2026-10-29, 예약 100장).
/**
 * 카드 강화 판의 뽑기 연출 빠르기 — 1이면 일반 판과 같고 0.5면 걸리는 시간이 절반이다(2026-12-03 요청 — 장수가 많을수록 너무 오래 걸렸다).
 * 슬롯 · 울 볼 · 장 간격 · 큰 카드의 쿵(enhanceSlamMs)이 모두 이 값을 따른다. 화면과 서버의 연출 유예가 함께 바뀌므로 빠르기는 여기만 고친다.
 */
export const ENHANCE_DRAW_PACE = 0.5;
export interface DrawTiming {
  /** 동물 · 숫자가 빠르게 순환하는 시간 */
  spin: number;
  /** 확정된 값을 잠깐 보여 주는 시간 */
  hold: number;
  /** 스택으로 날아가는 시간 */
  fly: number;
  /** 위 셋의 합 */
  slot: number;
  /** 예약 뽑기의 울 볼이 장소까지 굴러가는 시간 */
  ball: number;
  /** 카드가 줄에 나타나는 순간 — 슬롯이 끝나기 이만큼 전 */
  appearLead: number;
  /** 슬롯이 뜨고 카드 소리가 나기까지 */
  soundAt: number;
  /** 장소 한 번에 여러 장이 나올 때 다음 장까지의 간격(카드 강화 판만 쓴다) */
  placeStep: number;
}
function makeDrawTiming(pace: number): DrawTiming {
  const ms = (v: number) => Math.round(v * pace);
  const [spin, hold, fly] = [ms(650), ms(320), ms(380)];
  return { spin, hold, fly, slot: spin + hold + fly, ball: ms(500), appearLead: ms(120), soundAt: ms(300), placeStep: ms(220) };
}
const DRAW_TIMING = { normal: makeDrawTiming(1), enhance: makeDrawTiming(ENHANCE_DRAW_PACE) };
/** 카드 한 장이 나오는 연출의 시간표 — 화면(useAnimationQueue · 슬롯 · 울 볼)과 서버(settleTiming)가 같은 것을 쓴다 */
export function drawTiming(enhance: boolean): DrawTiming {
  return enhance ? DRAW_TIMING.enhance : DRAW_TIMING.normal;
}
/** 예약 뽑기(실용신양·도토리 축제) 연쇄에서 다음 장이 시작되기까지의 간격 */
export const ROLL_DRAW_STEP_MS = 300;
// 예약 뽑기 롤 하나(실용신양·도토리 축제)는 **마지막 장이 자리에 앉기까지 5초 안에** 끝난다(2026-10-30 요청 — 전에는 장 간격만 12초로
// 묶어 마지막 장의 연출까지 14초 가까이 걸렸다). 장이 적으면 0.3초 간격 그대로이고, 많을수록 간격을 좁혀 한꺼번에 쏟아낸다.
// 마지막 장의 꼬리(울 볼 0.5초 + 슬롯 1.35초 — 위 drawTiming의 ball · slot)를 빼고 남은 시간에 간격을 나눠 담는다.
const ROLL_TOTAL_MAX_MS = 5000;
const ROLL_LAST_CARD_MS = 500 + 1350;
// 이보다 좁히지 않는다(약 390장까지 5초 안) — 더 좁히면 한 프레임(16ms)에 여러 장이 겹쳐 나와 화면이 따라가지 못한다
export const ROLL_DRAW_STEP_MIN_MS = 8;
/** 예약 뽑기 롤(총 total장)에서 다음 장까지의 간격 — 카드 강화 판은 ENHANCE_DRAW_PACE만큼 좁다 */
export function rollDrawStep(total: number, enhance = false): number {
  const fit = total <= 1 ? ROLL_DRAW_STEP_MS : Math.floor((ROLL_TOTAL_MAX_MS - ROLL_LAST_CARD_MS) / (total - 1));
  const step = Math.min(ROLL_DRAW_STEP_MS, fit);
  return Math.max(ROLL_DRAW_STEP_MIN_MS, enhance ? Math.round(step * ENHANCE_DRAW_PACE) : step);
}

// ─── 시작 공유 카드 ───────────────────────────────────────────────────────────
// 빈 보드에서 시작하면 선 플레이어는 무엇을 뽑아도 짝을 만들 수 없고(스택이 비어 있으니),
// 그 짝은 바로 다음 차례인 상대가 가져간다 — 선 플레이어에게 구조적으로 불리한 구조다.
// 이를 없애기 위해 게임 시작 시 어느 팀 것도 아닌 "공유 카드"를 중앙에 미리 깔아둔다.
// 두 장은 반드시 서로 다른 동물이라(같은 동물이면 그 자리에서 짝이 되어버린다) 시작
// 시점에는 어떤 스택도 정산되지 않는다.
export const OPENING_SHARED_CARD_COUNT = 2;
// 공유 카드의 숫자 범위 — 장소별 뽑기(5~10 / 10~15)의 한가운데를 걸쳐, 어느 쪽으로도
// 지나치게 유리하거나 불리하지 않은 값만 나오게 한다.
export const OPENING_SHARED_CARD_NUM_MIN = 7;
export const OPENING_SHARED_CARD_NUM_MAX = 13;

// ─── 싹쓸이 ──────────────────────────────────────────────────────────────────
// 자기 차례의 정산으로 필드의 카드가 한 장도 남지 않으면(모든 동물의 카드가 짝이 되어 가져왔다) 싹쓸이다(2026-10-30 요청).
// 네 동물 각각에 보너스 경험치를 무작위로(양 끝 포함) 더하고, 빈 필드에 서로 다른 동물 카드 SWEEP_REFILL_COUNT장을 새로 깐다
// (짝이 되면 안 되므로 한 동물에 한 장씩 — 시작 공유 카드와 같은 방식·같은 숫자 범위, 카드 강화 판은 1). server/engine/drawCard.ts.
export const SWEEP_BONUS_EXP: Record<'sheep' | 'rabbit' | 'mermaid' | 'tiger', readonly [number, number]> = {
  sheep: [1, 5],
  rabbit: [1, 5],
  mermaid: [5, 10],
  tiger: [5, 10],
};
export const SWEEP_REFILL_COUNT = 3;

export const ANIMALS = ['sheep', 'rabbit', 'mermaid', 'tiger'] as const;

// 팀 이름 최대 글자 수 — 게임 화면 팀 패널이 감당할 수 있는 길이(서버도 이 값으로 자른다).
export const TEAM_NAME_MAX_LEN = 12;
// 닉네임 최대 글자 수 — 입력창(maxLength)과 서버 정리(normalizeNickname)가 같은 값을 쓴다.
export const NICKNAME_MAX_LEN = 12;

// ─── 대기실 채팅 ─────────────────────────────────────────────────────────────
// 한 메시지 최대 길이 — 넘치면 서버가 잘라서 브로드캐스트한다.
export const CHAT_MAX_LEN = 200;
// 방이 보관하는 최근 메시지 수(링 버퍼) — 나중에 들어온 사람이 받는 대화 기록의 길이이자,
// 방 하나가 붙들고 있는 메모리의 상한이다.
export const CHAT_HISTORY_MAX = 50;
// 같은 사람의 연속 전송 최소 간격(ms) — 클라이언트가 먼저 억제하고, 서버는 안전망으로
// 이 간격 안에 도착한 메시지를 조용히 버린다.
export const CHAT_MIN_INTERVAL_MS = 400;

// 방을 만들 때 팀 이름을 정하지 않으면 `shared/names.ts`의 randomTeamName이 상대 팀과
// 겹치지 않는 이름을 무작위로 배정한다(닉네임 무작위 생성도 같은 파일에 있다).

// 실용신양 스킬로 예약된 추가 뽑기 1회당 턴 제한시간 연장(초) — 30초 + 10×n
// 멀티 플레이에서 일시정지를 요청했을 때, 상대가 수락/거절을 고르는 제한시간(초).
// 이 시간 안에 아무도 답하지 않으면 거절과 똑같이 처리되어 게임이 그대로 이어진다 —
// 응답이 없다고 게임이 멈춰 버리면, 대답할 사람이 자리를 비운 것만으로 판이 끝난다.
// 묻는 동안에도 판은 이미 멈춰 있다(2026-09-21 — 고르는 사이 시간초과로 턴을 잃지 않게). 요청을 되풀이해 판을
// 얼리지 못하도록 횟수는 요청하는 순간 깎는다. 자동 재개 시계(pauseMaxMin)는 수락된 뒤부터 센다.
export const PAUSE_REQUEST_TIMEOUT_SEC = 20;
// 개인전의 투표(일시정지 요청 · 다른 사람의 다시 시작 요청) — 판에 남은 사람 **전원**이 이 시간 안에 수락해야 한다(2026-10-30).
// 일시정지 요청은 묻는 동안 판을 멈추되 일시정지 시간(pauseMaxMin)에서 빼고, 다시 시작 요청은 이미 멈춘 시간 안에서 센다.
export const INDIVIDUAL_PAUSE_VOTE_SEC = 30;
// 강화전 팀전의 항복 투표 — 이 시간 안에 답하지 않으면 반대다
export const SURRENDER_VOTE_SEC = 30;

export const SHEEP_EXTRA_TIME_PER_DRAW_SEC = 10;
// 배율이 실린 예약 뽑기가 턴 제한시간을 무한정 늘리지 않도록, 시간 연장 계산에는
// 이 값까지만 반영한다(실제 뽑기 횟수 자체는 SHEEP_SAFETY_CAP까지 그대로 진행된다).
export const SHEEP_TIMER_EXTRA_DRAW_CAP = 6;

// ─── 개인전(순위전) ───────────────────────────────────────────────────────────
// 설계 전문은 저장소 루트의 INDIVIDUAL_MODE_ROADMAP.md.
export const INDIVIDUAL_MAX_PLAYERS = 8;
export const INDIVIDUAL_MIN_PLAYERS = 2;
// 시작 인원이 이 수 이상이면 한 차례에 기술을 2장 쓴다(미만이면 1장). 시작할 때 한 번 정한다.
export const INDIVIDUAL_TWO_SKILLS_FROM = 5;

// 플레이어 색 12가지 — 대기실에서 사람마다 하나씩 고르고(중복 불가), 게임 화면에서는 그 사람의
// 표지(체력바·닉네임 칩·차례 빛)가 된다. 크림 베이지 바탕 위에서 서로 구분되는지 눈으로 보고
// 정한 값이다. ⚠️ 색만으로 사람을 구분하게 두지 말 것 — 색 옆에는 언제나 닉네임을 함께 쓴다.
export const PLAYER_COLORS = [
  { id: 'red',    hex: '#E5484D' }, { id: 'orange', hex: '#F76B15' },
  { id: 'yellow', hex: '#F5C400' }, { id: 'lime',   hex: '#7CC242' },
  { id: 'green',  hex: '#2E9E5B' }, { id: 'teal',   hex: '#12A594' },
  { id: 'cyan',   hex: '#1EA7E1' }, { id: 'blue',   hex: '#3E63DD' },
  { id: 'indigo', hex: '#6E56CF' }, { id: 'purple', hex: '#AB4ABA' },
  { id: 'pink',   hex: '#E93D82' }, { id: 'slate',  hex: '#5B6B7A' },
] as const;
export type PlayerColorId = (typeof PLAYER_COLORS)[number]['id'];

/** 색 id → 16진 색. 모르는 id가 오면 slate. */
export function playerColorHex(id: PlayerColorId | undefined | null): string {
  return PLAYER_COLORS.find(c => c.id === id)?.hex ?? PLAYER_COLORS[PLAYER_COLORS.length - 1].hex;
}
