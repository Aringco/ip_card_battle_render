'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Animal, ClientGameEvent, ClientGameState, EnhanceStatus, FinishReason, Place, SquadId, StackedCard, SideId, TeamState } from 'shared';
import {
  ATTACK_FOCUS_LINGER_MS, COLLECT_FLING_DUR, COLLECT_GROUP_GAP, EFFECT_DUR, EMPTY_GAP, FESTIVAL_DUR, FESTIVAL_START_INFO_DUR, RANK_BANNER_DUR,
  SHAKE_CHECK_DUR, SQUADS, SQUAD_GAUGE_DUR, SQUAD_REST_DUR, SWEEP_BANNER_DUR, SWEEP_CARD_STEP, SWEEP_TAIL, TICK_DUR, TIGER_HIT_DUR, TIGER_RECOIL_DUR,
} from 'shared';
import { ANIMALS, ORDER_ROULETTE_MS, FINISHER_BURST_MS, FINISHER_GATHER_MS, cloneEnhanceStatus, finisherLeadMs, finisherTargets, losesAtZero, planDraws } from 'shared';
import { ANIMAL_INFO } from '@/lib/animals';
import { SKILL_TITLE } from '@/lib/skillInfo';
import { pickSfx, playRandomSound, playRandomSoundSequence, playSfxSrc, playSoundClip } from '@/lib/sounds';
import type { SfxName } from '@/lib/assetManifest';
import type { DrawTiming } from '@/lib/drawTiming';
import { clearGameTimeout, gameTimeout } from '@/lib/gameClock';

type DeltaKey = `${SideId}:${Animal}`;
const deltaKeyOf = (t: SideId, a: Animal): DeltaKey => `${t}:${a}`;

// 해설판/자막에 쓰는 행동 발동 문구 — 동물이 아니라 그 동물이 상징하는 권리에 맞게 고른다
// ("토끼 지식재산의 힘!"처럼 아무 동물에나 같은 문구가 붙던 것을 동물별 전용 문구로 교체).
// "스킬"이라는 단어는 쓰지 않는다(사용자 요청 — "행동"으로 대체).
const ACTION_PHRASES: Record<Animal, string[]> = {
  sheep: ['빠르게 적용하는 실용신안의 힘!'],
  rabbit: ['영향력 개시', '상표의 힘!'],
  mermaid: ['보기좋은 떡이 먹기도 좋다', '디자인의 힘!'],
  tiger: ['특허권의 독점력!'],
};

export interface FloatingTextItem {
  id: number;
  text: string;
  team: SideId;
  type: 'bonus' | 'penalty';
  animal?: Animal;
}

export interface SheepCombo {
  id: number;
  place: Place; // 예약된 추가 뽑기로 카드가 뽑힌 장소
  combo: number; // 1부터 시작하는 콤보 번호
}

export interface MainCombo {
  id: number;
  combo: number; // 이번 연쇄의 최종 콤보 수
}

export interface SheepLoaded {
  id: number;
  team: SideId;
  count: number; // 이번 액션에서 소모되는 예약된 추가 뽑기 수
}

export interface SheepProgress {
  team: SideId;
  current: number; // 지금까지 소모한 예약 뽑기 수
  total: number;   // 이번에 소모해야 할 전체 예약 뽑기 수
}

export interface FestivalProgress {
  team: SideId;
  current: number; // 지금까지 소모한 도토리 축제 예약 뽑기 수
  total: number;   // 이번에 소모해야 할 전체 도토리 축제 예약 뽑기 수
  // 카드 강화 판 — 축제는 따로 뽑지 않고 누른 장소의 장수를 넓힌다(×N). 그때 current/total은 그 장소에서 나온 장수다.
  multiplier?: number;
}

/** 카드 강화의 배수 카드(×5 이상) — 화면 가운데로 커지며 떠올랐다가 제자리에 쿵 떨어진다(BigCardSlamLayer) */
export interface BigSlamItem {
  id: number;
  cardId: number;
  animal: Animal;
  num: number;
  place: Place;
  dur: number;  // 전체 길이(ms)
  land: number; // 제자리에 닿는 시각(ms, 시작부터)
}

export interface RabbitFlight {
  id: number;
  team: SideId; // 이 팀 체력 쪽으로 토끼떼(RabbitFlightLayer가 고정 개수로 그린다)가 달려간다
}

export interface RabbitPressure {
  sourceTeam: SideId; // 토끼가 불어난 팀
  targetTeam: SideId; // 압박을 느껴야 할 상대 팀
}

export interface CaptionItem {
  id: number;
  text: string;
  tier: 'pair' | 'effect'; // 페어 성사 / 행동 발동
  placeKey?: Place;
  stackAnimal?: Animal; // pair인데 앵커링할 카드를 못 찾았을 때의 대체 앵커(그 동물 스택 전체)
  anchorCardId?: number; // pair는 짝을 이룬 카드 중 가장 마지막(가장 오른쪽) 카드 바로 위에 앵커링
  team?: SideId; // effect 자막 색상(우리팀 초록 / 상대팀 빨강 / 중립 금색) 판정용
}

export interface PlayerEmoticon {
  id: number;
  team: SideId;
  playerIndex: number; // 팀 내 이 플레이어의 인덱스 (프로필 목록 앵커용)
  src: string;          // 그림 경로 — 연출 표정은 /emoticon/default/…, 감정표현은 shared/emotes.ts의 src
  // 화면상의 자리(몇 칸 아래인지)는 여기 담지 않는다 — 같은 앵커에 뜬 것들이 큐처럼
  // 위로 당겨져야 해서, PlayerEmoticonLayer가 매 렌더마다 목록 순서로 다시 센다.
  persist?: boolean;    // 게임 종료 좌절 연출 — 저절로 사라지지 않고 종료 화면으로 넘어갈 때까지 그대로 남는다
  emote?: boolean;      // 플레이어가 고른 감정표현(개인전) — 더 오래 떠 있고 그림이 좌우로 흔들린다
}

export interface PlaceFocusItem {
  id: number;
  place: Place;
}

export interface DrawSlotItem {
  id: number;
  place: Place;
  animal: Animal;
  num: number;
  timing: DrawTiming; // 카드 강화 판은 많이 뽑을수록 짧다(shared planDraws)
}

export interface WoolBallItem {
  id: number;
  team: SideId;
  place: Place;
  dur: number; // 장소까지 굴러가는 시간(ms)
}

export interface AcornBallItem {
  id: number;
  team: SideId;
  place: Place; // 도토리 축제 랜덤 뽑기 — 실용신양(WoolBallItem)과 동일하게 그 팀 프로필에서 장소로 날아간다
}

export interface FestivalLoaded {
  id: number;
  count: number; // 도토리 축제 랜덤 뽑기가 이번에 몇 회 발동했는지
}

export interface FestivalStartInfo {
  id: number;
  drawCount: number;       // settings.festivalDrawCount(n) — 이 방의 실제 설정값
  increaseInterval: number; // settings.festivalDrawIncreaseInterval(k)
  enhance?: boolean;        // 카드 강화 판 — 축제가 "누른 장소의 장수 ×(1 + n)"이다(문구가 다르다)
}

export interface ShakingPile {
  id: number;
  animal: Animal; // 짝이 맞아 정산되기 직전, 그 동물 스택 전체가 "확인하듯" 흔들리는 연출
}

export interface HpPulse {
  id: number;
  direction: 'gain' | 'loss';
}

// client/public/emoticon/default/{animal}_{mood}.png — burn/cry/focus/happy/stone 다섯 종이 있다.
function emoticonFile(animal: Animal, mood: 'happy' | 'cry' | 'stone'): string {
  return `/emoticon/default/${animal}_${mood}.png`;
}

// 결정타를 맞은 팀이 짓는 표정 — 네 동물 각각 이 둘 중 하나를 무작위로 고른다.
const DESPAIR_MOODS = ['cry', 'stone'] as const;
function randomDespairMood(): (typeof DESPAIR_MOODS)[number] {
  return DESPAIR_MOODS[Math.floor(Math.random() * DESPAIR_MOODS.length)];
}

/** 편 하나의 화면상 "다음 행동 배율 · 다음 턴 추가 뽑기"(useAnimationQueue의 displayedTeamPatch) */
export interface DisplayedTeamPatch {
  pendingMultiplier: number;
  pendingExtraDraws: number;
}

/** 싹쓸이 — 필드가 빈 순간의 알림(SweepBanner). bonus는 네 동물에 더한 보너스 경험치 */
export interface SweepBannerInfo {
  id: number;
  team: SideId;
  bonus: Record<Animal, number>;
}

/** 카드 강화 — 지속 효과가 한 번 든 순간(TeamTotalPanel이 id가 바뀔 때마다 파티클을 다시 터뜨린다) */
export interface DotPulse {
  id: number;
  kind: 'bleed' | 'regen';
}

/**
 * 특허랑이가 닿는 순간(TIGER_HIT_DUR). guard — 대상의 보호막이 막았다(block — 남았다 · break — 깨졌다, 없으면 null).
 * hurt — 체력이 실제로 깎였다. 가장자리 빛은 보호막이 막고 체력이 그대로면 흰색, 아니면 붉은색이다(2026-12-05 요청)
 */
export interface TigerSlash {
  onTeam: SideId;
  guard: 'block' | 'break' | null;
  hurt: boolean;
}
/** 회복(heal) · 보호막 생김(shield) 연출 하나 — 길이는 GUARD_FX_DUR */
export interface GuardFx {
  id: number;
  side: SideId;
  kind: 'heal' | 'shield';
}
/** 회복은 효과 연출(EFFECT_DUR 1200) 안에 끝나고, 보호막은 회복이 함께면 그 뒤 GUARD_SHIELD_AFTER에 떠도 그 안에 끝난다. 지속 회복 틱(TICK_DUR 1000) 안에도 들어간다 */
export const GUARD_FX_DUR: Record<GuardFx['kind'], number> = { heal: 1150, shield: 820 };
const GUARD_SHIELD_AFTER = 330;

export interface AnimationState {
  screenShakeLevel: number; // 0 = none
  leafParticleCount: number;
  floatingTexts: FloatingTextItem[];
  sheepCombos: SheepCombo[];
  mainCombo: MainCombo | null;
  sheepLoaded: SheepLoaded | null;
  sheepProgress: SheepProgress | null; // 예약된 추가 뽑기가 지금 몇 번째까지 소모됐는지
  festivalProgress: FestivalProgress | null; // 도토리 축제 예약 뽑기가 지금 몇 번째까지 소모됐는지
  rabbitFlights: RabbitFlight[];
  rabbitPressure: RabbitPressure | null;
  tigerSlash: TigerSlash | null;
  tigerRecoil: { attackerTeam: SideId } | null;
  /** 상표토끼의 회복 · 보호막이 생기는 순간(2026-12-05 요청 — GuardFxLayer · CardFx). 나는 화면, 다른 사람은 그 사람의 정보 카드 */
  guardFx: GuardFx[];
  /**
   * 지금 공격당하는 사람(개인전 3명+ — 특허랑이가 노린 상대, 2026-11-30 요청). 공격이 시작될 때부터 맞은 뒤 체력이 깎이는 것까지(ATTACK_FOCUS_LINGER_MS) —
   * 판의 오른쪽 칸이 잠깐 그 사람으로 바뀐다(useTopCard의 forced). 서버 연출 유예(settleTiming)도 그만큼 기다린다
   */
  attackFocus: SideId | null;
  mermaidPopup: { team: SideId } | null;
  scoreFlash: ReadonlyMap<string, number>; // "team:animal" → flash id (for CSS re-trigger)
  displayedExp: Record<SideId, Record<Animal, number>>; // 팀 패널에 실제로 보여주는 경험치 — 페어 카드가 팀으로 날아가 도착한 뒤에야 반영된다
  displayedHp: Record<SideId, number>; // 체력 구슬에 보여주는 체력 — 카드 강화의 짝 효과는 그 연출 순간에야 반영된다
  // 기술 효과가 바꾼 "다음 행동 배율 · 다음 턴 추가 뽑기 · (강화) 나눗셈" 중 아직 연출이 재생되지 않은 몫을 되돌린 값 — 가릴 것이 없는 편은 빠진다.
  // 화면은 lib/skills.ts의 withDisplayedTeams로 끼워 넣는다(팀 패널 스티커 · 기술 카드 미리보기).
  displayedTeamPatch: Readonly<Record<SideId, DisplayedTeamPatch>>;
  // 카드 강화의 지속 효과(나눗셈 · 출혈 · 지속 회복)의 연출 전 값 — null이면 서버 값 그대로(체력창 아이콘이 연출 순간에 바뀐다)
  displayedStatus: Readonly<EnhanceStatus> | null;
  // 카드 강화 — 출혈·지속 회복이 방금 한 번 든 편(체력창이 핏방울·십자가를 한 번 크게 터뜨린다)
  dotPulse: ReadonlyMap<SideId, DotPulse>;
  hpPulse: ReadonlyMap<SideId, HpPulse>; // 체력 오브가 지금 상승/감소 연출 중인지
  festivalFlash: boolean; // 축제 진입 순간 보드 전체 섬광
  festivalBurst: boolean; // 축제 진입 순간 보드 여기저기 도토리 폭죽(15발)
  festivalStartInfo: FestivalStartInfo | null; // 축제 진입 순간 "이제부터 K턴마다 N회!" 규칙 안내 배너
  captions: CaptionItem[];
  emoticons: PlayerEmoticon[];
  placeFocusBursts: PlaceFocusItem[];
  drawSlots: DrawSlotItem[];
  bigSlams: BigSlamItem[];
  woolBalls: WoolBallItem[];
  acornBalls: AcornBallItem[]; // 도토리 축제 랜덤 뽑기 — 보드 중앙에서 장소로 날아가는 도토리
  festivalLoaded: FestivalLoaded | null; // "도토리 축제 효과! 랜덤 뽑기 N회!" 예고 배너
  collectingCardIds: ReadonlySet<number>; // 수집되어 날아가는 중이라 아직 화면에 남겨야 하는 카드
  shakingPile: ShakingPile | null; // 정산 직전 "확인" 흔들림이 재생 중인 동물 스택
  newCardId: number | null; // 방금 스택에 추가된 카드 (팝인 강조용)
  stackCards: Record<Animal, StackedCard[]>; // 화면에 실제로 그려야 하는 카드 목록(연출 타이밍 반영, id 오름차순)
  displayedActiveTeam: SideId; // 정산 연출이 끝나야 실제 activeTeam으로 갱신되는 "화면상" 활성 팀
  displayedActivePlayerIndex: number;
  isSettling: boolean; // 이번 액션의 정산 연출이 아직 재생 중인지
  decisiveHit: { winner: SideId } | null; // 체력 즉시 승패를 만든 그 행동 — "결정타!" 강조용
  finisher: { id: number; side: SideId; heal: boolean } | null; // 판을 끝낼 체력 변화 직전 — 그 체력 막대가 커지고 빛이 모였다 터진다(FinisherLayer). heal = 회복으로 끝내는 판(초록 빛)
  orderSpin: boolean; // 강화전 팀전 — 차례 순서 룰렛이 도는 중(순서를 다시 정한 카드)
  rankBanner: RankBanner | null; // 개인전 — 한 사람의 순위가 정해진 순간 "n위 확정!" 알림
  // 개인전 — 이번 액션에서 순위가 정해졌지만 그 "n위 확정!"이 아직 재생되지 않은 편. 화면은 이 편들의 finish(n위 · 탈락)를 가린다
  // (lib/individual.ts의 withDisplayedFinish) — 서버 진실을 그대로 그리면 체력이 0으로 내려가는 연출보다 먼저 "탈락"이 붙었다.
  hiddenFinish: readonly SideId[];
  sweepBanner: SweepBannerInfo | null; // 싹쓸이 — "싹쓸이!" + 보너스 경험치 알림
  displayedSquads: DisplayedSquads | null; // 강화전 팀전 — 팀 게이지 · 휴식의 연출 전 값(null이면 서버 값 그대로)
}

/** 강화전 팀전 — 화면에 보일 팀 게이지와 사람마다 남은 휴식(lib/squads.ts의 withDisplayedSquads가 끼워 넣는다) */
export interface DisplayedSquads {
  gauges: Partial<Record<SquadId, number>>;
  rests: Record<SideId, Pick<TeamState, 'rest' | 'restKind'>>;
}

/** 개인전 — 순위가 정해진 사람과 그 사유(RankedBanner가 그린다). */
export interface RankBanner {
  id: number;
  team: SideId;
  rank: number;
  reason: FinishReason;
  /** 강화전 팀전 — 팀의 순위가 정해졌다(team은 그 팀의 첫 사람) */
  squad?: SquadId;
}

const EMPTY_SCORE_MAP = new Map<string, number>() as ReadonlyMap<string, number>;
const EMPTY_HP_PULSE_MAP = new Map<SideId, HpPulse>() as ReadonlyMap<SideId, HpPulse>;
const EMPTY_ID_SET = new Set<number>() as ReadonlySet<number>;
const EMPTY_DOT_PULSE_MAP = new Map<SideId, DotPulse>() as ReadonlyMap<SideId, DotPulse>;
const EMPTY_SIDES: readonly SideId[] = [];
const SCORE_FLASH_DUR = 500;
const HP_PULSE_DUR = 700;
const SHEEP_COMBO_DUR = 1400;
const SHAKE_PULSE_DUR = 300;
// 화면 흔들림 레벨(GameLayout의 shakeScale이 이 숫자로 진폭을 계산한다) — 두 가지 용도로 쓴다:
// 1) 실용신양/도토리 축제 예약 뽑기 롤에 "처음 진입"하는 순간 한 번(약하게).
// 2) 동물 스택이 쌓일 때마다(뽑기 종류 무관) 그 크기 기준으로(4장↑ 약하게, 6장↑ 강하게).
const SCREEN_SHAKE_WEAK = 1;
const SCREEN_SHAKE_STRONG = 4;
const STACK_SHAKE_WEAK_AT = 4;
const STACK_SHAKE_STRONG_AT = 6;
const MAIN_COMBO_DUR = 1300;
const REACTION_DUR = 700;
const SHEEP_LOADED_DUR = 1100;
const EMOTICON_DUR = 2000;
const MERMAID_POPUP_DUR = 2000;
const RABBIT_FLIGHT_DUR = 1100; // 최대 출발 지연(400ms) + 비행 애니메이션(650ms)보다 여유 있게
const RABBIT_PRESSURE_DUR = 700;
const FESTIVAL_BURST_DUR = 2000;
const DECISIVE_HIT_DUR = 1800;
// 마무리 연출 — 빛이 모이는 동안(화면이 느려진다) · 터진 뒤 여운(shared/finisher.ts — 서버 유예와 같은 값)
export const FINISHER_GATHER_DUR = FINISHER_GATHER_MS;
/** 차오르는 소리 — rise.mp3의 이 구간(초)을 1배속으로(길이는 shared FINISHER_CHARGE_MS와 짝). 소리가 커서(꼭대기 1.0) 조금 줄여 튼다. */
const FINISHER_CHARGE_FROM_SEC = 1;
const FINISHER_CHARGE_TO_SEC = 4;
const FINISHER_CHARGE_VOLUME = 0.8;
export const FINISHER_BURST_DUR = FINISHER_BURST_MS;
// ── 결정타를 맞은 팀의 좌절 연출 ───────────────────────────────────────────
const DESPAIR_LEAD_MS = 300;  // 화면이 흔들린 직후 첫 마리가 뜨기까지
const DESPAIR_STEP_MS = 240;  // 네 마리가 "주루룩" 이어서 뜨는 간격
const DESPAIR_ENTER_MS = 900; // globals.css의 emoticonEnter 길이와 일치해야 한다
// 네 마리가 다 뜬 뒤, 종료 화면으로 넘어가기 전에 그 망연자실한 얼굴을 보여주는 여운.
// 이 이모티콘들은 스스로 사라지지 않으므로(persist), 여기까지 계속 떠 있는다.
const DESPAIR_LINGER_MS = 800;

let floatIdCounter = 0;

/** 팀의 순위 사유 → 순위 알림의 사유(서버 squads.ts의 MEMBER_REASON과 같다) */
const SQUAD_FINISH_REASON = { full: 'win', wiped: 'out', forfeit: 'forfeit', last: 'last' } as const;

/** 강화전 팀전 — squadGauge마다 그 순간 움직인 체력(시작값으로 되돌림 · 그때 든 팀원 회복). 직전 이벤트의 hpAfter와의 차이다 */
function squadHpChanges(events: readonly ClientGameEvent[], before: ClientGameState | null): Map<ClientGameEvent, Array<{ side: SideId; delta: number }>> {
  const out = new Map<ClientGameEvent, Array<{ side: SideId; delta: number }>>();
  let hp: Record<SideId, number> = before ? Object.fromEntries(Object.entries(before.teams).map(([s, t]) => [s, t.hp])) : {};
  for (const ev of events) {
    if (!('hpAfter' in ev) || !ev.hpAfter) continue;
    if (ev.type === 'squadGauge') {
      out.set(ev, Object.entries(ev.hpAfter).map(([side, v]) => ({ side, delta: v - (hp[side] ?? v) })).filter(c => c.delta !== 0));
    }
    hp = ev.hpAfter;
  }
  return out;
}

export function useAnimationQueue(
  lastEvents: ClientGameEvent[],
  gameState: ClientGameState | null,
): AnimationState {
  const [screenShakeLevel, setScreenShakeLevel] = useState(0);
  const [leafParticleCount, setLeafParticleCount] = useState(0);
  const [floatingTexts, setFloatingTexts] = useState<FloatingTextItem[]>([]);
  const [sheepCombos, setSheepCombos] = useState<SheepCombo[]>([]);
  const [mainCombo, setMainCombo] = useState<MainCombo | null>(null);
  const [sheepLoaded, setSheepLoaded] = useState<SheepLoaded | null>(null);
  const [sheepProgress, setSheepProgress] = useState<SheepProgress | null>(null);
  const [festivalProgress, setFestivalProgress] = useState<FestivalProgress | null>(null);
  const [rabbitFlights, setRabbitFlights] = useState<RabbitFlight[]>([]);
  const [rabbitPressure, setRabbitPressure] = useState<RabbitPressure | null>(null);
  const [tigerSlash, setTigerSlash] = useState<TigerSlash | null>(null);
  const [guardFx, setGuardFx] = useState<GuardFx[]>([]);
  const [tigerRecoil, setTigerRecoil] = useState<{ attackerTeam: SideId } | null>(null);
  const [attackFocus, setAttackFocus] = useState<{ side: SideId; id: number } | null>(null);
  const [mermaidPopup, setMermaidPopup] = useState<{ team: SideId } | null>(null);
  const [scoreFlash, setScoreFlash] = useState<ReadonlyMap<string, number>>(EMPTY_SCORE_MAP);
  const [hpPulse, setHpPulse] = useState<ReadonlyMap<SideId, HpPulse>>(EMPTY_HP_PULSE_MAP);
  const [festivalFlash, setFestivalFlash] = useState(false);
  const [festivalBurst, setFestivalBurst] = useState(false);
  const [festivalStartInfo, setFestivalStartInfo] = useState<FestivalStartInfo | null>(null);
  const [captions, setCaptions] = useState<CaptionItem[]>([]);
  const [emoticons, setEmoticons] = useState<PlayerEmoticon[]>([]);
  const [placeFocusBursts, setPlaceFocusBursts] = useState<PlaceFocusItem[]>([]);
  const [drawSlots, setDrawSlots] = useState<DrawSlotItem[]>([]);
  const [bigSlams, setBigSlams] = useState<BigSlamItem[]>([]);
  const [woolBalls, setWoolBalls] = useState<WoolBallItem[]>([]);
  const [acornBalls, setAcornBalls] = useState<AcornBallItem[]>([]);
  const [festivalLoaded, setFestivalLoaded] = useState<FestivalLoaded | null>(null);
  const [collectingCardIds, setCollectingCardIds] = useState<ReadonlySet<number>>(EMPTY_ID_SET);
  const [shakingPile, setShakingPile] = useState<ShakingPile | null>(null);
  const [newCardId, setNewCardId] = useState<number | null>(null);
  const [decisiveHit, setDecisiveHit] = useState<{ winner: SideId } | null>(null);
  const [finisher, setFinisher] = useState<{ id: number; side: SideId; heal: boolean } | null>(null);
  const [orderSpin, setOrderSpin] = useState(false);
  const [rankBanner, setRankBanner] = useState<RankBanner | null>(null);
  const [sweepBanner, setSweepBanner] = useState<SweepBannerInfo | null>(null);
  // 실제 서버 경험치(gameState.teams[t].exp)는 페어가 맞는 즉시 반영되지만, 화면에는 그
  // 페어 카드가 팀 쪽으로 날아가 도착하는 순간에야 숫자가 오르는 게 더 직관적이다.
  //
  // "표시값을 따로 누적해서 매 이벤트마다 +/-로 갱신"하는 방식은 한 번 시도했다가
  // 실전 버그로 이어졌다: 상대(특히 컴퓨터)가 애니메이션 타임라인이 끝나기 전에 다음
  // 액션을 연달아 두면, 매 액션 처음에 이전 타이머를 통째로 취소하는 로직 때문에 아직
  // 반영되지 않은 "+경험치" 예약이 통째로 사라져버렸다. 그 뒤 다른 행동(예: 양을 두 번
  // 씀)으로 경험치를 깎으면, 반영된 적 없는 +를 깎게 되어 표시 경험치가 실제로는 있을 수
  // 없는 음수(-10 등)까지 내려가는 버그가 났다.
  //
  // 그래서 지금은 델타를 누적하지 않는다 — 서버가 보내주는 gameState.exp(항상 정답)에서
  // "아직 도착 연출이 끝나지 않은 페어의 exp만큼" 그때그때 가려서 보여주는 스냅샷 방식을
  // 쓴다. 다음 액션이 도착하면 무조건 먼저 그 가림을 전부 걷어(=최신 진실 그대로 노출)
  // 시작하므로, 타이머가 취소되어도 절대 실제보다 낮아지거나 음수가 될 수 없다.
  const [pendingExpCredit, setPendingExpCredit] = useState<Record<string, number>>({});
  // 카드 강화 — 짝 효과(skillApplied.pair)가 바꾼 체력 중 **아직 연출이 재생되지 않은 몫**(편 → 빼서 보여줄 양).
  // 짝 효과는 뽑기 액션 안에서 일어나 서버 진실(gameState.hp)은 클릭 즉시 바뀌지만, 화면에는 카드가 날아가 정산된 뒤의
  // "페어 효과!" 연출 순간에 바뀌어야 한다 — 경험치 가림(pendingExpCredit)과 같은 이유·같은 방식(렌더 도중 동기 보정)이다.
  // 고른 기술(pair가 아닌 skillApplied)은 예전처럼 가리지 않는다.
  const [pendingHpCredit, setPendingHpCredit] = useState<Record<string, number>>({});
  // 기술 효과(짝 효과 · 고른 기술)가 바꾼 배율·추가 뽑기·나눗셈의 **연출 전 값**(2026-10-29 — "카드 조합 선반영 방지").
  // 서버 진실은 클릭 즉시 바뀌어, 뽑기 연출이 끝나기도 전에 팀 패널의 "×3"·"+8회" 스티커와 기술 카드의 미리보기 숫자가 먼저 바뀌었다.
  // 체력·경험치 가림과 같은 방식(렌더 도중 동기 보정)으로 걸고, Pass 1.6이 효과를 재생하는 순간 하나씩 풀어 마지막 효과에서 걷어낸다.
  const [teamPatch, setTeamPatch] = useState<Record<SideId, DisplayedTeamPatch>>({});
  // 지속 효과 묶음(나눗셈 · 출혈 · 지속 회복)도 같은 방식 — 이번 액션 전 값으로 가렸다가, 효과·지속 효과 연출마다 그 이벤트의 status로 바꾸고
  // 타임라인이 끝나면 걷는다(서버 진실 그대로).
  const [statusPatch, setStatusPatch] = useState<EnhanceStatus | null>(null);
  // 개인전 — 순위가 정해진 편의 finish를 그 "n위 확정!" 연출 순간까지 가린다(체력 가림과 같은 렌더 도중 동기 보정 — 2026-10-31,
  // "승/패가 선반영된다"). 연출이 하나씩 풀고 타임라인 끝에서 비운다.
  const [hiddenFinish, setHiddenFinish] = useState<readonly SideId[]>(EMPTY_SIDES);
  // 강화전 팀전 — 게이지 · 휴식도 그 연출 순간까지 이번 액션 전 값으로(위 statusPatch와 같은 방식)
  const [squadPatch, setSquadPatch] = useState<DisplayedSquads | null>(null);
  const [dotPulse, setDotPulse] = useState<ReadonlyMap<SideId, DotPulse>>(EMPTY_DOT_PULSE_MAP);
  // "화면에 지금 그려야 하는 카드"를 실제 서버 진실(gameState.stacks)과 분리해서 관리한다.
  // 서버는 액션이 끝나는 즉시 최종 상태(수집으로 카드가 사라진 상태)를 보내오지만,
  // 화면에는 "등장 → (짝 맞으면) 흔들기 → 날아가기" 연출이 끝난 뒤에야 사라지도록,
  // id를 여기서 직접 관리한다.
  const [revealedCardIds, setRevealedCardIds] = useState<ReadonlySet<number>>(EMPTY_ID_SET);
  const cardCacheRef = useRef<Map<number, StackedCard>>(new Map());
  // cardCacheRef는 ref라 새 카드 객체로 갈아끼워도 아무것도 다시 그려지지 않는다. 캐시를
  // 새로 채울 때마다 이 값을 올려 아래 stackCards가 새 객체로 다시 만들어지게 한다
  // (왜 필요한지는 stackCards 쪽 주석 — 시연에서 카드가 엉뚱한 곳으로 날아가던 버그).
  const [cardCacheVersion, setCardCacheVersion] = useState(0);

  // 실제 서버 상태(gameState.activeTeam)는 액션 처리 즉시 다음 팀으로 넘어가지만,
  // 화면에는 이번 액션의 정산 연출이 완전히 끝날 때까지 "행동한 팀"을 그대로 유지해
  // 보여준다 — 정산 도중 배경/테두리 색이 성급하게 바뀌어 혼란을 주지 않기 위함.
  const [displayedActiveTeam, setDisplayedActiveTeam] = useState<SideId>(gameState?.activeTeam ?? 'A');
  const [displayedActivePlayerIndex, setDisplayedActivePlayerIndex] = useState<number>(gameState?.activePlayerIndex ?? 0);
  const [isSettling, setIsSettling] = useState(false);
  // 이번 액션의 정산이 끝나면 화면 턴을 어디로 넘겨야 하는지 미리 기록해둔다. 싱글 모드처럼
  // 상대(컴퓨터)가 아주 빠르게 다음 수를 두면, 이 턴 전환이 실행되기도 전에 다음 액션이
  // 도착해 타이머가 통째로 취소될 수 있다 — 그러면 상대 턴 배경색이 한 번도 안 보이고
  // 곧바로 내 턴으로 되돌아온 것처럼 보인다. 다음 액션이 도착한 렌더 도중(아래
  // lastEventsForCreditRef 블록)에 이 값을 반드시 반영하고 넘어간다.
  const pendingFlipRef = useRef<{ team: SideId; playerIndex: number } | null>(null);

  // 연출 타이머는 멈출 수 있는 시계(lib/gameClock)로 건다 — 일시정지하면 연출도 그 자리에서 멈춘다(2026-11-29)
  const timersRef = useRef<number[]>([]);
  // 다음 액션이 들어올 때 timersRef를 통째로 비우기 때문에, 그보다 오래 지속되는
  // 이모티콘 등의 "제거" 타이머는 여기 따로 담아 언마운트 시에만 정리한다.
  const persistentTimersRef = useRef<number[]>([]);
  useEffect(() => () => persistentTimersRef.current.forEach(clearGameTimeout), []);

  const gameStateRef = useRef(gameState);
  gameStateRef.current = gameState;

  // ⚠️ exp 마스킹은 useLayoutEffect가 아니라 렌더 도중에 동기적으로 적용한다.
  // useLayoutEffect로 하면(예전 방식) "gameState는 이미 갱신됐지만 pendingExpCredit는
  // 아직 예전 값"인 첫 번째 렌더가 일단 커밋까지 끝나고, 그 직후 레이아웃 이펙트가
  // 두 번째(가려진) 렌더로 덮어씌우는 두 번의 커밋이 생긴다. 화면에는 두 번째 커밋만
  // 페인트되어 눈으로는 문제가 없어 보이지만, 첫 번째(부풀려진) 커밋에도 하위 컴포넌트의
  // useEffect(예: ScorePanel의 레벨업 감지)가 정상적으로 예약되고, 이 이펙트는 두 번째
  // 커밋이 이미 화면을 바로잡았다는 사실과 무관하게 자신이 렌더될 때 캡처한 "부풀려진"
  // level 값을 그대로 들고 나중에(패시브 이펙트라 비동기로) 실행돼버린다 — 그 결과
  // 카드가 실제로 도착하기도 전에 "Lv UP!" 연출이 클릭 즉시 터지고, prevLevelRef까지
  // 잘못된 값으로 어긋나 정작 진짜 도착 시점의 레벨업은 감지되지 않는 버그로 이어졌다.
  // 렌더 "중에" 상태를 보정하면(React가 공식 지원하는 패턴) 그 부풀려진 첫 번째 커밋 자체가
  // 아예 생기지 않으므로, 어떤 하위 이펙트도 잘못된 값을 관측할 기회가 없다.
  // (개발 원칙: 애니메이션과 실제 로직의 순서가 항상 일치해야 한다 — 카드 뽑기 → 동물
  // 영역으로 도착 → 경험치 반영 → 정산해서 레벨업. CLAUDE.md 참고.)
  const lastEventsForCreditRef = useRef<ClientGameEvent[] | null>(null);
  const prevGameStateRef = useRef<ClientGameState | null>(gameState);
  if (lastEvents !== lastEventsForCreditRef.current) {
    lastEventsForCreditRef.current = lastEvents;

    // 이전 액션의 턴 전환이 아직 실행되지 못한 채 이번 액션이 도착했다면, 아래 레이아웃
    // 이펙트가 타이머를 통째로 취소하기 전에 그 전환을 여기서 먼저 반영한다. 예전에는
    // 이펙트 안에서 flushSync로 밀어넣었는데, 레이아웃 이펙트는 이미 커밋 단계라
    // "flushSync was called from inside a lifecycle method" 경고가 났다. exp 마스킹과
    // 똑같이 렌더 도중 동기 보정으로 옮기면 경고 없이 같은 목적을 달성한다 —
    // 오히려 한 단계 더 이르게, 새 gameState와 같은 커밋에 반영된다.
    // 정산 연출이 시작됐다는 표시도 같은 커밋에 세운다. 아래 레이아웃 이펙트가 세우면 그 앞의 첫 커밋은 isSettling이 아직
    // false라, 판을 끝내는 수(phase 'ended')가 오면 방 화면이 그 커밋에 결과 화면을 마운트하고 게임 화면을 통째로 내렸다가
    // 다시 올렸다 — 페인트 전이라 눈에는 안 보였지만, 기술 카드를 내리찍는 연출(SkillQuake)이 그 자리에서 끊기고 결과 화면의
    // 이펙트까지 한 번 돌았다(2026-10-30). 이벤트가 있으면 이펙트는 언제나 true로 세우고 끝에서 내리므로 값이 어긋나지 않는다.
    if (lastEvents.length > 0) setIsSettling(true);
    if (lastEvents.length > 0 && pendingFlipRef.current) {
      const { team, playerIndex } = pendingFlipRef.current;
      pendingFlipRef.current = null;
      setDisplayedActiveTeam(team);
      setDisplayedActivePlayerIndex(playerIndex);
    }

    const newCredits: Record<string, number> = {};
    lastEvents.forEach(ev => {
      if (ev.type === 'collect') {
        const key = deltaKeyOf(ev.team, ev.animal);
        newCredits[key] = (newCredits[key] ?? 0) + ev.exp;
      }
      // 카드 강화 — 실용신양이 무작위 카드에 준 경험치(Lv.6+는 레벨)도 그 효과 연출 순간에 드러낸다(Pass 1.6)
      if (ev.type === 'skillApplied' && ev.randomExp) {
        const key = deltaKeyOf(ev.ally ?? ev.team, ev.randomExp.animal);
        newCredits[key] = (newCredits[key] ?? 0) + ev.randomExp.amount;
      }
      // 도토리 카드 — 기술을 쓸 때 그 카드에 붙은 경험치도 효과 연출 순간에
      if (ev.type === 'skillApplied' && (ev.expProc || ev.useExp)) {
        const key = deltaKeyOf(ev.team, ev.animal);
        newCredits[key] = (newCredits[key] ?? 0) + (ev.expProc ?? 0) + (ev.useExp ?? 0);
      }
      // 카드 강화 — Lv.Max 별도 배수는 쓰면 ×1로 돌아간다(서버가 그 몫의 경험치를 깎아 expSpent로 싣는다). 깎인 것도 효과 연출 순간까지
      // 가린다(음수 가림 — 그동안 깎이기 전 값이 보인다). 일반 판의 expSpent(레벨 소모)는 예전처럼 클릭 즉시 보이므로 강화 판만(overMultiplier)
      if (ev.type === 'skillApplied' && ev.overMultiplier && ev.expSpent > 0) {
        const key = deltaKeyOf(ev.team, ev.animal);
        newCredits[key] = (newCredits[key] ?? 0) - ev.expSpent;
      }
      // 싹쓸이 보너스 — "싹쓸이!"가 뜨는 순간에 드러낸다(아래 싹쓸이 단계)
      if (ev.type === 'sweep') {
        ANIMALS.forEach(a => {
          const key = deltaKeyOf(ev.team, a);
          newCredits[key] = (newCredits[key] ?? 0) + ev.bonus[a];
        });
      }
    });
    setPendingExpCredit(newCredits);

    // 체력 — 기술 효과(짝 효과든 고른 기술이든)의 체력 변화는 그 효과가 재생되는 순간(Pass 1.6, 특허랑이는 발톱이 닿는 순간)에 드러낸다.
    // ⚠️ 예전에는 짝 효과만 가렸다 — 고른 기술의 체력은 클릭 즉시 구슬에 반영돼, 상대가 판을 끝내는 기술(특허랑이로 0 · 상표토끼로 승리선)을
    //    고르면 연출이 시작되기도 전에 구슬이 먼저 0·만점이 되어 "상대의 승리가 선반영"됐다(2026-10-30 요청).
    const hpCredits: Record<string, number> = {};
    lastEvents.forEach(ev => {
      if (ev.type !== 'skillApplied' || ev.level <= 0) return;
      const opp = ev.target ?? Object.keys(ev.hpAfter).find(s => s !== ev.team);
      const to = ev.ally ?? ev.team; // 강화전 팀전 — 이로운 몫은 고른 아군의 것이다
      hpCredits[to] = (hpCredits[to] ?? 0) + ev.myHpDelta;
      hpCredits[ev.team] = (hpCredits[ev.team] ?? 0) - (ev.reflected ?? 0);
      if (opp !== undefined) hpCredits[opp] = (hpCredits[opp] ?? 0) + ev.oppHpDelta;
      // 도토리 카드의 쓰러짐 방지 · 위기 회복도 같은 순간에
      for (const r of ev.rescue ?? []) hpCredits[r.side] = (hpCredits[r.side] ?? 0) + r.amount;
    });
    // 카드 강화 — 차례를 마칠 때 든 출혈·지속 회복도 그 연출 순간에 드러낸다(효과 재생 뒤의 지속 효과 단계)
    lastEvents.forEach(ev => {
      if (ev.type !== 'enhanceTick') return;
      hpCredits[ev.team] = (hpCredits[ev.team] ?? 0) + (ev.kind === 'bleed' ? -ev.amount : ev.amount);
      for (const r of ev.rescue ?? []) hpCredits[r.side] = (hpCredits[r.side] ?? 0) + r.amount;
    });
    // 강화전 팀전 — 쓰러지거나 채운 사람의 체력이 시작값으로 돌아가는 것도 게이지가 움직이는 순간에
    for (const [ev, changes] of squadHpChanges(lastEvents, prevGameStateRef.current)) {
      if (ev.type === 'squadGauge') for (const c of changes) hpCredits[c.side] = (hpCredits[c.side] ?? 0) + c.delta;
    }
    setPendingHpCredit(hpCredits);
    // 이번 액션에서 정해진 순위 — 그 연출 전까지 가린다
    const rankedSides = lastEvents.flatMap(ev =>
      ev.type === 'ranked' ? [ev.team] : ev.type === 'squadFinished' ? (gameState?.squads?.[ev.squad]?.sides ?? []) : []);
    setHiddenFinish(rankedSides.length > 0 ? rankedSides : EMPTY_SIDES);

    // 배율·추가 뽑기 — 이번 액션의 기술 효과가 바꾸기 **전** 값을 편마다 되돌려 둔다.
    // · 배율은 이번 액션에서 기술 효과로만 바뀌므로 직전 서버 상태의 값이 곧 "연출 전" 값이다.
    // · 추가 뽑기는 뽑기 액션이 예약분을 먼저 소모(0)한 뒤 실용신양 효과가 더하므로, 직전 값이 아니라 지금 값에서 이번 효과의 몫만 뺀다.
    const prevState = prevGameStateRef.current;
    const effects = lastEvents.filter(
      (e): e is Extract<ClientGameEvent, { type: 'skillApplied' }> => e.type === 'skillApplied' && e.level > 0,
    );
    if (gameState && effects.length > 0) {
      const patch: Record<SideId, DisplayedTeamPatch> = {};
      for (const side of Object.keys(gameState.teams)) {
        const now = gameState.teams[side];
        const queued = effects.filter(e => (e.ally ?? e.team) === side).reduce((n, e) => n + e.extraDrawsQueued, 0);
        const mult = prevState?.teams[side]?.pendingMultiplier ?? now.pendingMultiplier;
        // 특허랑이 Lv.Max가 이 편의 추가 뽑기를 걷었으면 지금 값(0)이 아니라 걷기 전 값을 보인다 — 발톱이 닿는 순간 걷는다(아래 Pass 1.6)
        const purged = effects.find(e => e.purged && (e.target ?? Object.keys(e.hpAfter).find(s => s !== e.team)) === side)?.purged;
        const extra = purged ? purged.extraDraws : Math.max(0, now.pendingExtraDraws - queued);
        if (mult !== now.pendingMultiplier || extra !== now.pendingExtraDraws) {
          patch[side] = { pendingMultiplier: mult, pendingExtraDraws: extra };
        }
      }
      setTeamPatch(patch);
    } else {
      setTeamPatch({});
    }
    // 지속 효과 묶음 — 이번 액션에 그것을 바꾸는 이벤트가 있으면 직전 서버 값으로 가린다(지속 효과만 든 액션도 있다 — 턴 마치기)
    const touchesStatus = lastEvents.some(e => (e.type === 'skillApplied' && e.status) || e.type === 'enhanceTick' || e.type === 'squadGauge');
    setStatusPatch(touchesStatus && prevState?.enhance ? cloneEnhanceStatus(prevState.enhance) : null);
    const touchesSquads = lastEvents.some(e => e.type === 'squadGauge' || e.type === 'restReduced' || e.type === 'restSkipped' || e.type === 'squadFinished');
    setSquadPatch(touchesSquads && prevState?.squads
      ? {
          gauges: Object.fromEntries(Object.entries(prevState.squads).map(([id, s]) => [id, s!.gauge])),
          rests: Object.fromEntries(Object.entries(prevState.teams).map(([s, t]) => [s, { rest: t.rest, restKind: t.restKind }])),
        }
      : null);
  }
  // ⚠️ 위 블록이 "직전 서버 상태"로 읽으므로 블록 **뒤에서** 갱신한다.
  prevGameStateRef.current = gameState;

  // lastEvents가 비어있는 gameState 갱신(최초 입장 · 재접속 스냅샷)은 재생할 애니메이션이
  // 없으므로, 이미 존재하는 카드들을 슬롯머신 연출 없이 즉시 스택에 그대로 노출시킨다.
  // (actionResult로 들어오는 갱신은 항상 최소 1개 이상의 이벤트를 동반하므로 여기 걸리지 않는다.)
  useEffect(() => {
    if (!gameState || lastEvents.length > 0) return;
    ANIMALS.forEach(a => {
      gameState.stacks[a].forEach(c => cardCacheRef.current.set(c.id, c));
    });
    setCardCacheVersion(v => v + 1);
    setRevealedCardIds(prev => {
      let changed = false;
      const next = new Set(prev);
      ANIMALS.forEach(a => {
        gameState.stacks[a].forEach(c => {
          // 이미 수집이 끝난(획득 기록으로만 남은) 카드는 다시 노출시키지 않는다.
          if (c.collectedBy === null && !next.has(c.id)) {
            next.add(c.id);
            changed = true;
          }
        });
      });
      return changed ? next : prev;
    });
    setDisplayedActiveTeam(gameState.activeTeam);
    setDisplayedActivePlayerIndex(gameState.activePlayerIndex);
    setIsSettling(false);
    setPendingExpCredit({});
    setPendingHpCredit({});
    setTeamPatch({});
    setStatusPatch(null);
    setSquadPatch(null);
    setDotPulse(EMPTY_DOT_PULSE_MAP);
    setHiddenFinish(EMPTY_SIDES);
    // ⚠️ **좌절 이모티콘(persist)은 여기서도 걷어야 한다.** 그것만 제거 타이머가 없어
    //    저절로 사라지지 않는데, 걷어내는 곳이 아래 레이아웃 이펙트 한 군데뿐이었다 —
    //    그쪽은 이벤트가 있는 갱신에서만 도므로, **이벤트가 비어 있는 갱신**으로 판이
    //    바뀌면 네 얼굴이 새 판 위에 그대로 남는다. 시연 4장에서 실제로 그랬다
    //    ([다른 결말 보기]와 장면 세팅이 빈 채로 나간다 — DEMO_MODE 주의 13).
    setEmoticons(prev => (prev.some(e => e.persist) ? prev.filter(e => !e.persist) : prev));
  }, [gameState, lastEvents]);

  const sched = (fn: () => void, delayMs: number) => {
    const t = gameTimeout(fn, delayMs);
    timersRef.current.push(t);
  };

  const schedPersistent = (fn: () => void, delayMs: number) => {
    const t = gameTimeout(fn, delayMs);
    persistentTimersRef.current.push(t);
  };

  const addFloat = (text: string, team: SideId, type: 'bonus' | 'penalty') => {
    const id = ++floatIdCounter;
    setFloatingTexts(prev => [...prev, { id, text, team, type }]);
    sched(() => setFloatingTexts(prev => prev.filter(f => f.id !== id)), 1200);
  };

  const pulseHp = (team: SideId, direction: 'gain' | 'loss') => {
    const id = ++floatIdCounter;
    setHpPulse(prev => new Map([...prev, [team, { id, direction }]]));
    sched(() => {
      setHpPulse(prev => {
        const next = new Map(prev);
        if (next.get(team)?.id === id) next.delete(team);
        return next;
      });
    }, HP_PULSE_DUR);
  };

  /** 이 사람의 카드를 그동안 맨 위에 세운다(판의 왼쪽 · 오른쪽 칸 — useTopCard의 forced) */
  const focusFor = (side: SideId, ms: number) => {
    const id = ++floatIdCounter;
    setAttackFocus({ side, id });
    sched(() => setAttackFocus(prev => (prev?.id === id ? null : prev)), ms);
  };
  // 회복 · 보호막 생김 연출(2026-12-05 요청) — 지금부터 delayMs 뒤에 띄우고 GUARD_FX_DUR 뒤에 걷는다. 보호막은 생기는 순간 shield.mp3
  const addGuardFx = (side: SideId, kind: GuardFx['kind'], delayMs = 0) => {
    sched(() => {
      const id = ++floatIdCounter;
      setGuardFx(prev => [...prev, { id, side, kind }]);
      if (kind === 'shield') playRandomSound('shield');
      sched(() => setGuardFx(prev => prev.filter(g => g.id !== id)), GUARD_FX_DUR[kind]);
    }, delayMs);
  };

  const CAPTION_DUR: Record<CaptionItem['tier'], number> = { pair: 800, effect: 950 };
  const addCaption = (
    text: string,
    tier: CaptionItem['tier'],
    atMs: number,
    opts?: { placeKey?: Place; stackAnimal?: Animal; anchorCardId?: number; team?: SideId; durationOverride?: number },
  ) => {
    const id = ++floatIdCounter;
    const { durationOverride, ...rest } = opts ?? {};
    const duration = durationOverride ?? CAPTION_DUR[tier];
    sched(() => {
      setCaptions(prev => [...prev, { id, text, tier, ...rest }]);
      sched(() => setCaptions(prev => prev.filter(c => c.id !== id)), duration);
    }, atMs);
  };

  /**
   * persist를 주면 제거 타이머를 아예 걸지 않는다 — 게임 종료 좌절 연출은 저절로
   * 사라지지 않고, 화면이 종료 화면으로 넘어갈 때 GameLayout과 함께 사라진다.
   * (그때까지 남은 것들은 새 액션이 도착하면 위 리셋 블록이 직접 걷어낸다.)
   */
  const addEmoticon = (
    team: SideId,
    playerIndex: number,
    src: string,
    atMs: number,
    opts?: { persist?: boolean },
  ) => {
    const id = ++floatIdCounter;
    const persist = opts?.persist ?? false;
    sched(() => {
      setEmoticons(prev => [...prev, { id, team, playerIndex, src, persist }]);
      if (!persist) {
        schedPersistent(() => setEmoticons(prev => prev.filter(e => e.id !== id)), EMOTICON_DUR);
      }
    }, atMs);
  };

  const PLACE_FOCUS_DUR = 480;
  const addPlaceFocus = (place: Place, atMs: number) => {
    const id = ++floatIdCounter;
    sched(() => {
      setPlaceFocusBursts(prev => [...prev, { id, place }]);
      schedPersistent(() => setPlaceFocusBursts(prev => prev.filter(f => f.id !== id)), PLACE_FOCUS_DUR);
    }, atMs);
  };

  // exp 가림(pendingExpCredit)도, 미반영 턴 전환(pendingFlipRef)도 이제 이 이펙트보다
  // 먼저(렌더 도중, 위쪽 lastEventsForCreditRef 블록) 동기 반영되므로 이 이펙트 자체는
  // useEffect로도 충분하다 — 다만 이미 문제없이 검증된 useLayoutEffect를 그대로
  // 유지한다(불필요한 위험 회피).
  // (개발 원칙: 애니메이션과 실제 로직의 순서가 항상 일치해야 한다 — 카드 뽑기 →
  // 동물 영역으로 도착 → 경험치 반영 → 정산해서 레벨업. CLAUDE.md 참고.)
  useLayoutEffect(() => {
    if (lastEvents.length === 0) return;

    // (이전 액션의 미반영 턴 전환은 위쪽 lastEventsForCreditRef 블록에서 이미 렌더 도중
    //  동기 반영됐다 — 여기서 다시 건드리지 않는다.)

    timersRef.current.forEach(clearGameTimeout);
    timersRef.current = [];

    // ── 이전 액션이 "켜놓고 나중에 끄기"로 예약해둔 연출들을 강제로 정리한다 ──
    // 위에서 timersRef를 통째로 취소했기 때문에, 이전 액션이 예약해둔 "일정 시간
    // 후 끄기/제거" 콜백들도 함께 사라진다. 새 액션이 도착했다는 것 자체가 서버
    // 기준으로는 이전 액션이 이미 완전히 끝났다는 뜻이므로(특히 빠르게 다음 수를
    // 두는 컴퓨터 상대), 켜진 채로 방치되면 화면에 영원히 남는 연출들을 여기서
    // 전부 끈다. 반대로 emoticons/placeFocusBursts/sheepLoaded는 schedPersistent로
    // 이미 timersRef 취소의 영향을 받지 않도록 설계되어 있으므로 건드리지 않는다.
    // 단 하나의 예외가 persist 이모티콘(게임 종료 좌절 연출)이다 — 제거 타이머 자체가
    // 없어서, 새 액션이 와도 그냥 두면 화면에 영영 남는다. 여기서 직접 걷어낸다.
    setEmoticons(prev => (prev.some(e => e.persist) ? prev.filter(e => !e.persist) : prev));
    setScreenShakeLevel(0);
    setLeafParticleCount(0);
    setFloatingTexts([]);
    setSheepCombos([]);
    setMainCombo(null);
    setSheepProgress(null);
    setFestivalProgress(null);
    setBigSlams([]);
    setRabbitFlights([]);
    setRabbitPressure(null);
    setTigerSlash(null);
    setGuardFx([]);
    setTigerRecoil(null);
    setAttackFocus(null);
    setMermaidPopup(null);
    setScoreFlash(EMPTY_SCORE_MAP);
    setHpPulse(EMPTY_HP_PULSE_MAP);
    setFestivalFlash(false);
    setFestivalBurst(false);
    setFestivalStartInfo(null);
    setCaptions([]);
    setDrawSlots([]);
    setWoolBalls([]);
    setAcornBalls([]);
    setShakingPile(null);
    setNewCardId(null);
    setDecisiveHit(null);
    setFinisher(null);
    setRankBanner(null);
    setOrderSpin(false);
    setSweepBanner(null);
    // pendingExpCredit는 이제 이 이펙트가 아니라 렌더 도중(위쪽 lastEventsForCreditRef
    // 블록)에 이미 이번 액션의 정답값으로 동기 반영돼 있다 — 여기서 다시 건드리지 않는다.

    // 이번 액션의 정산 연출이 끝날 때까지는 화면상 "행동한 팀"의 턴으로 유지한다.
    setIsSettling(true);

    const gameState = gameStateRef.current;

    // ── 카드 원본 캐시 갱신 + 정산/취소 잔재 정리 ───────────────────────────
    // 서버는 액션이 끝나는 즉시 최종 상태(수집으로 카드가 사라진 상태)를 보내오지만,
    // 화면에는 "등장 → 흔들기 → 날아가기" 연출이 끝난 뒤에야 반영되어야 한다. 그런데
    // 바로 위에서 이전 액션의 타이머를 전부 취소했기 때문에, 이전 액션의 연출이 채
    // 끝나기 전에 새 액션이 도착하면 두 방향의 문제가 생길 수 있었다: (1) 아직 등장
    // 못한 카드가 영원히 투명한 채로 남거나, (2) 이미 수집됐어야 할 카드가 날아가기
    // 연출이 취소된 채 정지 화면으로 계속 남는 것. 여기서 캐시를 최신화하고 두 경우를
    // 모두 즉시 바로잡은 뒤 이번 액션을 시작한다.
    if (gameState) {
      ANIMALS.forEach(a => {
        gameState.stacks[a].forEach(c => cardCacheRef.current.set(c.id, c));
      });
      setCardCacheVersion(v => v + 1);

      // 싹쓸이로 새로 깔린 카드도 "이번 액션이 드러낼 카드"다 — 아래 (1)이 곧바로 노출하면 짝이 날아가기도 전에 새 카드가 먼저 보인다
      const thisActionDrawIds = new Set([
        ...lastEvents.filter((e): e is Extract<ClientGameEvent, { type: 'draw' }> => e.type === 'draw').map(e => e.card.id),
        ...lastEvents.flatMap(e => (e.type === 'sweep' ? e.cards.map(c => c.id) : [])),
      ]);
      const thisActionCollectIds = new Set(
        lastEvents
          .filter((e): e is Extract<ClientGameEvent, { type: 'collect' }> => e.type === 'collect')
          .flatMap(e => e.cardIds),
      );

      setRevealedCardIds(prev => {
        let changed = false;
        const next = new Set(prev);

        // (1) 아직 못 보여준 채로 남아있던 미획득 카드를 즉시 노출한다.
        ANIMALS.forEach(a => {
          gameState.stacks[a].forEach(c => {
            if (c.collectedBy === null && !next.has(c.id) && !thisActionDrawIds.has(c.id)) {
              next.add(c.id);
              changed = true;
            }
          });
        });

        // (2) 이미 수집됐어야 하는데 취소되어 계속 보이던 카드를 즉시 치운다.
        next.forEach(id => {
          if (thisActionDrawIds.has(id) || thisActionCollectIds.has(id)) return;
          const cached = cardCacheRef.current.get(id);
          if (!cached) return;
          const stillOnBoard = gameState.stacks[cached.animal].some(c => c.id === id);
          if (cached.collectedBy !== null || !stillOnBoard) {
            next.delete(id);
            changed = true;
          }
        });

        return changed ? next : prev;
      });

      setCollectingCardIds(prev => (prev.size === 0 ? prev : EMPTY_ID_SET));
    }

    // ── Pass 1: 뽑기(draw) + 예약된 추가 뽑기(bonusDraws=실용신양, festivalDraws=도토리 축제) 애니메이션 ────────
    // 도토리 축제 랜덤 뽑기는 실용신양과 완전히 동일한 방식(장소 클릭 시 예약분을 먼저
    // 소모)으로 동작한다(server/engine/drawCard.ts) — 한 액션 안에서 bonusDraws(실용신양)가
    // 먼저, 그 다음 festivalDraws(도토리 축제)가 소모되므로 두 롤이 동시에 진행 중일 수는 없다.
    let cursor = 0;
    // ── 마무리 연출: 한 사람의 승패(팀전 판 끝 · 개인전 순위 — 체력 0 · 승리선)를 정한 체력 변화 바로 앞에서, 그 사람의 체력 막대 ·
    // 정보창이 커지고 화면이 느려지며 빛이 모였다가 터지는 순간 체력이 움직인다(2026-11-07). 어느 이벤트 앞에 누구에게인지는
    // shared finisherTargets — 서버 settleTimelineMs가 같은 함수로 그 길이를 판의 유예에 얹는다(그동안 판이 흐르지 않는다).
    // 번영전은 체력 0이 지는 것이 아니다 — 그 판의 판 끝은 승리선 도달이라 이긴 쪽을 비춘다
    const finTargets = finisherTargets(lastEvents, gameState ? losesAtZero(gameState) : true);
    // 판을 끝내는 체력 변화 앞의 마무리 연출. 끼웠으면 true — 회복으로 끝내는 판이면 그 회복 소리를 여기서 내므로 지속 회복 틱은 제 소리를 뺀다.
    const playFinisherBefore = (ev: ClientGameEvent): boolean => {
      const side = finTargets.get(lastEvents.indexOf(ev));
      if (side === undefined) return false;
      const at = cursor;
      const id = ++floatIdCounter;
      // 회복으로 끝내는 판(상표토끼 · 지속 회복) — 빛을 주황이 아니라 초록으로(2026-11-17 요청)
      const heal = (ev.type === 'skillApplied' && ev.animal === 'rabbit') || (ev.type === 'enhanceTick' && ev.kind === 'regen');
      sched(() => setFinisher({ id, side, heal }), at);
      // 소리(2026-11-28 요청) — 차오르는 소리(rise.mp3의 1~4초 구간) → 정적 → 터지는 소리(쓰러뜨림 whoosh · 회복으로 목표 달성 healfull).
      // 빛이 모이는 시간이 이 순서의 합이고(shared/finisher.ts), 터지는 연출 · 체력 변화는 터지는 소리가 가장 커지는 순간(FINISHER_IMPACT_MS 뒤)이다.
      sched(() => playSoundClip('rise', FINISHER_CHARGE_FROM_SEC, FINISHER_CHARGE_TO_SEC, 1, FINISHER_CHARGE_VOLUME), at);
      // 터지는 소리는 **그 소리가 가장 커지는 순간**을 터지는 순간(impact)에 맞춰 튼다(lib/sounds.ts SFX_PEAK_SEC — 2026-11-28 요청).
      // 회복은 세 소리를 한꺼번에 겹친다 — healfull(0.44초) · heal1(0.86초) · heal2(1.42초)가 차례로 가장 커져, 터진 뒤에도 차오름이 이어진다.
      // 특허랑이로 쓰러뜨리면 발톱 소리도 같은 순간에 가장 커지게 여기서 튼다(tiger_1~3은 0.6 ~ 1.14초에 가장 크다 — 정적 끝무렵부터 울리기 시작한다).
      // 그 기술 연출(아래 tiger 블록)은 이때 제 소리를 내지 않는다.
      const impact = at + FINISHER_GATHER_DUR;
      const atPeak = (name: SfxName, along: SfxName[] = []) => {
        const s = pickSfx(name);
        if (!s) return;
        sched(() => {
          playSfxSrc(s.src);
          along.forEach(n => playRandomSound(n));
        }, Math.max(at, impact - s.peakMs));
      };
      if (heal) atPeak('healfull', ['heal1', 'heal2']);
      else atPeak('whoosh');
      if (!heal && ev.type === 'skillApplied' && ev.animal === 'tiger') atPeak('tiger');
      sched(() => {
        setScreenShakeLevel(3);
        sched(() => setScreenShakeLevel(0), SHAKE_PULSE_DUR);
      }, at + FINISHER_GATHER_DUR);
      sched(() => setFinisher(prev => (prev?.id === id ? null : prev)), at + FINISHER_GATHER_DUR + FINISHER_BURST_DUR);
      cursor = at + finisherLeadMs(ev, TIGER_RECOIL_DUR);
      return true;
    };
    let bonusRollTeam: SideId | null = null;
    let bonusRollRemaining = 0;
    let bonusRollIdx = 0;
    let bonusRollTotal = 0;
    let festivalRollTeam: SideId | null = null;
    let festivalRollRemaining = 0;
    let festivalRollIdx = 0;
    let festivalRollTotal = 0;
    let comboCounter = 0;
    let lastDrawEndCursor = 0;
    // 카드 강화 — 누른 장소에서 한꺼번에 나오는 장수(placeDraws). 그 장들은 겹쳐서, 칸 안의 무작위 자리에서 튀어나온다.
    let placeRollRemaining = 0;
    // 카드 강화 — 배수 카드(num = 그 카드가 뜻하는 장수)라 진행 숫자는 장수의 합으로 센다. 축제(×N)가 걸린 장소 뽑기는 축제 진행 배지에 보인다.
    const enhance = !!gameState?.enhance;
    // 장마다 언제 나오고 다음 장은 언제인가 — 서버의 연출 유예와 같은 계획이다(shared planDraws)
    const drawPlan = planDraws(lastEvents, enhance);
    let drawIdx = 0;
    let bonusRollPieces = 0;
    let bonusRollPieceTotal = 0;
    let placeFestival: { team: SideId; multiplier: number; total: number; current: number } | null = null;

    // ── 카드가 쌓일 때마다(뽑기 종류·롤 여부와 무관하게) 화면을 흔들기 위한 준비 ──
    // 이번 액션에서 각 동물 스택이 몇 장째가 되는지 실시간으로 추적한다. 시작값(baseline)은
    // "이번 액션이 끝난 뒤의 최종 상태"에서 이번 액션에 새로 뽑힌 장수만큼을 거꾸로 빼서
    // 구한다 — 정산(collect)이 있었다면 그 페어에 포함된 카드 수(cardIds.length, 정산
    // 직후 0장으로 리셋되기 전의 총량)를, 없었다면 지금 gameState에 남아있는 미획득
    // 장수를 최종값으로 삼는다.
    const drawCountByAnimal: Record<Animal, number> = { sheep: 0, rabbit: 0, mermaid: 0, tiger: 0 };
    const collectedCountByAnimal: Partial<Record<Animal, number>> = {};
    const sweepCountByAnimal: Record<Animal, number> = { sheep: 0, rabbit: 0, mermaid: 0, tiger: 0 };
    lastEvents.forEach(e => {
      if (e.type === 'draw') drawCountByAnimal[e.card.animal]++;
      else if (e.type === 'collect') collectedCountByAnimal[e.animal] = e.cardIds.length;
      else if (e.type === 'sweep') e.cards.forEach(c => sweepCountByAnimal[c.animal]++);
    });
    const stackRunningCount: Record<Animal, number> = { sheep: 0, rabbit: 0, mermaid: 0, tiger: 0 };
    ANIMALS.forEach(a => {
      // 싹쓸이로 새로 깔린 카드는 이번 뽑기가 쌓은 더미가 아니다 — 빼고 센다
      const finalUncollected = (gameState ? gameState.stacks[a].filter(c => c.collectedBy === null).length : 0) - sweepCountByAnimal[a];
      const totalAtEnd = collectedCountByAnimal[a] ?? finalUncollected;
      stackRunningCount[a] = totalAtEnd - drawCountByAnimal[a];
    });
    // 같은 액션 안에서 카드가 여러 장 연달아 쌓여도(롤 중 등), 흔들림은 각 단계(약함/
    // 강함)에 "새로 진입하는 그 순간"에만 한 번씩 재생한다 — 임계값을 넘은 채로 계속
    // 쌓일 때마다 매번 흔들면 다시 "애매하게 잦은 흔들림"이 되어버리기 때문이다.
    const shookTierByAnimal: Partial<Record<Animal, 'weak' | 'strong'>> = {};

    for (const ev of lastEvents) {
      if (ev.type === 'draw') {
        const inFestivalRoll = festivalRollRemaining > 0;
        const inSheepRoll = !inFestivalRoll && bonusRollRemaining > 0;
        const inRoll = inFestivalRoll || inSheepRoll;
        const triggerAt = cursor;
        const plan = drawPlan[drawIdx++];
        const timing = plan.timing;
        let rollIdx = 0;

        if (inFestivalRoll) {
          festivalRollRemaining--;
          festivalRollIdx++;
          rollIdx = festivalRollIdx;
          const team = festivalRollTeam!;
          const place = ev.place;
          const ballId = ++floatIdCounter;
          sched(() => {
            setAcornBalls(prev => [...prev, { id: ballId, team, place }]);
            sched(() => setAcornBalls(prev => prev.filter(b => b.id !== ballId)), timing.ball);
          }, triggerAt);
        } else if (inSheepRoll) {
          bonusRollRemaining--;
          bonusRollIdx++;
          rollIdx = bonusRollIdx;
          const team = bonusRollTeam!;
          const place = ev.place;
          const ballId = ++floatIdCounter;
          sched(() => {
            setWoolBalls(prev => [...prev, { id: ballId, team, place, dur: timing.ball }]);
            sched(() => setWoolBalls(prev => prev.filter(b => b.id !== ballId)), timing.ball);
          }, triggerAt);
        }

        const inPlaceRoll = !inRoll && placeRollRemaining > 0;
        if (inPlaceRoll) placeRollRemaining--;
        const slotAt = inRoll ? triggerAt + timing.ball : triggerAt;
        const revealAt = slotAt + timing.spin;
        const drawEndsAt = slotAt + timing.slot;
        const card = ev.card;
        const place = ev.place;

        // 카드가 쌓일수록(뽑기 종류 무관) 화면을 흔든다 — 4장 이상 약하게, 6장 이상
        // 강하게. 단, 매 장마다가 아니라 그 단계에 "새로 진입하는" 순간에만 한 번
        // 재생한다(예: 5장→6장으로 강한 단계에 올라설 때만 다시 흔들리고, 6장→7장은
        // 이미 강한 단계라 흔들지 않는다). 카드가 실제로 등장하는(revealAt) 순간에
        // 맞춰 재생한다.
        stackRunningCount[card.animal]++;
        const pileSize = stackRunningCount[card.animal];
        const pileTier: 'weak' | 'strong' | null =
          pileSize >= STACK_SHAKE_STRONG_AT ? 'strong' : pileSize >= STACK_SHAKE_WEAK_AT ? 'weak' : null;
        if (pileTier !== null && pileTier !== shookTierByAnimal[card.animal]) {
          shookTierByAnimal[card.animal] = pileTier;
          const pileShakeLevel = pileTier === 'strong' ? SCREEN_SHAKE_STRONG : SCREEN_SHAKE_WEAK;
          sched(() => {
            setScreenShakeLevel(pileShakeLevel);
            sched(() => setScreenShakeLevel(0), SHAKE_PULSE_DUR);
          }, revealAt);
        }

        const slotId = ++floatIdCounter;
        // 여러 장(카드 강화)도 그 장소 칸 가운데에서 나온다 — 무작위는 장수와 동물뿐이다(2026-10-28 요청으로 무작위 자리를 걷었다)
        sched(() => {
          setDrawSlots(prev => [...prev, { id: slotId, place, animal: card.animal, num: card.num, timing }]);
          sched(() => setDrawSlots(prev => prev.filter(s => s.id !== slotId)), timing.slot);
        }, slotAt);

        addPlaceFocus(place, slotAt);

        // 슬롯이 뜨고 0.3초(카드 강화 판은 절반) 뒤에 card_1/card_2 사운드를 재생한다(스핀 종료까지는 기다리지 않음).
        // 예약 뽑기 롤은 5초 안에 끝나도록 장 간격이 8ms까지 좁아진다(shared rollDrawStep) — 장마다 울리면 소리가 뭉개지므로
        // 간격이 60ms보다 좁으면 그만큼 건너뛰어 대략 60ms에 한 번만 울린다.
        const pitch = inRoll ? Math.min(1.35, 1 + (rollIdx - 1) * 0.035) : 1;
        const soundEvery = inRoll ? Math.max(1, Math.ceil(60 / plan.rollStep)) : 1;
        if ((rollIdx - 1) % soundEvery === 0) sched(() => playRandomSound('card', pitch), slotAt + timing.soundAt);

        // 카드 강화의 배수 카드(×5~) — 카드가 나올 순간 화면 가운데로 커지며 떠올랐다가 제자리에 쿵 떨어진다. 줄의 카드는 닿는 순간 나타난다.
        // 기본 속도에서는 이 카드가 닿은 뒤에 다음 장이 나오고, 많이 뽑으면 겹친다. 만 장부터는 동물마다 가장 큰 카드만 쿵 떨어진다(planDraws).
        const slam = plan.slam;
        const appearAt = drawEndsAt - timing.appearLead;
        const slamLand = slam ? slam.land : 0;
        if (slam) {
          const slamId = ++floatIdCounter;
          const item: BigSlamItem = { id: slamId, cardId: card.id, animal: card.animal, num: card.num, place, dur: slam.dur, land: slam.land };
          sched(() => {
            setBigSlams(prev => [...prev, item]);
            sched(() => setBigSlams(prev => prev.filter(b => b.id !== slamId)), item.dur + 900);
          }, appearAt);
        }
        sched(() => {
          setNewCardId(card.id);
          setRevealedCardIds(prev => (prev.has(card.id) ? prev : new Set(prev).add(card.id)));
          sched(() => setNewCardId(prev => (prev === card.id ? null : prev)), REACTION_DUR);
        }, appearAt + slamLand);
        const cardDoneAt = triggerAt + plan.done;
        if (placeFestival && inPlaceRoll) {
          const pf = placeFestival;
          pf.current += card.num;
          const snap = { team: pf.team, current: pf.current, total: pf.total, multiplier: pf.multiplier };
          sched(() => setFestivalProgress(snap), appearAt + slamLand);
          if (placeRollRemaining === 0) {
            sched(() => setFestivalProgress(prev => (prev?.multiplier ? null : prev)), cardDoneAt + 900);
            placeFestival = null;
          }
        }

        if (inRoll) {
          const combo = ++comboCounter;
          const comboId = ++floatIdCounter;
          const progressTeam = inFestivalRoll ? festivalRollTeam : bonusRollTeam;
          if (inSheepRoll) bonusRollPieces += card.num;
          const progressCurrent = inFestivalRoll ? festivalRollIdx : enhance ? bonusRollPieces : bonusRollIdx;
          const progressTotal = inFestivalRoll ? festivalRollTotal : enhance ? bonusRollPieceTotal : bonusRollTotal;
          sched(() => {
            setSheepCombos(prev => [...prev, { id: comboId, place, combo }]);
            sched(() => setSheepCombos(prev => prev.filter(c => c.id !== comboId)), SHEEP_COMBO_DUR);

            // 이번 턴에 예약된 추가 뽑기가 몇 번째까지 진행됐는지 계속 갱신해 보여준다
            // (실용신양/도토리 축제 각각 자기 진행 배지에만 반영한다).
            if (inSheepRoll) {
              setSheepProgress({ team: progressTeam!, current: progressCurrent, total: progressTotal });
            } else if (inFestivalRoll) {
              setFestivalProgress({ team: progressTeam!, current: progressCurrent, total: progressTotal });
            }
          }, revealAt);

          const rollFinished = inFestivalRoll ? festivalRollRemaining === 0 : bonusRollRemaining === 0;
          if (rollFinished) {
            const finalId = ++floatIdCounter;
            sched(() => {
              setMainCombo({ id: finalId, combo });
              sched(() => setMainCombo(null), MAIN_COMBO_DUR);
            }, revealAt);
          }
        }

        lastDrawEndCursor = Math.max(lastDrawEndCursor, cardDoneAt);
        cursor = triggerAt + plan.next;
        continue;
      }

      if (ev.type === 'placeDraws') {
        placeRollRemaining = ev.count;
        // 카드 강화 — 도토리 축제(×N)가 걸린 뽑기: 축제 진행 배지에 "×N · 지금까지 나온 장수 / 전체"를 띄운다
        placeFestival = ev.festival && gameState
          ? { team: ev.team ?? gameState.activeTeam, multiplier: ev.festival, total: ev.total ?? ev.count, current: 0 }
          : null;
        if (placeFestival) {
          const snap = { team: placeFestival.team, current: 0, total: placeFestival.total, multiplier: placeFestival.multiplier };
          sched(() => {
            setSheepProgress(null);
            setFestivalProgress(snap);
            setScreenShakeLevel(SCREEN_SHAKE_WEAK);
            sched(() => setScreenShakeLevel(0), SHAKE_PULSE_DUR);
          }, cursor);
        }
        continue;
      }

      if (ev.type === 'bonusDraws') {
        bonusRollTeam = ev.team;
        bonusRollRemaining = ev.count;
        bonusRollIdx = 0;
        bonusRollTotal = ev.count;
        bonusRollPieces = 0;
        bonusRollPieceTotal = ev.total ?? ev.count;

        // 예약 뽑기 롤에 처음 진입하는 순간 화면을 약하게 한 번 흔든다 — 뽑을 때마다
        // 점점 세게 흔들던 이전 방식은 타이밍이 애매하다는 피드백으로 폐지하고,
        // "진입 시 1회"로 단순화했다(카드가 실제로 쌓일 때의 흔들림은 별도).
        sched(() => {
          setScreenShakeLevel(SCREEN_SHAKE_WEAK);
          sched(() => setScreenShakeLevel(0), SHAKE_PULSE_DUR);
        }, cursor);

        if (ev.count >= 5) {
          const level = ev.count;
          sched(() => {
            setLeafParticleCount(level >= 12 ? 8 : 4);
            sched(() => setLeafParticleCount(0), 3000);
          }, cursor);
        }

        // "예약된 카드 N장 뽑기!" — 지난 턴 실용신양 행동으로 예약해둔 뽑기가 지금 소모됨을 예고한다.
        {
          const loadedId = ++floatIdCounter;
          const team = ev.team;
          const count = ev.total ?? ev.count;
          sched(() => {
            setSheepLoaded({ id: loadedId, team, count });
            schedPersistent(() => {
              setSheepLoaded(prev => (prev?.id === loadedId ? null : prev));
            }, SHEEP_LOADED_DUR);
          }, cursor);
        }
        continue;
      }

      if (ev.type === 'festivalDraws') {
        festivalRollTeam = ev.team;
        festivalRollRemaining = ev.count;
        festivalRollIdx = 0;
        festivalRollTotal = ev.count;

        // 실용신양 롤과 동일하게, 처음 진입하는 순간 화면을 약하게 한 번 흔든다.
        sched(() => {
          setScreenShakeLevel(SCREEN_SHAKE_WEAK);
          sched(() => setScreenShakeLevel(0), SHAKE_PULSE_DUR);
        }, cursor);

        // 한 액션에 실용신양 롤과 도토리 축제 롤이 함께 들어있으면(둘 다 예약돼 있던 경우)
        // 이 시점엔 실용신양 롤이 이미 끝나 있다(server/engine/drawCard.ts 순서상 항상
        // 실용신양이 먼저) — 완료된 "N/N" 배지가 도토리 배지와 같은 자리에 겹쳐 남지
        // 않도록 여기서 지운다.
        sched(() => setSheepProgress(null), cursor);

        if (ev.count >= 5) {
          const level = ev.count;
          sched(() => {
            setLeafParticleCount(level >= 12 ? 8 : 4);
            sched(() => setLeafParticleCount(0), 3000);
          }, cursor);
        }

        // "도토리 축제 효과! 랜덤 뽑기 N회!" — 축제로 예약해둔 뽑기가 지금 소모됨을 예고한다.
        {
          const loadedId = ++floatIdCounter;
          const count = ev.count;
          sched(() => {
            setFestivalLoaded({ id: loadedId, count });
            schedPersistent(() => {
              setFestivalLoaded(prev => (prev?.id === loadedId ? null : prev));
            }, SHEEP_LOADED_DUR);
          }, cursor);
        }
        continue;
      }
    }

    // ── Pass 1.5: 짝이 맞아 정산되는 동물들을 순서대로 재생 ─────────────────
    // 서버는 sheep→rabbit→mermaid→tiger 순으로 정산하지만, 화면에는 항상
    // 양→토끼→호랑이→인어 순으로 보여주고, 각 정산 사이엔 이전 정산의 애니메이션이
    // 끝난 직후 바로 이어지도록 짧은 여백만 둔다. 이번 액션에서 짝이 맞지 않은
    // 동물은 건너뛴다.
    {
      type CollectEvent = Extract<ClientGameEvent, { type: 'collect' }>;
      const collectEvents = lastEvents.filter((e): e is CollectEvent => e.type === 'collect');

      const SETTLE_ORDER: Animal[] = ['sheep', 'rabbit', 'tiger', 'mermaid'];

      const groups = SETTLE_ORDER.map(animal => ({
        animal,
        events: collectEvents.filter(e => e.animal === animal),
      }));

      cursor = Math.max(cursor, lastDrawEndCursor + EMPTY_GAP);
      let hasPlayedGroup = false;

      for (const group of groups) {
        if (group.events.length === 0) continue;
        if (hasPlayedGroup) cursor += COLLECT_GROUP_GAP;
        hasPlayedGroup = true;

        for (const ev of group.events) {
          const { team, animal, exp, cardIds } = ev;
          const flashKey = `${team}:${animal}`;
          const flashId = ++floatIdCounter;
          const at = cursor;
          const shakeId = ++floatIdCounter;

          addCaption(`${ANIMAL_INFO[animal].short} 페어!`, 'pair', at, {
            stackAnimal: animal,
            anchorCardId: cardIds[cardIds.length - 1],
          });

          // 서버 exp에는 이 페어의 exp가 이미 반영돼 있다 — 카드가 실제로 도착할 때까지는
          // 그만큼을 화면에서 가려서 보여준다. 이 가림(exp 크레딧)은 렌더 도중(위쪽
          // lastEventsForCreditRef 블록)에 이미 동기적으로 걸려 있으므로 여기서는 다시
          // 걸지 않는다 — 아래에서는 도착 시점에 그 가림을 걷는 것만 담당한다.

          // 1) 카드가 스택에 다 모인 뒤, 짝이 맞았는지 "확인하듯" 스택 전체가 흔들린다.
          sched(() => {
            setShakingPile({ id: shakeId, animal });
            sched(() => setShakingPile(prev => (prev?.id === shakeId ? null : prev)), SHAKE_CHECK_DUR);
          }, at);

          // 2) 흔들기가 끝난 뒤에야 팀 쪽으로 날아가기 시작한다.
          const flingAt = at + SHAKE_CHECK_DUR;
          sched(() => {
            setCollectingCardIds(prev => new Set([...prev, ...cardIds]));
          }, flingAt);

          // 3) 날아가기까지 완전히 끝나 카드가 팀 칸에 도착한 뒤에야 — 스택에서 완전히
          // 제거하고, 팀 패널 숫자도 이제서야 올리고(경험치 반영이 카드가 실제로 도착하는
          // 순간과 맞아떨어지도록), 팝 강조도 이때 함께 재생한다.
          sched(() => {
            setCollectingCardIds(prev => {
              const next = new Set(prev);
              cardIds.forEach(id => next.delete(id));
              return next;
            });
            setRevealedCardIds(prev => {
              const next = new Set(prev);
              cardIds.forEach(id => next.delete(id));
              return next;
            });
            // 이 페어의 몫만 걷는다 — 같은 칸에 싹쓸이 보너스·무작위 경험치가 함께 가려져 있을 수 있다(그것들은 제 연출 순간에 걷힌다)
            setPendingExpCredit(prev => {
              if (!(flashKey in prev)) return prev;
              const next = { ...prev };
              const left = next[flashKey] - exp;
              if (left > 0) next[flashKey] = left;
              else delete next[flashKey];
              return next;
            });
            setScoreFlash(prev => new Map([...prev, [flashKey, flashId]]));
            sched(() => {
              setScoreFlash(prev => {
                const next = new Map(prev);
                if (next.get(flashKey) === flashId) next.delete(flashKey);
                return next;
              });
            }, SCORE_FLASH_DUR);
          }, flingAt + COLLECT_FLING_DUR);

          cursor = flingAt + COLLECT_FLING_DUR + 80;
        }
      }
    }

    // ── 싹쓸이: 짝이 다 날아가 필드가 빈 순간 "싹쓸이!" — 보너스 경험치가 이때 오르고, 이어 새 카드가 한 장씩 깔린다. ────
    // 카드에 관한 일이라 짝 효과(Pass 1.6)보다 먼저 재생한다(서버 room.ts의 settleTimelineMs도 같은 순서로 센다).
    {
      const sweepEv = lastEvents.find((e): e is Extract<ClientGameEvent, { type: 'sweep' }> => e.type === 'sweep');
      if (sweepEv) {
        const at = cursor;
        const id = ++floatIdCounter;
        const { team, bonus, cards } = sweepEv;
        sched(() => {
          setSweepBanner({ id, team, bonus });
          playRandomSound('bomb');
          setScreenShakeLevel(2);
          sched(() => setScreenShakeLevel(0), SHAKE_PULSE_DUR);
          setPendingExpCredit(prev => {
            const next = { ...prev };
            ANIMALS.forEach(a => {
              const key = deltaKeyOf(team, a);
              const left = (next[key] ?? 0) - bonus[a];
              if (left > 0) next[key] = left;
              else delete next[key];
            });
            return next;
          });
          const flashes = ANIMALS.map(a => [deltaKeyOf(team, a), ++floatIdCounter] as const);
          setScoreFlash(prev => new Map([...prev, ...flashes]));
          sched(() => {
            setScoreFlash(prev => {
              const next = new Map(prev);
              flashes.forEach(([key, fid]) => {
                if (next.get(key) === fid) next.delete(key);
              });
              return next;
            });
          }, SCORE_FLASH_DUR);
        }, at);
        cards.forEach((card, i) => {
          sched(() => {
            setNewCardId(card.id);
            setRevealedCardIds(prev => (prev.has(card.id) ? prev : new Set(prev).add(card.id)));
            playRandomSound('card');
            sched(() => setNewCardId(prev => (prev === card.id ? null : prev)), REACTION_DUR);
          }, at + SWEEP_BANNER_DUR + i * SWEEP_CARD_STEP);
        });
        const endsAt = at + SWEEP_BANNER_DUR + cards.length * SWEEP_CARD_STEP + SWEEP_TAIL;
        sched(() => setSweepBanner(prev => (prev?.id === id ? null : prev)), endsAt);
        cursor = endsAt;
      }
    }

    // ── Pass 1.6: 행동 발동(skillApplied) — 보통은 정산과는 별개 액션(선택 응답)에서 하나만 온다.
    // 카드 강화 판은 짝이 맞는 순간 그 카드의 효과가 저절로 발동해(pair) 뽑기 액션 안에 여러 개가 실릴 수 있다 — 정산 연출이 끝난 뒤
    // 차례로 재생한다(캡션 앞에 "페어 효과!").
    // 동물마다 원래 있었던 전용 연출을 그대로 재생한다. "다음 기회를 노리기"(수동 패스,
    // skillPassed)는 더 이상 큰 캡션으로 알리지 않는다 — 스킬을 안 썼을 때는 화면에
    // 아무것도 안 뜨는 편이 낫다는 판단(해설판 로그 줄만 남는다).
    {
      const skillEvs = lastEvents.filter((e): e is Extract<ClientGameEvent, { type: 'skillApplied' }> => e.type === 'skillApplied');
      const lastEffect = skillEvs.filter(e => e.level > 0).at(-1);

      for (const skillEv of skillEvs) {
        if (skillEv.level <= 0) continue;
        const { team, animal, myHpDelta, oppHpDelta, multiplierAfter, extraDrawsQueued } = skillEv;
        // 특허랑이의 대상은 서버가 알려준 값을 그대로 쓴다(개인전). 팀전 이벤트에는 target이 없으니
        // 이벤트가 알려주는 편 중 나 아닌 쪽이 상대다 — 화면이 "반대편"을 스스로 뒤집어 구하지 않는다.
        const opp: SideId = skillEv.target ?? Object.keys(skillEv.hpAfter).find(s => s !== team) ?? team;
        // 이로운 효과를 받는 사람 — 강화전 팀전은 고른 아군, 그 밖에는 쓴 사람
        const to: SideId = skillEv.ally ?? team;
        // 판을 끝내는 기술이면 마무리 연출이 그 소리(특허랑이 발톱)를 터지는 순간에 맞춰 이미 틀었다
        const finishing = playFinisherBefore(skillEv);
        const at = cursor;
        // 개인전 3명+ — 맞는 사람을 잠깐 오른쪽에 세운다(attackFocus). 1:1(편 둘)은 언제나 화면에 둘 다 있다
        const multiSide = Object.keys(skillEv.hpAfter).length > 2;

        // 큰 캡션은 이제 캐치프레이즈("실용신양의 힘!" 류) 대신, 스킬 선택 패널
        // (SkillChoiceBar)의 노란 글씨와 같은 내용을 그대로 보여준다 — "무슨 효과인지"를
        // 바로 알 수 있게 하기 위함. SkillChoiceBar의 effectParts 조합과 반드시 같은
        // 문구를 써야 한다(다른 곳에서 문구를 바꾸면 여기도 맞춰야 함).
        const effectParts: string[] = [];
        if (extraDrawsQueued > 0) effectParts.push(`다음 턴 카드 +${extraDrawsQueued}회`);
        if (myHpDelta > 0) effectParts.push(`${skillEv.ally ? '' : '내 '}체력 +${myHpDelta}`);
        if (oppHpDelta < 0) effectParts.push(`상대 체력 ${oppHpDelta}`);
        if (animal === 'mermaid') effectParts.push(`다음 행동 ×${multiplierAfter}`);
        if (skillEv.oppMultiplierCut) effectParts.push(`상대 배율 -${skillEv.oppMultiplierCut}`);
        if (skillEv.randomExp) {
          const r = skillEv.randomExp;
          effectParts.push(`${SKILL_TITLE[r.animal]} 경험치 +${r.amount}`);
        }
        if (skillEv.oppDivisor) effectParts.push(`상대 효과 ÷${skillEv.oppDivisor}${skillEv.oppDivisorTurns ? `(${skillEv.oppDivisorTurns}턴)` : ''}`);
        for (const c of skillEv.cooldownCuts ?? []) {
          effectParts.push(`${SKILL_TITLE[c.animal]} 쿨타임 ${c.after === 0 ? '초기화' : `-${c.before - c.after}턴`}`);
        }
        if (skillEv.cleanse) {
          const c = skillEv.cleanse;
          effectParts.push(`${c.kind === 'bleed' ? '출혈' : '효과 감소'} ${c.after === 0 ? '정화' : `-${c.before - c.after}턴`}`);
        }
        if (skillEv.regenAdded?.turns) effectParts.push(`지속 회복 +${skillEv.regenAdded.turns}턴`);
        if (skillEv.bleedAdded?.turns) effectParts.push(`출혈 +${skillEv.bleedAdded.turns}턴`);
        if (skillEv.evadeAdded) effectParts.push(`회피 ${skillEv.evadeAdded}%`);
        // 상대가 디자인어 Lv.Max의 회피로 피했다 — 상대에게 거는 것은 하나도 들지 않았다
        if (skillEv.evaded) effectParts.push('상대가 피했다!');
        if (skillEv.healCutAdded) effectParts.push(skillEv.healCutAdded.pct >= 100 ? '상대 회복 금지' : `상대 회복 -${skillEv.healCutAdded.pct}%`);
        if (skillEv.shieldCutAdded) effectParts.push(`상대 보호막 획득 -${skillEv.shieldCutAdded.pct}%`);
        if (skillEv.purged) effectParts.push('상대의 이로운 효과 제거');
        if (skillEv.divisorUsed) effectParts.push(`(÷${skillEv.divisorUsed} 적용)`);
        if (skillEv.healCutUsed) effectParts.push(`(회복 -${skillEv.healCutUsed}% 적용)`);
        if (skillEv.shieldCutUsed) effectParts.push(`(보호막 -${skillEv.shieldCutUsed}% 적용)`);
        const overText = skillEv.overMultiplier ? `Max ×${skillEv.overMultiplier}! ` : '';
        const toText = skillEv.ally ? `${gameState?.teamNames[skillEv.ally] ?? '팀원'}에게 ` : '';
        addCaption(`${skillEv.pair ? '페어 효과! ' : ''}${toText}${overText}${effectParts.join(', ')}`, 'effect', at, { team });

        sched(() => {
          // 배율·추가 뽑기 가림을 이 효과만큼 푼다 — 마지막 효과면 통째로 걷어 서버 진실로 맞춘다(위 teamPatch)
          // 지속 효과 묶음은 이 효과 직후의 값으로 — 뒤에 지속 효과(enhanceTick)가 남아 있을 수 있어 여기서 걷지 않는다(타임라인 끝에서 걷는다)
          // 특허랑이는 발톱이 닿는 순간에 바꾼다(아래) — 보호막 띠가 그때 깨지고 깨지는 소리(ShieldGauge)도 그때 난다
          if (skillEv.status && animal !== 'tiger') setStatusPatch(skillEv.status);
          if (skillEv === lastEffect) {
            setTeamPatch({});
          } else {
            setTeamPatch(prev => {
              const next = { ...prev };
              // 디자인어는 받는 사람의 배율을 키우고, 그 밖의 **고른** 기술은 쓴 사람의 배율을 소모한다(짝 효과는 건드리지 않는다)
              const multiplied = animal === 'mermaid' ? to : team;
              if (next[multiplied] && !(skillEv.pair && animal !== 'mermaid')) {
                next[multiplied] = { ...next[multiplied], pendingMultiplier: animal === 'mermaid' ? multiplierAfter : 1 };
              }
              if (next[to]) next[to] = { ...next[to], pendingExtraDraws: next[to].pendingExtraDraws + extraDrawsQueued };
              const cut = skillEv.oppMultiplierCut;
              if (cut && next[opp]) next[opp] = { ...next[opp], pendingMultiplier: Math.max(1, next[opp].pendingMultiplier - cut) };
              // 특허랑이 Lv.Max — 상대의 배율 · 다음 턴 추가 뽑기를 이 순간 걷는다
              if (skillEv.purged && next[opp]) next[opp] = { pendingMultiplier: 1, pendingExtraDraws: 0 };
              return next;
            });
          }
          // 이모티콘은 **고른** 기술만 — 카드 강화의 짝 효과까지 띄우면 기술을 고른 순간 짝 맞은 카드들의 얼굴이 함께 떠
          // 무엇을 썼는지 가려진다(2026-10-30 요청 — 내가 사용한 기술카드의 이모티콘만)
          const gs = gameStateRef.current;
          if (gs && !skillEv.pair) {
            addEmoticon(team, gs.teams[team].playerIndex, emoticonFile(animal, 'happy'), at);
          }
          // 카드 강화 — Lv.Max 별도 배수가 ×1로 돌아간 것을 이제야 드러낸다(위 음수 가림). ⚠️ 아래 무작위 경험치보다 **먼저** 푼다 —
          // 실용신양이 자기 자신에게 레벨을 더했으면 같은 칸에 둘이 겹쳐 있고, 그쪽의 Math.max(0, …)가 음수 몫까지 지워 버린다.
          if (skillEv.overMultiplier && skillEv.expSpent > 0) {
            const key = deltaKeyOf(team, animal);
            const spent = skillEv.expSpent;
            setPendingExpCredit(prev => ({ ...prev, [key]: (prev[key] ?? 0) + spent }));
          }
          // 카드 강화 — 실용신양의 무작위 카드 경험치 · 레벨(Lv.6+)을 이제야 드러낸다(위 pendingExpCredit)
          const bonus = skillEv.randomExp;
          if (bonus) {
            const key = deltaKeyOf(to, bonus.animal);
            setPendingExpCredit(prev => ({ ...prev, [key]: Math.max(0, (prev[key] ?? 0) - bonus.amount) }));
            addFloat(`${SKILL_TITLE[bonus.animal]} +${bonus.amount}`, to, 'bonus');
          }
          // 기술을 쓴 카드에 붙는 경험치(useExp · 도토리 expProc) — 실용신양 · 싹쓸이처럼 이 순간 떠오르고 그 칸이 번쩍인다(2026-11-07)
          const useGain = (skillEv.useExp ?? 0) + (skillEv.expProc ?? 0);
          if (useGain > 0) {
            const key = deltaKeyOf(team, animal);
            setPendingExpCredit(prev => ({ ...prev, [key]: Math.max(0, (prev[key] ?? 0) - useGain) }));
            addFloat(`${SKILL_TITLE[animal]} +${useGain}`, team, 'bonus');
            const fid = ++floatIdCounter;
            setScoreFlash(prev => new Map(prev).set(key, fid));
            sched(() => setScoreFlash(prev => {
              if (prev.get(key) !== fid) return prev;
              const next = new Map(prev);
              next.delete(key);
              return next;
            }), SCORE_FLASH_DUR);
          }
          // 이 효과의 체력 변화를 이제야 드러낸다(위 pendingHpCredit) — 특허랑이는 발톱이 닿는 순간(아래)
          const revealHp = () =>
            setPendingHpCredit(prev => {
              const next = { ...prev };
              next[to] = (next[to] ?? 0) - myHpDelta;
              next[opp] = (next[opp] ?? 0) - oppHpDelta;
              return next;
            });
          if (animal !== 'tiger') revealHp();
          // 강화전 팀전 — 효과를 받는 아군의 카드를 그동안 맨 위에 세운다(더미 밑이면 연출이 갈 곳이 없다)
          if (skillEv.ally) focusFor(skillEv.ally, EFFECT_DUR);

          // 회복 · 보호막 생김(2026-12-05 요청) — 받는 사람이 나면 화면(GuardFxLayer), 아니면 그 사람의 정보 카드(CardFx).
          // 보호막은 회복과 따로 센다(체력이 가득 차 회복이 0이어도 보호막은 생긴다). 둘 다면 회복 뒤에 보호막이 뜬다
          const healed = animal === 'rabbit' && myHpDelta > 0;
          const shielded = (skillEv.shieldAdded ?? 0) > 0;
          if (healed) addGuardFx(to, 'heal');
          if (shielded) addGuardFx(to, 'shield', healed ? GUARD_SHIELD_AFTER : 0);
          // 개인전 3명+ — 회복한 사람의 카드를 그동안 맨 위에(내 카드면 forced가 상대 목록에 없어 그대로다)
          if ((healed || shielded) && multiSide && !skillEv.ally) focusFor(to, EFFECT_DUR);

          if (animal === 'rabbit') {
            // 상표토끼 — 보드 여기저기서 토끼떼가 우르르 체력 구슬로 달려가는 연출
            playRandomSound('rabbit');
            if (myHpDelta > 0) {
              pulseHp(to, 'gain');
              const flightId = ++floatIdCounter;
              setRabbitFlights(prev => [...prev, { id: flightId, team: to }]);
              sched(() => setRabbitFlights(prev => prev.filter(f => f.id !== flightId)), RABBIT_FLIGHT_DUR);
              addFloat(`+${myHpDelta}`, to, 'bonus');

              // 토끼떼가 "상대"에게 압박을 주는 연출은 상대가 한 편뿐일 때만 성립한다 — 개인전(3명 이상)에서는
              // 누구를 압박하는 것인지 정해져 있지 않으므로 건너뛴다.
              if (Object.keys(skillEv.hpAfter).length === 2) {
                setRabbitPressure({ sourceTeam: team, targetTeam: opp });
                sched(() => setRabbitPressure(null), RABBIT_PRESSURE_DUR);
              }
            }
          } else if (animal === 'mermaid') {
            // 디자인어 — 큰 인어 팝업. 즉시 체력 변화는 없고 다음 행동의 배율만 키운다.
            playRandomSound('mermaid');
            setMermaidPopup({ team });
            sched(() => setMermaidPopup(null), MERMAID_POPUP_DUR);
            addFloat(`×${multiplierAfter}`, to, 'bonus');
          } else if (animal === 'tiger') {
            // 특허랑이 — 공격자 반동 → 맞는 사람의 정보 카드에 할퀴기(ClawMarks, 2026-12-05 요청), 양쪽 체력이 동시에 움직인다.
            // 화면 전체의 발톱 · 붉은 가장자리 · 화면 흔들림은 **내가 맞을 때만**이다 — 레이아웃이 tigerSlash.onTeam을 내 편과 견준다(TigerClawLayer).
            setTigerRecoil({ attackerTeam: team });
            sched(() => setTigerRecoil(null), TIGER_RECOIL_DUR);
            sched(() => {
              // 개인전 3명+ — 반동은 공격자의 카드에서 보이고, 발톱이 닿는 순간 맞는 사람의 카드로 바꿨다가 여운 뒤 돌아온다(attackFocus).
              // 끝나는 시각은 공격 시작부터 세던 때와 같다 — 서버 연출 유예(settleTiming)는 그대로다
              if (multiSide) focusFor(opp, TIGER_HIT_DUR + 80 + ATTACK_FOCUS_LINGER_MS);
              // 보호막(2026-12-05 요청) — 막고 남았으면 block(보호막 아이콘 · 빛 두 번), 깨졌으면 break(깨진 방패 · 번쩍 · 파편)
              const absorbed = !skillEv.evaded && (skillEv.shieldAbsorbed ?? 0) > 0;
              const guard = !absorbed ? null : (skillEv.status?.shield?.[opp] ?? 0) > 0 ? 'block' : 'break';
              setTigerSlash({ onTeam: opp, guard, hurt: oppHpDelta < 0 });
              // 한 박자 뒤에 — 3명+는 바로 위 focusFor로 오른쪽 체력 막대가 맞는 사람의 것으로 새로 그려진다. 같은 커밋에 보호막이 0이 되면
              // 새 막대가 처음부터 0으로 그려져 깨짐(조각 · 깨지는 소리)을 못 본다. 먼저 옛 값으로 그려진 뒤 깎이게 한다
              if (skillEv.status) { const st = skillEv.status; sched(() => setStatusPatch(st), 0); }
              revealHp();
              // 소리 — 보호막이 있는 상대를 할퀴면 shield_slash(발톱 소리 대신), 막고 남았으면 shield_impact_* 하나를 더한다.
              // 깨지면 보호막 띠(ShieldGauge)가 0이 되는 이 순간 깨지는 소리를 낸다 — 여기서 또 틀면 두 번 울린다
              if (!finishing) {
                if (!guard) playRandomSound('tiger');
                else {
                  playRandomSound('shield_slash');
                  if (guard === 'block') sched(() => playRandomSound('shield_impact'), 90);
                }
              }
              sched(() => setTigerSlash(null), TIGER_HIT_DUR);
              if (oppHpDelta < 0) {
                pulseHp(opp, 'loss');
                if (myHpDelta > 0) pulseHp(team, 'gain');
                addFloat(`${oppHpDelta}`, opp, 'penalty');
              }
              // 디자인어 Lv.Max의 회피 — 발톱이 닿는 순간 대상 쪽에 "회피!"
              if (skillEv.evaded) addFloat('회피!', opp, 'bonus');
            }, TIGER_RECOIL_DUR);
          } else {
            // 실용신양 — 즉시 체력 변화는 없지만, "메~"를 한 번만 틀면 임팩트가 약해서
            // 2~3번 랜덤으로 이어 틀어 존재감을 키운다.
            playRandomSoundSequence('sheep', 2 + Math.floor(Math.random() * 2), 180, 'card');
          }
        }, at);

        cursor = animal === 'tiger'
          ? at + TIGER_RECOIL_DUR + TIGER_HIT_DUR + 80 + (multiSide ? ATTACK_FOCUS_LINGER_MS : 0)
          : at + EFFECT_DUR;
      }
    }

    // ── 순위("n위 확정!", 개인전)와 출혈 · 지속 회복(카드 강화)은 **서버가 보낸 순서 그대로** 재생한다(2026-10-31). ────
    // 둘을 따로 돌리면 순위가 모두 먼저 떠서, 출혈로 체력이 0이 되는 판에서 "탈락"이 체력이 내려가기도 전에 보였다("승/패가 선반영").
    // 서버는 기술 → (그 기술로 정해진 순위) → 차례를 마칠 때의 출혈 · 회복 → (그것으로 정해진 순위) 순으로 싣는다(turnManager.advanceTurn).
    // 항복·나가기로 정해진 순위는 기술이 없는 갱신에 실려 오므로 위 재생과 무관하게 여기서 바로 돈다.
    {
      const squadHp = squadHpChanges(lastEvents, null);
      const nameOf = (side: SideId) => gameState?.teamNames[side] ?? '';
      const setRest = (side: SideId, rest: number, restKind?: 'down' | 'reach') =>
        setSquadPatch(prev => prev && { ...prev, rests: { ...prev.rests, [side]: { restKind: restKind ?? prev.rests[side]?.restKind, rest } } });
      // 강화전 팀전 — 게이지 · 휴식 · 순서 · 팀 순위(길이는 shared/timeline.ts, 서버 settleTimelineMs와 같다). 재생했으면 true
      const playSquadEvent = (ev: ClientGameEvent, squads: NonNullable<ClientGameState['squads']>): boolean => {
        const at = cursor;
        if (ev.type === 'squadGauge') {
          const reach = ev.reason === 'reach';
          const name = SQUADS.find(s => s.id === ev.squad)!.name;
          addCaption(
            // 누구인지는 그 사람의 카드가 보여 준다 — 닉네임까지 적으면 폰에서 줄 끝이 잘렸다
            ev.guarded ? `${name} 게이지는 그대로` : `${name} 게이지 ${reach ? '+1' : '−1'}`,
            'effect', at, { team: ev.side, durationOverride: SQUAD_GAUGE_DUR });
          sched(() => {
            focusFor(ev.side, SQUAD_GAUGE_DUR);
            setSquadPatch(prev => prev && { ...prev, gauges: { ...prev.gauges, [ev.squad]: ev.gauge } });
            setRest(ev.side, ev.rest, ev.reason);
            if (ev.status) setStatusPatch(ev.status);
            setPendingHpCredit(prev => {
              const next = { ...prev };
              for (const c of squadHp.get(ev) ?? []) next[c.side] = (next[c.side] ?? 0) - c.delta;
              return next;
            });
          }, at);
          cursor = at + SQUAD_GAUGE_DUR;
        } else if (ev.type === 'restReduced') {
          addCaption(`${nameOf(ev.by)}의 목표 달성 — 쉬는 팀원의 휴식이 줄었어요`, 'effect', at, { team: ev.by });
          sched(() => ev.changes.forEach(c => setRest(c.side, c.rest)), at);
          cursor = at + SQUAD_REST_DUR;
        } else if (ev.type === 'restSkipped') {
          addCaption(`${nameOf(ev.side)} 휴식 — ${ev.rest > 0 ? `${ev.rest}번 더 쉬어요` : '다음 차례에 돌아와요'}`, 'effect', at, { team: ev.side });
          sched(() => {
            focusFor(ev.side, SQUAD_REST_DUR);
            setRest(ev.side, ev.rest);
          }, at);
          cursor = at + SQUAD_REST_DUR;
        } else if (ev.type === 'orderChanged') {
          addCaption('차례 순서가 바뀌었어요', 'effect', at);
          sched(() => setOrderSpin(true), at);
          cursor = at + ORDER_ROULETTE_MS;
          sched(() => setOrderSpin(false), cursor);
        } else if (ev.type === 'squadFinished') {
          const sides = squads[ev.squad]?.sides ?? [];
          const id = ++floatIdCounter;
          sched(() => {
            setRankBanner({ id, team: sides[0], squad: ev.squad, rank: ev.rank, reason: SQUAD_FINISH_REASON[ev.reason] });
            setHiddenFinish(prev => prev.filter(s => !sides.includes(s)));
            sched(() => setRankBanner(prev => (prev?.id === id ? null : prev)), RANK_BANNER_DUR);
          }, at);
          cursor = at + RANK_BANNER_DUR;
        } else return false;
        return true;
      };
      for (const ev of lastEvents) {
        if (ev.type === 'ranked') {
          const at = cursor;
          const id = ++floatIdCounter;
          sched(() => {
            setRankBanner({ id, team: ev.team, rank: ev.rank, reason: ev.reason });
            // 이제 이 편의 "n위 · 승리/탈락"을 드러낸다(위 hiddenFinish)
            setHiddenFinish(prev => {
              const i = prev.indexOf(ev.team);
              return i < 0 ? prev : [...prev.slice(0, i), ...prev.slice(i + 1)];
            });
            sched(() => setRankBanner(prev => (prev?.id === id ? null : prev)), RANK_BANNER_DUR);
          }, at);
          cursor = at + RANK_BANNER_DUR;
          continue;
        }
        if (gameState?.squads && playSquadEvent(ev, gameState.squads)) continue;
        if (ev.type !== 'enhanceTick') continue;
        const finishing = playFinisherBefore(ev);
        const at = cursor;
        const bleed = ev.kind === 'bleed';
        const left = ev.turnsLeft > 0 ? ` (남은 ${ev.turnsLeft}턴)` : '';
        const cut = ev.healCutUsed ? ` (회복 -${ev.healCutUsed}% 적용)` : '';
        addCaption(bleed ? `출혈! 체력 -${ev.amount}${left}` : `지속 회복! 체력 +${ev.amount}${left}${cut}`, 'effect', at, { team: ev.team });
        // 지속 회복에서 생긴 보호막(도토리 카드) — 그 순간 보호막 연출(TICK_DUR 안에 끝난다)
        if ((ev.shieldAdded ?? 0) > 0) sched(() => addGuardFx(ev.team, 'shield'), at);
        sched(() => {
          setStatusPatch(ev.status);
          const delta = bleed ? -ev.amount : ev.amount;
          setPendingHpCredit(prev => ({ ...prev, [ev.team]: (prev[ev.team] ?? 0) - delta }));
          if (ev.amount > 0) {
            pulseHp(ev.team, bleed ? 'loss' : 'gain');
            addFloat(bleed ? `-${ev.amount}` : `+${ev.amount}`, ev.team, bleed ? 'penalty' : 'bonus');
            // 효과음 — 출혈 bleed.mp3 / 지속 회복 heal.mp3(public/sounds). 이 회복이 판을 끝냈으면 마무리 연출이 이미 heal을 냈다.
            if (bleed || !finishing) playRandomSound(bleed ? 'bleed' : 'heal');
          }
          const id = ++floatIdCounter;
          setDotPulse(prev => new Map([...prev, [ev.team, { id, kind: ev.kind }]]));
          sched(() => setDotPulse(prev => {
            if (prev.get(ev.team)?.id !== id) return prev;
            const next = new Map(prev);
            next.delete(ev.team);
            return next;
          }), TICK_DUR);
        }, at);
        cursor = at + TICK_DUR;
      }
    }

    // ── festival은 턴 전환 이벤트라 위 재생이 모두 끝난 뒤에 이어 재생한다. ────
    // 카드 강화 판은 첫 도토리 카드 고르기가 열리는 순간이 축제 시작이다 — 고르기 창은 이 안내가 끝난 뒤에 뜬다(isSettling)
    const acornStart = lastEvents.some(e => e.type === 'acornOffer' && e.no === 1);
    const festivalEv = acornStart || lastEvents.some(e => e.type === 'festival');
    if (festivalEv) {
      const at = cursor;
      sched(() => {
        setFestivalFlash(true);
        setFestivalBurst(true);
        playRandomSoundSequence('bomb', 3);
        sched(() => setFestivalFlash(false), 600);
        sched(() => setFestivalBurst(false), FESTIVAL_BURST_DUR);

        // "이제부터 K턴마다 N회!" — 이 방에 실제로 적용되는 규칙(방장이 정한 설정값)을
        // 그대로 보여준다. 참고용 상수가 아니라 항상 gameState.settings에서 읽는다.
        if (gameState) {
          const infoId = ++floatIdCounter;
          setFestivalStartInfo({
            id: infoId,
            drawCount: gameState.settings.festivalDrawCount,
            increaseInterval: gameState.settings.festivalDrawIncreaseInterval,
            enhance: !!gameState.enhance,
          });
          sched(() => setFestivalStartInfo(prev => (prev?.id === infoId ? null : prev)), FESTIVAL_START_INFO_DUR);
        }
      }, at);
      cursor = at + (acornStart ? FESTIVAL_START_INFO_DUR : FESTIVAL_DUR);
    }

    // ── 체력 즉시 승패(gameEnd, reason=knockout)는 마지막에 "결정타!" 강조와 함께 재생한다. ──
    const gameEndEv = lastEvents.find((e): e is Extract<ClientGameEvent, { type: 'gameEnd' }> => e.type === 'gameEnd');
    if (gameEndEv && gameEndEv.reason === 'knockout' && gameEndEv.winner !== 'draw') {
      const at = cursor;
      const winner = gameEndEv.winner;
      const loser: SideId = winner === 'A' ? 'B' : 'A';
      sched(() => {
        setScreenShakeLevel(3);
        sched(() => setScreenShakeLevel(0), SHAKE_PULSE_DUR);
        setDecisiveHit({ winner });
        sched(() => setDecisiveHit(null), DECISIVE_HIT_DUR);
      }, at);

      // 진 팀 프로필 옆으로 네 동물이 차례차례 좌절하는 얼굴을 띄운다 — 결정타 한 방에
      // 무너졌다는 게 한눈에 보이도록. 겹치지 않게 아래로 한 칸씩 쭈루룩 쌓인다.
      // 다른 이모티콘과 달리 persist라 저절로 사라지지 않는다 — 이긴 쪽이 그 망연자실한
      // 네 얼굴을 그대로 보면서 종료 화면으로 넘어가도록.
      // 앵커는 진 팀의 현재 차례 플레이어(방금 수를 둔 건 이긴 쪽이다). 게임이 이미
      // 끝나 이 값이 더 바뀌지 않으므로, gameStateRef 대신 이 이펙트의 gameState를 쓴다.
      const loserPlayerIndex = gameState?.teams[loser].playerIndex ?? 0;
      ANIMALS.forEach((animal, i) => {
        addEmoticon(
          loser,
          loserPlayerIndex,
          emoticonFile(animal, randomDespairMood()),
          at + DESPAIR_LEAD_MS + i * DESPAIR_STEP_MS,
          { persist: true },
        );
      });

      // 마지막 한 마리가 다 뜨고 여운까지 지나기 전에는 종료 화면으로 넘어가지 않는다.
      const despairEndsAt =
        DESPAIR_LEAD_MS + (ANIMALS.length - 1) * DESPAIR_STEP_MS + DESPAIR_ENTER_MS + DESPAIR_LINGER_MS;
      cursor = at + Math.max(DECISIVE_HIT_DUR, despairEndsAt);
    }

    // ── 정산 연출이 여기서 끝난다 — 이 시점에야 비로소 화면상의 턴을 실제 서버 상태로 넘긴다. ──
    if (gameState) {
      pendingFlipRef.current = { team: gameState.activeTeam, playerIndex: gameState.activePlayerIndex };
    }
    sched(() => {
      setIsSettling(false);
      const latest = gameStateRef.current;
      if (latest) {
        setDisplayedActiveTeam(latest.activeTeam);
        setDisplayedActivePlayerIndex(latest.activePlayerIndex);
      }
      pendingFlipRef.current = null;
      // 턴이 실제로 넘어가는 이 시점에는 "방금 맞았다/공격했다" 류의 일회성 타격
      // 연출이 전부 걷혀 있어야 한다 — 각자 자기 타이머로도 지워지지만, 혹시라도
      // 늦게 남아있는 게 있다면 여기서 확실하게 마무리한다.
      setTigerSlash(null);
      setGuardFx([]);
      setTigerRecoil(null);
      setAttackFocus(null);
      setRabbitPressure(null);
      setHpPulse(EMPTY_HP_PULSE_MAP);
      setStatusPatch(null);
      setSquadPatch(null);
      setPendingHpCredit({}); // 반사 · 쓰러짐 방지의 몫은 따로 푸는 순간이 없다 — 남겨 두면 다음 액션까지 체력이 어긋나 보인다
      setDotPulse(EMPTY_DOT_PULSE_MAP);
      setHiddenFinish(EMPTY_SIDES);
    }, cursor);

    return () => {
      timersRef.current.forEach(clearGameTimeout);
      timersRef.current = [];
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastEvents]);

  // (이전에는 여기서 "게임이 phase:'ended'로 바뀌면 isSettling이 이미 false일 때 남은
  // 타이머를 정리"하는 이펙트가 있었다. 하지만 gameState와 lastEvents는 같은 커밋에서
  // 함께 갱신되므로, 그 이펙트가 읽는 isSettling은 "이번 커밋에서 위 메인 이펙트가 막
  // setIsSettling(true)로 바꾸려는 값"이 아니라 "그 전 렌더의(대개 false인) 값"이었다 —
  // 즉 knockout으로 게임이 끝나는 바로 그 순간 이 이펙트가 방금 예약된 결정타 타임라인의
  // 타이머까지 통째로 지워버려, isSettling이 다시는 false로 내려가지 않고 화면이
  // GameLayout에 멈춰버리는 레이스 컨디션이 있었다(사운드만 바뀌고 결과 화면이 안 뜨는
  // 버그의 원인). 재접속으로 이미 끝난 게임에 들어오는 경우는 위쪽의 "lastEvents가 빈
  // 상태 갱신" 이펙트가 isSettling(false)을 직접 세팅해 처리하므로, 이 별도 정리
  // 이펙트는 애초에 불필요했다 — 제거한다.

  // 실제로 화면에 그릴 카드 목록 — revealedCardIds에 있는 카드만, id(=뽑힌 순서)
  // 오름차순으로 정렬해 동물별로 묶는다. 원본 데이터는 gameState가 아니라
  // cardCacheRef에서 가져온다.
  //
  // ⚠️ **캐시가 바뀌었을 때도 다시 만들어야 한다(cardCacheVersion).** 짝이 맞아 날아갈
  //    방향과 목적지는 카드 객체의 `collectedBy`로 정하는데(AnimalStackArea·StackCardView),
  //    예전에는 revealedCardIds가 바뀔 때만 다시 만들어서 **정산 전의 옛 객체**(collectedBy
  //    null)를 그대로 들고 날렸다. 그러면 방향은 'right', 목적지 칸도 못 찾아 폴백 좌표로
  //    — 누가 가져갔든 **무조건 오른쪽 아래**로 날아간다.
  //    일반 게임에서는 드러나지 않았다: 짝을 맞추는 카드가 **같은 액션 안에서** 새로 뽑혀
  //    revealedCardIds에 더해지므로, 그때 목록이 새 객체로 다시 만들어졌다. 시연은 짝이
  //    맞으면 멈췄다가 [계속]으로 정산만 따로 보내는데(뽑기와 정산이 다른 액션), 그 액션에는
  //    새로 드러나는 카드가 없어 목록이 옛 객체 그대로 남았다.
  //    새 객체로 바꿔도 화면은 달라지지 않는다 — 그리는 데 쓰는 animal·num은 변하지 않고,
  //    collectedBy는 날아가는 순간에만 읽힌다(표시에 쓰지 않는 이유는 AnimalStackArea 주석).
  const stackCards = useMemo(() => {
    const result: Record<Animal, StackedCard[]> = { sheep: [], rabbit: [], mermaid: [], tiger: [] };
    const ids = [...revealedCardIds].sort((a, b) => a - b);
    for (const id of ids) {
      const c = cardCacheRef.current.get(id);
      if (c) result[c.animal].push(c);
    }
    return result;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealedCardIds, cardCacheVersion]);

  // 팀 패널에 실제로 보여줄 경험치 — 항상 서버 진실(gameState.exp)에서 "아직 도착 연출이
  // 끝나지 않은 페어"만큼만 빼서 보여준다(위 pendingExpCredit 설명 참조).
  const displayedExp = useMemo(() => {
    const zero: Record<Animal, number> = { sheep: 0, rabbit: 0, mermaid: 0, tiger: 0 };
    const result: Record<SideId, Record<Animal, number>> = {};
    if (!gameState) return { A: { ...zero }, B: { ...zero } } as Record<SideId, Record<Animal, number>>;
    Object.keys(gameState.teams).forEach(team => {
      result[team] = { ...zero };
      ANIMALS.forEach(animal => {
        const credit = pendingExpCredit[`${team}:${animal}`] ?? 0;
        result[team][animal] = gameState.teams[team].exp[animal] - credit;
      });
    });
    return result;
  }, [gameState, pendingExpCredit]);

  // 화면에 보여줄 체력 — 서버 진실에서 "아직 재생되지 않은 짝 효과"만큼만 뺀다(카드 강화 판만 해당 — 다른 판은 언제나 서버 값 그대로).
  const displayedHp = useMemo(() => {
    const result: Record<SideId, number> = {};
    if (!gameState) return result;
    Object.keys(gameState.teams).forEach(team => {
      result[team] = gameState.teams[team].hp - (pendingHpCredit[team] ?? 0);
    });
    return result;
  }, [gameState, pendingHpCredit]);

  return {
    screenShakeLevel,
    leafParticleCount,
    floatingTexts,
    sheepCombos,
    mainCombo,
    sheepLoaded,
    sheepProgress,
    festivalProgress,
    rabbitFlights,
    rabbitPressure,
    tigerSlash,
    guardFx,
    tigerRecoil,
    attackFocus: attackFocus?.side ?? null,
    mermaidPopup,
    scoreFlash,
    displayedExp,
    displayedHp,
    displayedTeamPatch: teamPatch,
    displayedStatus: statusPatch,
    dotPulse,
    hpPulse,
    festivalFlash,
    festivalBurst,
    festivalStartInfo,
    captions,
    emoticons,
    placeFocusBursts,
    drawSlots,
    bigSlams,
    woolBalls,
    acornBalls,
    festivalLoaded,
    collectingCardIds,
    shakingPile,
    newCardId,
    stackCards,
    displayedActiveTeam,
    displayedActivePlayerIndex,
    isSettling,
    decisiveHit,
    finisher,
    orderSpin,
    rankBanner,
    hiddenFinish,
    sweepBanner,
    displayedSquads: squadPatch,
  };
}
