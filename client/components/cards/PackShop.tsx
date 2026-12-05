'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { PlankButton } from '@/components/ui/PlankButton';
import { ACORN_CARDS } from 'shared';
import { AcornCard } from '@/components/game/acorn/AcornCard';
import {
  DAILY_CHIPS, PACK_PRODUCTS, PACK_SIZE, RARITY_NAME, RARITY_RANK, SELL_PRICE, buyProduct, canClaimDaily, claimDaily, displayTierOf,
  packOdds, rarityOf, sellAllDuplicates, sellCards, sellableOf, useAcornCollection,
  type AcornCollection, type PackRarity,
} from '@/lib/acornCollection';
import { ChipIcon, PackArt } from './CardsIcons';
import { playRandomSound } from '@/lib/sounds';

// 사고팔 때의 소리(2026-12-06 요청) — 팩은 상품마다(1팩 · 5팩 · 10팩), 중복 카드 판매는 받은 반도체의 자릿수로(1,000 아래 · 1,000 단위 · 10,000 이상)
const BUY_SOUND = { p1: 'sell_small', p5: 'sell_medium', p10: 'sell_large' } as const;
const sellSound = (chips: number) => playRandomSound(chips >= 10000 ? 'sell_large' : chips >= 1000 ? 'sell_medium' : 'sell_small');

/** 상점 — 도토리 반도체로 도토리 증강팩을 산다. 하루 한 번 무료 충전, 확률 정보 공개. */
export function PackShop() {
  const col = useAcornCollection();
  const [toast, setToast] = useState<{ text: string; open: boolean } | null>(null);
  const [showOdds, setShowOdds] = useState(false);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const daily = col ? canClaimDaily(col) : false;

  return (
    <section className="shop">
      <div className="shop-wallet">
        <div className="shop-balance">
          <ChipIcon className="shop-balance-icon" />
          <div>
            <span className="shop-balance-label">도토리 반도체</span>
            <b className="shop-balance-num">{col ? col.chips.toLocaleString('ko-KR') : '—'}</b>
          </div>
        </div>
        <PlankButton
          disabled={!daily}
          onClick={() => { if (claimDaily()) setToast({ text: `도토리 반도체 ${DAILY_CHIPS}개를 받았어요`, open: false }); }}
        >
          {daily ? `오늘의 무료 충전 +${DAILY_CHIPS}` : '오늘 충전 완료 — 내일 또 받아요'}
        </PlankButton>
      </div>

      <ul className="shop-list">
        {PACK_PRODUCTS.map(p => {
          const count = p.packs + p.bonus;
          const short = col ? col.chips < p.price : true;
          return (
            <li key={p.id} className="shop-item" data-size={p.packs}>
              <div className="shop-art" data-n={Math.min(count, 3)}>
                {Array.from({ length: Math.min(count, 3) }, (_, i) => (
                  <PackArt key={i} className="shop-art-pack" />
                ))}
                {count > 1 && <span className="shop-art-count">×{count}</span>}
              </div>
              <h2 className="shop-item-name">{p.name}</h2>
              <p className="shop-item-desc">
                팩 {p.packs}개{p.bonus > 0 && <b> + 덤 {p.bonus}개</b>} · 카드 {count * PACK_SIZE}장
              </p>
              <PlankButton
                disabled={short}
                onClick={() => {
                  if (!buyProduct(p.id)) return;
                  const sound = BUY_SOUND[p.id as keyof typeof BUY_SOUND];
                  if (sound) playRandomSound(sound);
                  setToast({ text: `${p.name} — 팩 ${count}개를 샀어요`, open: true });
                }}
              >
                <span className="shop-price">
                  <ChipIcon className="shop-price-icon" />
                  {p.price.toLocaleString('ko-KR')}
                  {short && col && <small> · 반도체 부족</small>}
                </span>
              </PlankButton>
            </li>
          );
        })}
      </ul>

      {col && <DuplicateSeller col={col} onSold={(text, chips) => { sellSound(chips); setToast({ text, open: false }); }} />}

      <div className="shop-foot">
        <button type="button" className="shop-odds-btn" onClick={() => setShowOdds(true)}>확률 정보</button>
        <p>도토리 반도체는 이 게임 안에서만 쓰는 화폐예요. 실제 돈으로 사거나 바꿀 수 없고, 수집 기록은 이 브라우저에만 남아요.</p>
      </div>

      {toast && (
        <div className="shop-toast" role="status">
          {toast.text}
          {toast.open && <Link href="/cards/open" className="shop-toast-link">지금 열기 →</Link>}
        </div>
      )}
      {showOdds && <OddsDialog onClose={() => setShowOdds(false)} />}
    </section>
  );
}

function OddsDialog({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const rows = packOdds();
  const fmt = (n: number) => `${Number(n.toFixed(2))}%`;
  return createPortal(
    <div className="shop-odds" role="dialog" aria-modal="true" aria-label="확률 정보" onClick={onClose}>
      <div className="shop-odds-box" onClick={e => e.stopPropagation()}>
        <h2>도토리 증강팩 확률 정보</h2>
        <p>팩 하나에 카드 {PACK_SIZE}장이 들어 있고, 한 장 한 장이 아래 확률로 따로 정해져요(같은 카드가 겹쳐 나올 수 있어요). 같은 등급 안의 카드는 모두 같은 확률이에요.</p>
        <table>
          <thead>
            <tr><th>등급</th><th>한 장의 확률</th><th>카드 수</th><th>카드 1종의 확률</th></tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.rarity} data-rarity={r.rarity}>
                <td><b>{RARITY_NAME[r.rarity]}</b></td>
                <td>{fmt(r.pct)}</td>
                <td>{r.count}종</td>
                <td>{fmt(r.pct / r.count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <PlankButton onClick={onClose}>닫기</PlankButton>
      </div>
    </div>,
    document.body,
  );
}

/**
 * 중복 카드 판매(2026-11-28 요청) — 두 장 이상 가진 카드를 등급별 값(SELL_PRICE — 무지개빛이 가장 비싸다)에 판다.
 * 한 장은 언제나 갤러리에 남긴다. 한꺼번에 팔기는 되돌릴 수 없어 한 번 더 묻는다.
 */
function DuplicateSeller({ col, onSold }: { col: AcornCollection; onSold: (text: string, chips: number) => void }) {
  const [confirmAll, setConfirmAll] = useState(false);
  const dups = useMemo(
    () =>
      ACORN_CARDS.map(def => ({ def, rarity: rarityOf(def), sellable: sellableOf(col, def.id) }))
        .filter(d => d.sellable > 0)
        .sort((a, b) => RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity] || a.def.id.localeCompare(b.def.id)),
    [col],
  );
  const total = dups.reduce((n, d) => n + d.sellable, 0);
  const totalChips = dups.reduce((n, d) => n + d.sellable * SELL_PRICE[d.rarity], 0);
  useEffect(() => { if (total === 0) setConfirmAll(false); }, [total]);
  const fmt = (n: number) => n.toLocaleString('ko-KR');

  return (
    <section className="shop-sell" aria-label="중복 카드 판매">
      <header className="shop-sell-head">
        <div>
          <h2>중복 카드 판매</h2>
          <p>두 장 이상 가진 카드를 도토리 반도체로 바꿔요. 한 장은 언제나 갤러리에 남아요.</p>
          <ul className="shop-sell-prices">
            {(Object.keys(SELL_PRICE) as PackRarity[]).map(r => (
              <li key={r} data-rarity={r}><b>{RARITY_NAME[r]}</b> <ChipIcon className="shop-price-icon" />{SELL_PRICE[r]}</li>
            ))}
          </ul>
        </div>
        {total > 0 && (
          confirmAll ? (
            <div className="shop-sell-confirm">
              <span>중복 {fmt(total)}장을 모두 팔까요?</span>
              <PlankButton onClick={() => {
                const r = sellAllDuplicates();
                setConfirmAll(false);
                if (r.cards > 0) onSold(`중복 카드 ${fmt(r.cards)}장을 팔아 도토리 반도체 ${fmt(r.chips)}개를 받았어요`, r.chips);
              }}>
                <span className="shop-price"><ChipIcon className="shop-price-icon" />+{fmt(totalChips)} 판매</span>
              </PlankButton>
              <button type="button" className="shop-sell-cancel" onClick={() => setConfirmAll(false)}>취소</button>
            </div>
          ) : (
            <PlankButton onClick={() => setConfirmAll(true)}>
              <span className="shop-price">중복 모두 팔기 · {fmt(total)}장 · <ChipIcon className="shop-price-icon" />{fmt(totalChips)}</span>
            </PlankButton>
          )
        )}
      </header>
      {total === 0 ? (
        <p className="shop-sell-empty">아직 중복 카드가 없어요 — 팩을 열어 같은 카드를 두 장 이상 모으면 여기서 팔 수 있어요.</p>
      ) : (
        <ul className="shop-sell-list">
          {dups.map(({ def, rarity, sellable }) => (
            <li key={def.id} className="shop-sell-item" data-rarity={rarity}>
              <div className="shop-sell-card"><AcornCard id={def.id} tier={displayTierOf(def)} compact /></div>
              <div className="shop-sell-info">
                <b className="shop-sell-name">{def.name}</b>
                <span className="shop-sell-meta"><b data-rarity={rarity}>{RARITY_NAME[rarity]}</b> · {col.owned[def.id]}장 보유</span>
                <span className="shop-sell-meta">한 장 <ChipIcon className="shop-price-icon" />{SELL_PRICE[rarity]}</span>
              </div>
              <div className="shop-sell-actions">
                <button type="button" onClick={() => { const g = sellCards(def.id, 1); if (g > 0) onSold(`${def.name} 1장을 팔아 반도체 ${g}개를 받았어요`, g); }}>
                  1장 팔기
                </button>
                {sellable > 1 && (
                  <button type="button" onClick={() => { const g = sellCards(def.id, sellable); if (g > 0) onSold(`${def.name} ${sellable}장을 팔아 반도체 ${fmt(g)}개를 받았어요`, g); }}>
                    {sellable}장 모두 · {fmt(sellable * SELL_PRICE[rarity])}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
