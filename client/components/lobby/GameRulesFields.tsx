'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { GameMode, GameSettings, SettingsLimits, Team } from 'shared';
import { DEFAULT_SETTINGS, ENHANCE_SETTINGS_LIMITS, SETTINGS_LIMITS } from 'shared';
import { LOBBY_ASSETS } from '@/lib/lobbyAssets';
import { ModeToggle } from './ModeToggle';
import { SeatFace } from './SeatFace';

// 선 플레이어(먼저 시작하는 팀) — 숫자가 아니라 3지선다라 아래 RULE_FIELDS와 따로 그린다.
// 자리 선택과 같은 그림 버튼을 쓴다(팀 1·팀 2는 아예 같은 그림). 글씨가 그림 안에
// 있으므로 라벨은 aria-label로만 싣는다.
const FIRST_TEAM_OPTIONS: { value: GameSettings['firstTeam']; label: string; img: string }[] = [
  { value: 'A', label: '팀 1', img: LOBBY_ASSETS.btnTeamA },
  { value: 'B', label: '팀 2', img: LOBBY_ASSETS.btnTeamB },
  { value: 'random', label: '무작위', img: LOBBY_ASSETS.btnRandom },
];
// 강화전(개인전 방 — 혼자 놀기 강화도 봇과 함께 개인전 대기실을 연다)의 선 플레이어 — 팀이 아니라 **대기실 목록의 순서**다(2026-11-29 요청):
// [앞] = 목록 맨 위 사람부터 차례로 · [뒤] = 맨 아래 사람부터 거꾸로 · 무작위 = 시작할 때 섞는다(서버 initIndividualGame).
// 값은 팀전과 같은 firstTeam('A' · 'B' · 'random')을 그대로 쓴다.
const ENHANCE_FIRST_LABEL: Record<GameSettings['firstTeam'], { face?: string; title: string }> = {
  A: { face: '앞', title: '앞 — 대기실 목록 맨 위부터 차례로' },
  B: { face: '뒤', title: '뒤 — 대기실 목록 맨 아래부터 거꾸로' },
  random: { title: '무작위 — 시작할 때 섞는다' },
};

// label — 줄에 보이는 짧은 이름, title — 툴팁과 폰 입력 창(RuleEditDialog)에 쓰는 전체 설명.
// 숫자 항목만 — firstTeam(3지선다)·skillGrowth(켜기/끄기)는 SETTINGS_LIMITS에 min/max가 없어 따로 그린다.
type NumKey = keyof typeof SETTINGS_LIMITS;
interface RuleField {
  key: NumKey;
  label: string;
  title: string;
  suffix: string;
  hint?: string;
}
// 카드 강화 판의 축제는 "누른 장소의 장수 ×(1 + n)"이라(shared enhanceFestivalMultiplier, 2026-11-02) 두 칸의 이름을 바꿔 보인다
// 카드 강화 판의 도토리 축제 = 도토리 카드 고르기(2026-11-06 — shared/acorn.ts): 시작 턴부터 주기마다 열린다. 축제 횟수 칸은 이 판에서 쓰지 않아 감춘다.
const ENHANCE_FIELD_TEXT: Partial<Record<NumKey, Pick<RuleField, 'label' | 'title' | 'suffix' | 'hint'>>> = {
  festivalTurn: { label: '축제 시작', title: '도토리 축제 시작 턴 — 이 턴부터 도토리 카드를 고른다', suffix: '턴' },
  festivalDrawIncreaseInterval: { label: '축제 주기', title: '도토리 축제 주기 — 이 턴마다 도토리 카드를 한 장 더 고른다', suffix: '턴', hint: undefined },
};
const enhanceField = (f: RuleField): RuleField => ({ ...f, ...ENHANCE_FIELD_TEXT[f.key] });
// 체력(targetScore)도 고르지 않는다 — 서버가 정해진 값으로 덮어쓴다(clampEnhanceSettings, SKILL_TREE_CONCEPT.md §3-5)
const ENHANCE_HIDDEN: NumKey[] = ['festivalDrawCount', 'targetScore'];
// 카드 강화 판 — 기술 카드가 열리는 때(SKILL_TREE_CONCEPT.md §2-5)
const UNLOCK_OPTIONS = [
  { value: 'exp', label: '경험치 채우면' },
  { value: 'start', label: '처음부터' },
] as const satisfies ReadonlyArray<{ value: GameSettings['cardUnlock']; label: string }>;
const UNLOCK_TITLE = '기술 카드 열기 — 경험치를 채우면: 첫 레벨업에 그 카드가 열린다 · 처음부터: 네 카드 모두 바로 쓴다';
// 카드 강화 판의 "기술 카드 증가" 두 칸은 켜기/끄기 줄 아래에 따로 그린다(showSkillGrowth일 때만 — GROWTH_FIELDS)
const RULE_FIELDS: RuleField[] = [
  { key: 'targetScore', label: '목표 점수', title: '목표 점수', suffix: '점' },
  { key: 'festivalTurn', label: '축제 시작', title: '도토리 축제 시작 턴', suffix: '턴' },
  { key: 'festivalDrawCount', label: '도토리 뽑기', title: '도토리 뽑기 횟수', suffix: '회' },
  {
    key: 'festivalDrawIncreaseInterval',
    label: '뽑기 증가 주기',
    title: '뽑기 증가 주기 — 이 턴마다 발동 횟수가 늘어난다',
    suffix: '턴',
    hint: '999 = 재발동 없음',
  },
  { key: 'drawTimeSec', label: '뽑기 시간', title: '동물 뽑기 제한시간', suffix: '초' },
  { key: 'actionTimeSec', label: '행동 시간', title: '행동 선택 제한시간', suffix: '초' },
  { key: 'noActionTimeSec', label: '행동 없을 때', title: '행동할 게 없을 때 제한시간', suffix: '초' },
  {
    key: 'pauseMaxCount',
    label: '일시정지 횟수',
    title: '일시정지 횟수 — 팀마다 이 횟수까지',
    suffix: '회',
    hint: '0 = 일시정지 없음',
  },
  {
    key: 'pauseMaxMin',
    label: '일시정지 시간',
    title: '일시정지 최대 시간 — 넘으면 자동으로 다시 시작',
    suffix: '분',
  },
];

/**
 * 카드 강화 판 — 한 차례에 쓰는 기술 카드 수 증가(2026-10-30 요청). 켜면 이 턴마다 한 장씩 늘어 최대 장수까지 간다
 * (shared/enhance.ts의 enhanceSkillsPerTurn — 기술 카드가 넷이라 4장이 끝이다). 끄면 판 끝까지 1장.
 */
const GROWTH_FIELDS: RuleField[] = [
  { key: 'skillGrowthTurns', label: '기술 카드 추가 주기', title: '사용 가능한 기술 카드 추가 — 이 턴마다 한 장씩', suffix: '턴', hint: '0 = 처음부터 최대' },
  { key: 'skillGrowthMax', label: '기술 카드 최대', title: '사용 가능한 기술 카드 최대 개수', suffix: '장', hint: '최대 4장(전부)' },
];
// 카드 강화 판 — 턴이 지날수록 장소에서 더 나오는 장수(2026-11-07, 실용신양 예약 뽑기와 별개 — shared/enhance.ts enhanceTurnDrawBonus)
const EXP_GAIN_FIELD: RuleField = { key: 'expGainMult', label: '획득 경험치', title: '승격 전(Lv.1~3) 카드의 획득 경험치 N배', suffix: '배', hint: '1 = 그대로' };
const DRAW_GROWTH_FIELD: RuleField = { key: 'drawGrowthTurns', label: '뽑기 증가 주기', title: '장소에서 나오는 카드 +1장 — 이 턴마다', suffix: '턴', hint: '0 = 증가 없음' };
const GROWTH_OPTIONS = [
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
] as const;
const GROWTH_TITLE = '사용 가능한 기술 카드 증가';
// 카드 강화 판 — 후공 보상(늦게 두는 자리일수록 시작 경험치를 더 받는다 — shared/enhance.ts enhanceSecondCompExp)
const COMP_OPTIONS = [
  { value: 'off', label: '끔' },
  { value: 'weak', label: '약' },
  { value: 'strong', label: '강' },
] as const satisfies ReadonlyArray<{ value: GameSettings['secondComp']; label: string }>;
const COMP_TITLE = '후공 보상 — 늦게 두는 자리일수록 시작 경험치를 더 받는다';
const COMP_SUMMARY: Record<GameSettings['secondComp'], string | null> = { off: null, weak: '약', strong: '강' };
// 카드 강화 판 — 승리 방식(2026-11-17, shared/sides.ts winsByReach · losesAtZero)
const WIN_MODE_OPTIONS = [
  { value: 'normal', label: '기본' },
  { value: 'annihilate', label: '섬멸전' },
  { value: 'recovery', label: '번영전' },
] as const satisfies ReadonlyArray<{ value: GameSettings['winMode']; label: string }>;
const SQUAD_ORDER_OPTIONS = [
  { value: 'team', label: '팀 순서' },
  { value: 'individual', label: '개인 순서' },
] as const satisfies ReadonlyArray<{ value: GameSettings['squadOrder']; label: string }>;
const SQUAD_ORDER_TITLE = '차례 순서 — 팀 순서: 같은 팀이 연달아 · 개인 순서: 모두 섞어서. 누가 먼저인지는 시작할 때 무작위';
const WIN_MODE_TITLE = '승리 방식 — 섬멸전: 체력 가득(목표 점수 = 최대 체력 · 보호막)에서 시작해 상대 체력 0으로만 이긴다 · 번영전: 체력 0에서 시작해 목표 점수 도달로만 이긴다';
const WIN_MODE_SUMMARY: Record<GameSettings['winMode'], string | null> = {
  normal: null,
  annihilate: '⚔️ 섬멸전 — 체력 가득에서 시작 · 상대 체력 0으로만 승리',
  recovery: '🌱 번영전 — 체력 0에서 시작 · 목표 점수 도달로만 승리',
};

// 혼자 놀기에서 감추는 두 항목 — 서버도 같은 이유로 제한을 걸지 않는다(Room.vsComputer).
const PAUSE_KEYS: NumKey[] = ['pauseMaxCount', 'pauseMaxMin'];

/**
 * 목표 점수는 **채워야 하는 최종 점수**(승리선 = 저장값 targetScore × 2)로 보이고 입력받는다(2026-11-17 요청).
 * 엔진 · 서버는 그대로 targetScore(= 시작 체력)를 쓰고, 화면에서만 ×2 · ÷2로 바꾼다. 강화 판은 100점 단위, 일반 판은 2점 단위
 * (승리선이 짝수여야 시작 체력이 정수다).
 */
const shownScale = (key: NumKey) => (key === 'targetScore' ? 2 : 1);
const stepOf = (key: NumKey, limits: SettingsLimits) => (key === 'targetScore' ? (limits === ENHANCE_SETTINGS_LIMITS ? 100 : 2) : 1);
const shownLimit = (key: NumKey, limits: SettingsLimits) => ({ min: limits[key].min * shownScale(key), max: limits[key].max * shownScale(key) });

/** 입력값(화면 단위)을 범위 · 단위에 맞춰 저장값으로 — 두 입력 폼이 같은 규칙을 쓴다. */
function clampField(key: NumKey, raw: string, limits: SettingsLimits = SETTINGS_LIMITS): number {
  const { min, max } = shownLimit(key, limits);
  const step = stepOf(key, limits);
  // 비웠거나 숫자가 아니면 기본값 — ⚠️ `Number(raw) || 기본값`으로 쓰지 말 것: 0이 "비었음"으로 읽혀 기본값으로 바뀐다
  // (0이 뜻이 있는 칸 — 기술 카드 추가 주기 0 = 처음부터 최대 · 일시정지 횟수 0 · 뽑기 증가 주기 0 — 이 그래서 15 · 3 · 기본값으로 튀었다, 2026-11-28).
  // 범위 밖의 0(최소가 1 이상인 칸)은 아래에서 최소로 잘린다.
  const parsed = raw.trim() === '' ? NaN : Number(raw);
  const n = Number.isFinite(parsed) ? parsed : DEFAULT_SETTINGS[key] * shownScale(key);
  return Math.min(max, Math.max(min, Math.round(n / step) * step)) / shownScale(key);
}

/**
 * 폰에서 규칙 값 하나를 고치는 창 — 화면을 어둡게 덮고 가운데(가로 폰은 키보드에 가리지 않게 위쪽)에 입력 칸 · −/+ · [확인]을 띄운다.
 * body로 portal한다 — 폼은 transform · zoom이 걸린 상자 안이라 그 안의 fixed는 화면이 아니라 그 상자를 기준으로 잡힌다.
 * 값은 [확인]을 눌러야 들어가고(범위 밖이면 범위 끝으로 자른다 — clampField), 바깥을 누르거나 [취소]면 그대로다.
 */
function RuleEditDialog({
  field,
  value,
  limit,
  step: unit,
  onCancel,
  onConfirm,
}: {
  field: RuleField;
  value: number;
  limit: { min: number; max: number };
  step: number;
  onCancel: () => void;
  onConfirm: (raw: string) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  // 칸이 비었거나 숫자가 아닐 때만 원래 값에서 — 0은 0에서 더하고 뺀다(clampField와 같은 이유)
  const step = (d: number) =>
    setDraft(v => {
      const cur = v.trim() === '' || !Number.isFinite(Number(v)) ? value : Number(v);
      return String(Math.max(limit.min, Math.min(limit.max, cur + d * unit)));
    });
  return createPortal(
    <div className="rule-dialog-dim" onClick={onCancel}>
      <div className="rule-dialog" role="dialog" aria-label={field.title} onClick={e => e.stopPropagation()}>
        <p className="rule-dialog-title">{field.title}</p>
        <div className="rule-dialog-row">
          <button type="button" className="rule-dialog-step" aria-label={`${unit} 줄이기`} onClick={() => step(-1)}>
            −
          </button>
          <input
            type="number"
            inputMode="numeric"
            min={limit.min}
            max={limit.max}
            step={unit}
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') onConfirm(draft);
              if (e.key === 'Escape') onCancel();
            }}
            className="input-base rule-dialog-input tabular-nums"
          />
          <button type="button" className="rule-dialog-step" aria-label={`${unit} 늘리기`} onClick={() => step(1)}>
            +
          </button>
          <span className="rule-dialog-suffix">{field.suffix}</span>
        </div>
        <p className="rule-dialog-range">
          {limit.min} ~ {limit.max}
          {field.suffix}
          {field.hint ? ` · ${field.hint}` : ''}
        </p>
        <div className="rule-dialog-actions">
          <button type="button" className="rule-dialog-cancel" onClick={onCancel}>
            취소
          </button>
          <button type="button" className="wood-button rule-dialog-ok" onClick={() => onConfirm(draft)}>
            확인
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * 게임 규칙 입력 묶음(제목 없이 항목만) — 대기실에서 방장이 규칙을 고칠 때 쓴다.
 *
 * 예전 강화전 혼자 놀기 설정 창의 모양이다(2026-12-04 요청) — 왼쪽 짧은 이름(label) · 오른쪽 넓은 숫자 칸 · 단위, 자세한 설명(title)은 툴팁.
 * 크기는 모두 --rule-fs의 배수(23-opening.css .rules-sheet). 폰은 숫자 칸 대신 값 버튼 — 누르면 입력 창(RuleEditDialog)이 뜬다.
 */
export function GameRulesInputs({
  settings,
  onChange,
  mode = 'team',
  limits = SETTINGS_LIMITS,
  showSkillGrowth = false,
  hidePause = false,
  squad = false,
}: {
  settings: GameSettings;
  onChange: (next: GameSettings) => void;
  /** 혼자 놀기 대기실 — 일시정지가 무제한이라 두 항목을 감춘다(로비 폼의 hidePause와 같다) */
  hidePause?: boolean;
  /** 강화전 팀전 — 선 플레이어 대신 차례 순서(팀 · 개인)를 고른다 */
  squad?: boolean;
  /** 일반 개인전이면 선 플레이어 줄이 없다(차례 순서는 시작할 때 섞어서 정한다 — 강화 판은 [앞] · [뒤] · 무작위). */
  mode?: GameMode;
  /** 입력 범위 — 개인전 강화 방은 ENHANCE_SETTINGS_LIMITS(목표 점수 100점 단위). 서버도 같은 범위로 다시 자른다. */
  limits?: SettingsLimits;
  /** 카드 강화 판(개인전 강화 방) — "사용 가능한 기술 카드 증가" 묶음을 보인다 */
  showSkillGrowth?: boolean;
}) {
  // 폰 — 지금 고치고 있는 항목
  const [editing, setEditing] = useState<NumKey | null>(null);
  const editingField = editing ? [...RULE_FIELDS.map(f => (showSkillGrowth ? enhanceField(f) : f)), ...GROWTH_FIELDS, DRAW_GROWTH_FIELD, EXP_GAIN_FIELD].find(f => f.key === editing) : undefined;
  const renderRow = ({ key, label, title, suffix, hint }: RuleField) => {
    const { min, max } = shownLimit(key, limits);
    return (
      <div key={key} title={title}>
        <div className="rules-row">
          <label>{label}</label>
          {/* 폰 — 값 버튼이 숫자 칸을 대신한다(12-phone-outside-game.css) */}
          <button type="button" className="rule-value-button tabular-nums" onClick={() => setEditing(key)} aria-label={`${title} 바꾸기`}>
            {settings[key] * shownScale(key)}
          </button>
          <input
            type="number"
            aria-label={title}
            min={min}
            max={max}
            step={stepOf(key, limits)}
            value={settings[key] * shownScale(key)}
            onChange={e => {
              const v = Number(e.target.value) / shownScale(key);
              onChange({ ...settings, [key]: Number.isFinite(v) ? v : DEFAULT_SETTINGS[key] });
            }}
            onBlur={e => onChange({ ...settings, [key]: clampField(key, e.target.value, limits) })}
            className="input-base input-compact input-rule"
          />
          <span className="rules-suffix">{suffix}</span>
        </div>
        {hint && <p className="rules-hint">{hint}</p>}
      </div>
    );
  };
  return (
    <div className="rules-sheet">
      {squad && (
        <div className="rules-row" title={SQUAD_ORDER_TITLE}>
          <label>차례 순서</label>
          <ModeToggle options={SQUAD_ORDER_OPTIONS} value={settings.squadOrder} onChange={v => onChange({ ...settings, squadOrder: v })} label={SQUAD_ORDER_TITLE} still />
        </div>
      )}
      {!squad && (mode === 'team' || showSkillGrowth) && (
        <div>
          <p className="rules-label">{showSkillGrowth ? '선 플레이어' : '선 플레이어 (먼저 시작하는 팀)'}</p>
          {/* 자리 선택과 같은 그림 버튼 — 글씨가 그림 안에 있으므로 라벨은 aria-label로만 싣는다 */}
          <div className="first-team-row">
            {FIRST_TEAM_OPTIONS.map(({ value, label, img }) => (
              <button
                key={value}
                type="button"
                onClick={() => onChange({ ...settings, firstTeam: value })}
                aria-pressed={settings.firstTeam === value}
                aria-label={showSkillGrowth ? ENHANCE_FIRST_LABEL[value].title : label}
                title={showSkillGrowth ? ENHANCE_FIRST_LABEL[value].title : label}
                className="pick-image-button"
              >
                <SeatFace kind={value} img={img} label={showSkillGrowth ? ENHANCE_FIRST_LABEL[value].face : undefined} big={showSkillGrowth && value !== 'random'} />
              </button>
            ))}
          </div>
        </div>
      )}
      {RULE_FIELDS.filter(f => !(showSkillGrowth && ENHANCE_HIDDEN.includes(f.key)) && !(hidePause && PAUSE_KEYS.includes(f.key))).map(f => (showSkillGrowth ? enhanceField(f) : f)).map(renderRow)}
      {showSkillGrowth && (
        <>
          <div className="rules-row" title={UNLOCK_TITLE}>
            <label>기술 카드 열기</label>
            <ModeToggle options={UNLOCK_OPTIONS} value={settings.cardUnlock} onChange={v => onChange({ ...settings, cardUnlock: v })} label={UNLOCK_TITLE} still />
          </div>
          <div className="rules-row" title={GROWTH_TITLE}>
            <label>기술 카드 증가</label>
            <ModeToggle
              options={GROWTH_OPTIONS}
              value={settings.skillGrowth ? 'on' : 'off'}
              onChange={v => onChange({ ...settings, skillGrowth: v === 'on' })}
              label={GROWTH_TITLE}
            />
          </div>
          {settings.skillGrowth && GROWTH_FIELDS.map(renderRow)}
          {renderRow(DRAW_GROWTH_FIELD)}
          {renderRow(EXP_GAIN_FIELD)}
          <div className="rules-row" title={COMP_TITLE}>
            <label>후공 보상</label>
            <ModeToggle options={COMP_OPTIONS} value={settings.secondComp} onChange={v => onChange({ ...settings, secondComp: v })} label={COMP_TITLE} still />
          </div>
        </>
      )}
      {(showSkillGrowth || mode === 'individual') && (
        <div className="rules-row" title={WIN_MODE_TITLE}>
          <label>승리 방식</label>
          <ModeToggle options={WIN_MODE_OPTIONS} value={settings.winMode} onChange={v => onChange({ ...settings, winMode: v })} label={WIN_MODE_TITLE} still />
        </div>
      )}
      {editing && editingField && (
        <RuleEditDialog
          field={editingField}
          value={settings[editing] * shownScale(editing)}
          limit={shownLimit(editing, limits)}
          step={stepOf(editing, limits)}
          onCancel={() => setEditing(null)}
          onConfirm={raw => {
            onChange({ ...settings, [editing]: clampField(editing, raw, limits) });
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

/** 대기실에 한 줄로 보여주는 규칙 요약 — 참가자도 시작 전에 규칙을 확인할 수 있게. */
export function RuleSummary({
  settings,
  teamNames,
  mode = 'team',
  enhance = false,
  pauseUnlimited = false,
  squad = false,
}: {
  settings: GameSettings;
  teamNames: Record<Team, string | null>;
  /** 혼자 놀기 대기실 — 일시정지 제한이 없다 */
  pauseUnlimited?: boolean;
  mode?: GameMode;
  /** 개인전 '강화' 방 — 규칙이 다르다는 것을 맨 앞에 알린다(턴 제한도 없다) */
  enhance?: boolean;
  /** 강화전 팀전 */
  squad?: boolean;
}) {
  const individual = mode === 'individual';
  const firstTeamLabel =
    settings.firstTeam === 'random'
      ? '무작위 추첨'
      : settings.firstTeam === 'A'
        ? (teamNames.A ?? '팀 1')
        : (teamNames.B ?? '팀 2');

  // 규칙 종류(승패·축제 / 제한시간)끼리 묶어 두 행으로 나눈다 — 한 줄에 흘려두면
  // 화면 폭에 따라 마지막 한 항목만 다음 줄로 넘어가 어정쩡하게 보인다.
  return (
    <div className="board-panel p-4 text-base text-board-muted flex flex-col gap-1.5">
      {enhance && (
        <div className="flex flex-wrap gap-x-6 gap-y-1.5 justify-center font-semibold text-board-ink">
          <span>⚒️ 카드 강화 — 턴 제한 없음</span>
          <span>{settings.cardUnlock === 'start' ? '🔓 기술 카드 처음부터 열림' : '🔒 기술 카드는 경험치를 채우면 열림'}</span>
          <span>
            🃏{' '}
            {settings.skillGrowth
              ? settings.skillGrowthTurns <= 0
                ? `기술 카드 처음부터 ${settings.skillGrowthMax}장`
                : `기술 카드 ${settings.skillGrowthTurns}턴마다 +1장 (최대 ${settings.skillGrowthMax}장)`
              : '기술 카드 증가 없음'}
          </span>
          {settings.drawGrowthTurns > 0 && <span>🌰 {settings.drawGrowthTurns}턴마다 장소 카드 +1장</span>}
          {settings.expGainMult > 1 && <span>✨ 승격 전 획득 경험치 {settings.expGainMult}배</span>}
          {COMP_SUMMARY[settings.secondComp] && <span>⚖️ 후공 보상 {COMP_SUMMARY[settings.secondComp]}</span>}
          {WIN_MODE_SUMMARY[settings.winMode] && <span>{WIN_MODE_SUMMARY[settings.winMode]}</span>}
        </div>
      )}
      <div className="flex flex-wrap gap-x-6 gap-y-1.5 justify-center">
        {squad ? (
          <span>🚩 {settings.squadOrder === 'team' ? '팀 순서 (같은 팀이 연달아)' : '개인 순서 (모두 섞어서)'}</span>
        ) : individual && enhance ? (
          // 강화 방 — 선 플레이어 [앞] · [뒤] · 무작위(대기실 목록 순서 — 2026-11-29)
          <span>{settings.firstTeam === 'A' ? '🚩 선 플레이어 앞 (목록 위부터)' : settings.firstTeam === 'B' ? '🚩 선 플레이어 뒤 (목록 아래부터)' : '🎲 차례 순서는 시작할 때 무작위'}</span>
        ) : individual ? (
          // 일반 개인전은 선·후공이 없다 — 차례 순서는 시작할 때 한 번 섞어서 정한다.
          <span>🎲 차례 순서는 시작할 때 무작위</span>
        ) : (
          <span>🚩 선공 {firstTeamLabel}</span>
        )}
        {enhance ? <span>❤️ 체력 {settings.targetScore * 2}</span> : <span>🎯 목표 {settings.targetScore * 2}점</span>}
        <span>🌰 축제 {settings.festivalTurn}턴부터 (뽑기 {settings.festivalDrawCount}회)</span>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1.5 justify-center">
        <span>⏳ 뽑기 {settings.drawTimeSec}초</span>
        <span>⏳ 행동 {settings.actionTimeSec}초</span>
        {/* 일시정지는 방장만 정하는데 그 값에 묶이는 것은 참가자도 마찬가지라, 시작 전에
            여기서 알려준다(게임에 들어가면 ⏸ 창이 "n회 남음"으로 알려주지만 그때는 이미
            늦다). ⚠️ **0은 "0회"가 아니라 "쓸 수 없음"이다** — 그 방에서는 일시정지가
            아예 막히므로(Room.pauseMaxCount) 숫자 대신 그 사실을 적고, 함께 무의미해지는
            최대 시간도 감춘다. 횟수가 **팀마다**인 것도 적는다(합산이 아니다).
            혼자 놀기 대기실(pauseUnlimited)은 두 제한이 없다 — 서버도 vsComputer면 걸지 않는다. */}
        <span>
          ⏸{' '}
          {pauseUnlimited
            ? '일시정지 무제한'
            : settings.pauseMaxCount > 0
            ? `일시정지 ${individual && !squad ? '사람' : '팀'}마다 ${settings.pauseMaxCount}회 (최대 ${settings.pauseMaxMin}분)`
            : '일시정지 없음'}
        </span>
      </div>
    </div>
  );
}
