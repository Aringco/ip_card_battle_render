'use client';

import { useEffect, useState } from 'react';

/**
 * 마우스를 올리면 뜨는 툴팁 켜기/끄기(2026-11-29 요청 — 설정 창 '가이드' 아래 '툴팁'의 두 스위치). 브라우저에 저장한다.
 * - 'acorn'(도토리): 도토리 카드 요약 툴팁(AcornSummaryTip — 내 · 상대 도토리 더미, 대상 고르기)
 * - 'skill'(기술카드): 기술 카드 설명 툴팁(SkillTooltip — 내 · 상대 기술 카드, 상대 정보 카드의 동물 줄)
 * 누르거나 초점을 둬서 여는 창(모바일 카드 상세 · 정보 카드 초점의 오른쪽 상자)은 이 설정과 무관하다 — 그건 직접 연 것이다.
 */
export type TooltipKind = 'acorn' | 'skill';

const STORAGE_KEY: Record<TooltipKind, string> = {
  acorn: 'cardBattle_tipAcorn',
  skill: 'cardBattle_tipSkill',
};

const enabled: Record<TooltipKind, boolean> = { acorn: true, skill: true };
const listeners = new Set<() => void>();

function load(): void {
  if (typeof window === 'undefined') return;
  for (const kind of Object.keys(STORAGE_KEY) as TooltipKind[]) {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY[kind]);
      if (raw !== null) enabled[kind] = raw === '1';
    } catch {
      // 저장소를 못 쓰는 브라우저 — 기본값(켜짐) 그대로
    }
  }
}
load();

export function getTooltipEnabled(kind: TooltipKind): boolean {
  return enabled[kind];
}

export function setTooltipEnabled(kind: TooltipKind, next: boolean): void {
  enabled[kind] = next;
  try {
    window.localStorage.setItem(STORAGE_KEY[kind], next ? '1' : '0');
  } catch {
    // 저장은 못 해도 이번 접속 동안은 따른다
  }
  listeners.forEach(fn => fn());
}

/** 툴팁을 그리는 컴포넌트에서 구독한다 — 첫 렌더는 기본값(true), 저장값은 마운트 뒤에(hydration 불일치를 피한다 — guideSettings와 같다) */
export function useTooltipEnabled(kind: TooltipKind): boolean {
  const [value, setValue] = useState(true);
  useEffect(() => {
    const sync = () => setValue(getTooltipEnabled(kind));
    sync();
    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, [kind]);
  return value;
}
