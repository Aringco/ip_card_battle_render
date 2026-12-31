'use client';

import { useEffect, useRef, useState } from 'react';
import type { Animal, ClientGameState, SideId, TreeCardId, TreePending } from 'shared';
import { ANIMALS, ENHANCE_COOLDOWNS, TREE_BASE, TREE_BASIC, TREE_SHEEP_EXP, TREE_TOKEN_BASE, canRerollTree, enhanceCardTier, enhanceMaxLevel, treeCard, treeStepPct, treeStrength } from 'shared';
import { SKILL_TITLE, treePicksText } from '@/lib/skillInfo';
import { clearGameTimeout, gameTimeout } from '@/lib/gameClock';
import { useLevelOf } from './useLevelOf';

/** 저절로 열기까지 — 기술 카드의 레벨업(1.45초) · 승격(2.7초) 연출 길이. 그 연출을 바꾸면 함께 고친다 */
const OPEN_AFTER_LEVEL_MS = 1450;
const OPEN_AFTER_PROMO_MS = 2700;

const TIER_NAME = { bronze: '브론즈', silver: '실버', gold: '골드', rainbow: 'Max' } as const;
const FACE = (a: Animal) => `/howto/face_${a}.webp`;

/** 고르기의 제목 — "Lv.4 레벨업" · "실버 승격" */
function pendingTitle(animal: Animal, p: TreePending): string {
  return p.kind === 'level' ? `Lv.${p.level} 레벨업` : `${TIER_NAME[enhanceCardTier(animal, p.level)]} 승격`;
}

/** 카드의 테두리 — 레벨업은 초록, 희귀는 승격한 등급(은 · 금), 전설은 무지개 */
const skinOf = (animal: Animal, p: TreePending) => (p.kind === 'level' ? 'leaf' : p.kind === 'legend' ? 'rainbow' : enhanceCardTier(animal, p.level));
const HOLO: Record<string, string> = { silver: 'enh-silver', gold: 'enh-gold', rainbow: 'enh-rainbow' };

/** 이 카드의 힘(증폭 · 도토리가 들기 전) — k는 처음 값에 견준 배수. to가 있으면 "피해 60 → 120"처럼 앞뒤를 함께 쓴다 */
function powerText(animal: Animal, k: number, to?: number): string {
  const v = (base: number, unit = '') => (to === undefined ? '' : `${Math.round(base * k)} → `) + `${Math.round(base * (to ?? k))}${unit}`;
  switch (animal) {
    case 'tiger': return `피해 ${v(TREE_BASE.tiger)}`;
    case 'rabbit': return `회복 ${v(TREE_BASE.rabbit)}`;
    case 'mermaid': return `증폭 ${v(TREE_BASE.mermaid, '%')}`;
    case 'sheep': return `뽑기 ${v(TREE_BASE.sheep, '장')} · 경험치 ${v(TREE_SHEEP_EXP)}`;
  }
}
const strengthAt = (animal: Animal, level: number, base: number) => treeStrength(animal, enhanceCardTier(animal, level), base);

/** 승격으로 크게 뛴 것 — "피해 60 → 120 · 쿨타임 1 → 2". 늘어난 쿨타임도 같은 자리에서 함께 알린다 */
function promoText(state: ClientGameState, animal: Animal, level: number, base: number): string {
  // 섬멸전의 특허랑이는 승격해도 쿨타임이 늘지 않는다(enhanceCooldownOf와 같은 규칙)
  const fixed = animal === 'tiger' && state.settings.winMode === 'annihilate';
  const cd = (l: number) => ENHANCE_COOLDOWNS[animal][fixed ? 'bronze' : enhanceCardTier(animal, l)];
  const [a, b] = [cd(level - 1), cd(level)];
  return `${powerText(animal, strengthAt(animal, level - 1, base), strengthAt(animal, level, base))} · 쿨타임 ${a === b ? a : `${a} → ${b}`}`;
}

interface Props {
  state: ClientGameState;
  /** 내 편 — 관전자 · 순위가 정해진 사람은 null(그리지 않는다) */
  me: SideId | null;
  /** 직전 액션의 연출이 도는 중 — 그사이 오른 레벨의 후보는 연출이 끝난 뒤에 보인다 */
  settling: boolean;
  onPick: (animal: Animal, id: TreeCardId, level: number, left: number) => void;
  onToken: (animal: Animal, use: 'reroll' | 'boost', tokens: number) => void;
}

/**
 * 스킬 트리의 고르기(SKILL_TREE_CONCEPT.md §6) — 방 화면에 한 번 둔다(PC · 모바일 · 1:1 · 개인전 · 팀전 공용).
 * 판을 멈추거나 막지 않는다: 평소에는 [성장] 단추(고를 것의 수)만 있고, 내 행동 선택 단계에 고를 것이 있으면 창이 저절로 열린다
 * (기술을 쓰기 전에 고르면 바로 그 기술에 든다). 상대 차례에도 단추를 눌러 고를 수 있다.
 * 카드는 한 번 누르면 고른다 — 판에 스무 번 넘게 고르므로 두 번 누르게 하지 않는다.
 */
export function GrowthLayer({ state, me, settling, onPick, onToken }: Props) {
  const cards = me === null ? undefined : state.enhance?.tree[me]?.cards;
  // 화면에 드러난 레벨 — 연출이 도는 동안 새로 오른 것은 감춘다(짝이 날아가기 전에 후보가 먼저 뜨지 않게)
  const seen = useLevelOf(cards, settling);
  const myChoice = !settling && me !== null && state.phase === 'playing' && state.pendingChoice === me;
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Animal>('tiger');
  // 고른 직후 잠깐 잠근다 — 다음 후보가 곧바로 펼쳐져, 두 번 누르면 보지도 않은 것을 고른다
  const [locked, setLocked] = useState(false);
  const lockTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(lockTimer.current), []);

  const waitingOf = (a: Animal) => cards?.[a].queue.filter(p => p.level <= seen[a]).length ?? 0;
  const total = ANIMALS.reduce((n, a) => n + waitingOf(a), 0);
  const firstWaiting = ANIMALS.find(a => waitingOf(a) > 0);

  // 내 행동 선택이 끝나면 접는다(상대 차례의 연출을 가리지 않게) — 렌더 도중 보정
  const [stage, setStage] = useState(false);
  if (myChoice !== stage) {
    setStage(myChoice);
    if (!myChoice) setOpen(false);
  }
  // 내 행동 선택 중에 고를 것이 늘었으면 저절로 연다 — 기술 카드의 레벨업 · [승격] 연출을 본 뒤에(그 카드 위에서 터진다).
  // 접은 뒤에는 새로 늘 때까지 다시 열지 않는다.
  const due = myChoice ? total : 0;
  const dueRef = useRef(0);
  const promoted = ANIMALS.some(a => (cards?.[a].queue ?? []).some(p => p.kind !== 'level' && p.level <= seen[a]));
  useEffect(() => {
    const grew = due > dueRef.current;
    dueRef.current = due;
    if (!grew || open) return;
    const t = gameTimeout(() => {
      if (firstWaiting) setTab(firstWaiting);
      setOpen(true);
    }, promoted ? OPEN_AFTER_PROMO_MS : OPEN_AFTER_LEVEL_MS);
    return () => clearGameTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due]);

  if (!cards || me === null || state.phase !== 'playing' || state.paused || state.enhance?.acorn?.offer) return null;

  const show = (a: Animal | undefined) => {
    if (a) setTab(a);
    setOpen(true);
  };
  if (!open) {
    return (
      <button type="button" className="growth-fab" data-waiting={total > 0 || undefined} onClick={() => show(firstWaiting)} aria-label={total > 0 ? `성장 — 고를 것 ${total}개` : '성장'}>
        <span>성장</span>
        {total > 0 && <b>{total}</b>}
      </button>
    );
  }

  const card = cards[tab];
  const pending = waitingOf(tab) > 0 ? card.queue[0] : null;
  const offer = pending ? card.offer : null;
  const level = Math.min(seen[tab], enhanceMaxLevel(tab));
  const pick = (id: TreeCardId) => {
    if (locked || !pending || !offer) return;
    onPick(tab, id, pending.level, offer.left);
    setLocked(true);
    lockTimer.current = setTimeout(() => setLocked(false), 400);
    // 이 카드의 마지막 고르기였으면 다음 카드로, 모두 골랐으면 접는다
    if (offer.left <= 1 && waitingOf(tab) <= 1) {
      const next = ANIMALS.find(a => a !== tab && waitingOf(a) > 0);
      if (next) setTab(next);
      else setOpen(false);
    }
  };
  const picks = treePicksText(state, me, tab);

  return (
    <section className="growth-panel" aria-label="카드 성장">
      <header className="growth-tabs">
        {ANIMALS.map(a => (
          <button key={a} type="button" className="growth-tab" aria-pressed={a === tab} onClick={() => setTab(a)} aria-label={`${SKILL_TITLE[a]}${waitingOf(a) ? ` — 고를 것 ${waitingOf(a)}개` : ''}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={FACE(a)} alt="" />
            {waitingOf(a) > 0 && <b>{waitingOf(a)}</b>}
          </button>
        ))}
        <p className="growth-title">
          <strong>{SKILL_TITLE[tab]}</strong> {pending ? pendingTitle(tab, pending) : `Lv.${level}`}
          <span>{pending && pending.kind !== 'level' ? promoText(state, tab, pending.level, card.base) : powerText(tab, strengthAt(tab, level, card.base))}{offer && offer.left > 1 ? ` · ${offer.left}장 고르기` : ''}</span>
        </p>
        <button type="button" className="growth-close" onClick={() => setOpen(false)}>접기</button>
      </header>
      {offer && pending ? (
        <div className="growth-row">
          {offer.options.map(id => {
            const def = treeCard(id);
            const skin = skinOf(tab, pending);
            const rank = card.picks[id] ?? 0;
            const basic = id === TREE_BASIC[tab];
            return (
              <button key={id} type="button" className="growth-pick" disabled={locked} onClick={() => pick(id)}>
                <span className="acorn-card growth-card" data-skin={skin} style={{ ['--enh' as string]: 0.7, ['--gold' as string]: 0.6, ['--silver' as string]: 0.6 } as React.CSSProperties}>
                  {HOLO[skin] && <span className={`${HOLO[skin]} acorn-card-holo`} aria-hidden />}
                  <span className="acorn-card-body">
                    <span className="growth-card-name">{def.name}</span>
                    <span className="growth-card-text">{basic ? powerText(tab, strengthAt(tab, level, card.base), strengthAt(tab, level, card.base + treeStepPct(tab, pending.level))) : def.text}</span>
                    {def.cost && <span className="growth-card-cost">{def.cost}</span>}
                    {def.grants && !card.picks[def.grants] && <span className="growth-card-gift">「{treeCard(def.grants).name}」도 함께</span>}
                    {def.max > 1 && def.max !== Infinity && <span className="growth-card-rank" aria-label={`${def.max}단계 중 ${rank}단계`}>{'●'.repeat(rank)}{'○'.repeat(def.max - rank)}</span>}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="growth-empty">{card.opened ? '레벨이 오르면 고를 카드가 나와요' : '경험치를 채우면 이 카드가 열려요'}</p>
      )}
      <footer className="growth-foot">
        <span className="growth-picks">{picks || '고른 능력 없음'}</span>
        {/* 토큰은 그 카드에만 쓴다 */}
        {offer && <button type="button" className="growth-token" disabled={locked || !canRerollTree(card, tab)} onClick={() => onToken(tab, 'reroll', card.tokens)}>다시 뽑기</button>}
        <button type="button" className="growth-token" disabled={!card.opened || card.tokens <= 0} onClick={() => onToken(tab, 'boost', card.tokens)} title={`토큰 1개로 기본 능력 +${TREE_TOKEN_BASE}%`}>
          기본 +{TREE_TOKEN_BASE}%
        </button>
        <span className="growth-tokens">토큰 {card.tokens}</span>
      </footer>
    </section>
  );
}
