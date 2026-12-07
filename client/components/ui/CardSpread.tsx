'use client';

import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';
import { forwardRef } from 'react';

/**
 * 카드 겹침 공통 부품 — 한 줄에 카드를 늘어놓는 곳은 모두 이것으로(docs/TEAM_ENHANCE_ROADMAP.md §8-0 · REFACTOR_ROADMAP.md R4-7).
 *
 * 줄(`CardSpread`)과 칸(`CardSpreadItem`)은 **자리마다 제 클래스를 앞에** 두고 공통 클래스(`card-spread` · `card-spread-item`)를 뒤에 붙인다 —
 * 자리마다의 모양(카드 폭 `--w` · 최대 간격 `--g` · 줄 폭 `--spread-avail` · 정렬)은 그 클래스의 CSS가 정하고, 겹치는 식 · 귀퉁이 채우기는
 * 25-card-spread.css 한 곳이다.
 *
 * - `n` — 이 줄의 장수(`--n`).
 * - `gap` — 간격을 JS로 정한 자리(lib/cardSpread.ts의 `spreadGap`)면 그 px. 없으면 CSS 식(줄 폭 `--spread-avail` 안에 n장, 사이 `--g`까지).
 * - `corners` — 겹친 자리의 둥근 모서리 틈에 뒤 카드의 테 색(칸의 `prevColor` → `--prev-pc`)을 깐다.
 */
export const CardSpread = forwardRef<
  HTMLDivElement,
  { className: string; n: number; gap?: number; corners?: boolean; style?: CSSProperties; children: ReactNode } & Omit<HTMLAttributes<HTMLDivElement>, 'className' | 'style'>
>(function CardSpread({ className, n, gap, corners, style, children, ...rest }, ref) {
  return (
    <div
      ref={ref}
      {...rest}
      className={`${className} card-spread`}
      data-gap={gap !== undefined ? '' : undefined}
      data-corners={corners ? '' : undefined}
      style={{ ['--n' as string]: n, ...(gap !== undefined ? { ['--gap-x' as string]: `${gap}px` } : {}), ...style }}
    >
      {children}
    </div>
  );
});

export function CardSpreadItem({
  className,
  prevColor,
  style,
  children,
  ...rest
}: {
  className: string;
  /** 바로 앞 카드의 테 색 — 줄의 `corners`가 켜져 있으면 겹친 귀퉁이에 깐다 */
  prevColor?: string;
  style?: CSSProperties;
  children: ReactNode;
} & Omit<HTMLAttributes<HTMLDivElement>, 'className' | 'style'>) {
  return (
    <div {...rest} className={`${className} card-spread-item`} style={prevColor ? { ['--prev-pc' as string]: prevColor, ...style } : style}>
      {children}
    </div>
  );
}
