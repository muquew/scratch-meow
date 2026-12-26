/**
 * Card faces for every play style, laid out like real instant tickets.
 *
 * Judgement zones (`data-zone`) sit on the key information itself — the symbol glyph, the number,
 * the amount — never on a cell's background. Some styles print part of the ticket in the open, as
 * real ones do: the bingo board and the 集字 word list sit outside the foil (FaceOpen), and only
 * the called numbers / "我的字" are scratched. Their zones carry keys (`c3`, `w7`) so the open part
 * can daub squares and light up characters as each one is scratched open.
 */
import type { ReactElement, ReactNode } from 'react';
import { LEVEL_NAMES, PRIZE_MULTS } from '../../game/config';
import { tierDef } from '../../game/economy';
import {
  BINGO_FREE,
  BINGO_PATTERNS,
  BJ_TRIPLE,
  BONUS_CHARS,
  COMBO_X,
  LANTERN_X,
  bingoMarked,
  bingoResult,
  bjTotal,
  completedWords,
  isBlackjack,
  winningCells,
  winningLines,
  type Layout,
  type NumbersLayout,
} from '../../game/layouts';
import { t } from '../../i18n';
import { useFmt } from './Num';

export interface FaceProps {
  layout: Layout;
  /** coins per unit on this card */
  unit: number;
  tier: number;
  revealed: boolean;
  /** keys of the zones scratched open so far (see provenWins in layouts.ts) */
  opened?: ReadonlySet<string>;
  /** wins the open zones already prove: lit up before the whole card is scratched */
  proven?: { cells: ReadonlySet<number>; lines: ReadonlySet<number> };
}

/** The prize-level symbol that best matches an amount (in units). */
function symbolFor(units: number): number {
  let idx = 1;
  PRIZE_MULTS.forEach((m, i) => {
    if (i > 0 && units >= m) idx = i;
  });
  return idx;
}

const SYMBOL_GLYPHS = ['🧧', '🏮', '🍊', '🧨', '🎐', '🎋', '🐲', '🎊'];
/** The five letters over the board's columns (九命连珠喵; M E O W S in English). */
const bingoHead = () => [...t('九命连珠喵')];

function useCls(layout: Layout, revealed: boolean, proven?: ReadonlySet<number>) {
  const winners = revealed ? new Set(winningCells(layout)) : new Set<number>();
  const anyWin = winners.size > 0;
  // before the card is done, a win already scratched into view lights up at once
  return (i: number) => (revealed ? (winners.has(i) ? 'win' : anyWin ? 'dim' : '') : proven?.has(i) ? 'win' : '');
}

/** A caption printed on the ticket itself, outside the foil (like 中奖号码 / 我的号码 on a real one). */
function Cap({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`cap ${className}`}>{children}</div>;
}

/**
 * A separate patch of foil (data-foil): the part of the ticket under it is printed on a security
 * pattern and covered until scratched. `label`: 'main' takes the card's foil label; other text is a
 * small caption printed on the coating; '' is just the coating.
 */
function Spot({ label = '', className = '', children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    <div className={`spot ${className}`} data-foil={label}>
      {children}
    </div>
  );
}

function NumbersBody({ l, unit, cls, offset = 0, symbol }: { l: NumbersLayout; unit: number; cls: (i: number) => string; offset?: number; symbol?: string }) {
  const fmt = useFmt();
  return (
    <>
      <Cap>{t('幸运号码')}</Cap>
      <Spot className="lucky">
        {l.winning.map((n, j) => (
          <div key={n} className="ball">
            <span className="zi" data-zone={`n${j}`}>
              {n}
            </span>
          </div>
        ))}
      </Spot>
      <Cap>{t('我的号码')}</Cap>
      <Spot label="main" className={`mine ${l.mine.length > 6 ? 'wide' : ''}`}>
        {l.mine.map((m, i) => (
          <div key={i} className={`slot ${cls(i + offset)}`}>
            <span className="zi" data-zone={`m${i}`}>
              <b>{m.n === 0 ? symbol : m.n}</b>
              <small>{fmt(m.units * unit)}</small>
            </span>
          </div>
        ))}
      </Spot>
    </>
  );
}

/** A star tile of the 凑星 card: its value in stars (J, Q, K count 10; an ace counts 11). */
function StarTile({ rank }: { rank: number }) {
  return (
    <span className="pcard star">
      <b>{rank === 1 ? 11 : Math.min(rank, 10)}</b>
      <i>★</i>
    </span>
  );
}

/**
 * The play area of the ticket. Like a real one, captions are printed in the open (中奖号码,
 * 我的号码, 倍数…) and each area has its own patch of foil (Spot); the foil canvas is painted only
 * over those patches.
 */
export function Face({ layout, unit, tier, revealed, proven }: FaceProps): ReactElement {
  const fmt = useFmt();
  const def = tierDef(tier);
  const cls = useCls(layout, revealed, proven?.cells);

  switch (layout.kind) {
    case 'match3':
      return (
        <div className="face m3">
          <Cap>{t('游戏区')}</Cap>
          <Spot label="main" className="grid3">
            {layout.cells.map((s, i) => (
              <div key={i} className={`cell ${cls(i)}`}>
                <span className="zi" data-zone={`s${i}`}>
                  {def.symbols[s]}
                </span>
              </div>
            ))}
          </Spot>
        </div>
      );
    case 'numbers':
      return (
        <div className="face nums">
          <NumbersBody l={layout} unit={unit} cls={cls} />
        </div>
      );
    case 'treasure':
      return (
        <div className="face chest">
          <Cap>{t('宝箱')}</Cap>
          <div className="chest-grid">
            {layout.boxes.map((b, i) => (
              <Spot key={i} label={t('宝箱')} className={`cell ${cls(i)}`}>
                <span className="zi" data-zone={`t${i}`}>
                  <span>{b > 0 ? def.symbols[symbolFor(b)] : '🦴'}</span>
                  <b>{b > 0 ? fmt(b * unit) : t('空')}</b>
                </span>
              </Spot>
            ))}
          </div>
        </div>
      );
    case 'multiplier':
      return (
        <div className="face mult">
          <Cap>{t('奖金区')}</Cap>
          <Spot label="main" className="amts">
            {layout.amounts.map((a, i) => (
              <div key={i} className={`amt ${cls(i)}`}>
                <span className="zi" data-zone={`a${i}`}>
                  <span style={{ fontSize: 26 }}>{a > 0 ? '🪙' : '🥣'}</span>
                  <b>{a > 0 ? fmt(a * unit) : t('空碗')}</b>
                </span>
              </div>
            ))}
          </Spot>
          <div className="x">
            <span>{t('奖金合计 × 倍数')}</span>
            <Spot label={t('倍数')} className="xbox">
              <b className="zi" data-zone="x">
                {layout.mult}
              </b>
            </Spot>
          </div>
        </div>
      );
    case 'lines': {
      const lines = revealed ? new Set(winningLines(layout)) : new Set(proven?.lines ?? []);
      // the line prizes are printed in the open at the end of each line: rows on the right, columns
      // along the bottom, diagonals in the corner; only the paws are under the foil
      const lp = (i: number) => (
        <div key={`l${i}`} className={`lp ${lines.has(i) ? 'on' : ''}`}>
          {fmt(layout.prizes[i] * unit)}
        </div>
      );
      return (
        <div className="face lines">
          <Cap>{t('游戏区')}</Cap>
          <div className="lines-grid">
            <Spot label="main" className="paws">
              {layout.paws.map((p, i) => (
                <div key={i} className={`cell ${cls(i)}`}>
                  {/* a fixed 1em box either way: an empty cell must be scratched like a paw, or the zones would give the paws away */}
                  <span className="zi pawbox" data-zone={`p${i}`}>
                    {p ? '🐾' : <span style={{ opacity: 0.25 }}>·</span>}
                  </span>
                </div>
              ))}
            </Spot>
            <div className="lp-col">{[0, 1, 2].map(lp)}</div>
            <div className="lp-row">{[3, 4, 5].map(lp)}</div>
            <div className="lp diag">
              <span className={lines.has(6) ? 'on' : ''}>↘{fmt(layout.prizes[6] * unit)}</span>
              <span className={lines.has(7) ? 'on' : ''}>↙{fmt(layout.prizes[7] * unit)}</span>
            </div>
          </div>
        </div>
      );
    }
    case 'beat':
      return (
        <div className="face beat">
          <Cap>{t('对方点数')}</Cap>
          <span />
          <Cap>{t('我的点数')}</Cap>
          <Spot className="bcol">
            {layout.rows.map((r, i) => (
              <div key={i} className={`bcell ${cls(i)}`}>
                <span className="zi them" data-zone={`h${i}`}>
                  {r.them}
                </span>
              </div>
            ))}
          </Spot>
          <div className="vs-col" aria-hidden>
            {layout.rows.map((_, i) => (
              <span key={i} className="vs">
                VS
              </span>
            ))}
          </div>
          <Spot label="main" className="bcol">
            {layout.rows.map((r, i) => (
              <div key={i} className={`bcell ${cls(i)}`}>
                <span className="zi me" data-zone={`m${i}`}>
                  <b>{r.me}</b>
                  <small>{fmt(r.units * unit)}</small>
                </span>
              </div>
            ))}
          </Spot>
        </div>
      );
    case 'symbol':
      return (
        <div className="face sym">
          <Cap>{t('游戏区')}</Cap>
          <Spot label="main" className="grid4">
            {layout.cells.map((c, i) => (
              <div key={i} className={`cell ${cls(i)}`}>
                <span className="zi" data-zone={`s${i}`}>
                  <span>{SYMBOL_GLYPHS[c.s]}</span>
                  <small>{fmt(c.units * unit)}</small>
                </span>
              </div>
            ))}
          </Spot>
        </div>
      );
    case 'slots':
      return (
        <div className="face slots">
          <div className="srow caps">
            <Cap>{t('图案')}</Cap>
            <Cap>{t('该排奖金')}</Cap>
          </div>
          {layout.rows.map((r, i) => (
            <div key={i} className={`srow ${cls(i)}`}>
              <Spot className="reels">
                {r.reels.map((s, j) => (
                  <div key={j} className="reel">
                    <span className="zi" data-zone={`r${i}-${j}`}>
                      {def.symbols[s]}
                    </span>
                  </div>
                ))}
              </Spot>
              <Spot className="sprize">
                <span className="zi" data-zone={`rp${i}`}>
                  {fmt(r.units * unit)}
                </span>
              </Spot>
            </div>
          ))}
        </div>
      );
    case 'blackjack':
      return (
        <div className="face bj">
          <div className="dealer">
            <span>{t('守关喵')}</span>
            <Spot className="dbox">
              <b className="zi" data-zone="d">
                {layout.dealer}
              </b>
            </Spot>
          </div>
          {layout.hands.map((h, i) => (
            <div key={i} className="hand-wrap">
              <Cap>{t('第 {n} 组', { n: i + 1 })}</Cap>
              <Spot className={`hand ${cls(i)}`}>
                <div className="cards">
                  {h.cards.map((c, j) => (
                    <span key={j} className="zi" data-zone={`k${i}-${j}`}>
                      <StarTile rank={c} />
                    </span>
                  ))}
                </div>
                <span className="zi hprize" data-zone={`kp${i}`}>
                  {fmt(h.units * unit)}
                </span>
                {revealed && <small className="htotal">{isBlackjack(h.cards) ? t('凑满 21 ×{x}', { x: BJ_TRIPLE }) : t('{n} 星', { n: bjTotal(h.cards) })}</small>}
              </Spot>
            </div>
          ))}
        </div>
      );
    case 'bingo':
      return (
        <div className="face calls">
          <Cap>{t('幸运号码')}</Cap>
          <Spot label="main" className="calls-grid">
            {layout.calls.map((n, i) => (
              <div key={i} className="call">
                <span className="zi" data-zone={`c${i}`}>
                  {n}
                </span>
              </div>
            ))}
          </Spot>
        </div>
      );
    case 'words':
      return (
        <div className="face chars">
          <Cap>{t('我的字')}</Cap>
          <Spot label="main" className="chars-grid">
            {layout.mine.map((ch, i) => (
              <div key={i} className="char">
                <span className="zi" data-zone={`w${i}`} data-glyph>
                  {ch}
                </span>
              </div>
            ))}
          </Spot>
        </div>
      );
    case 'combo':
      return (
        <div className="face nums combo">
          <div className="area-label">{t('游戏一 · 对号码')}</div>
          <NumbersBody l={layout.main} unit={unit} cls={cls} symbol="🐉" />
          <div className="area-label">{t('游戏二 · 奖中奖')}</div>
          <Spot className="bonus">
            {layout.bonus.cells.map((c, i) => (
              <div key={i} className={`slot ${cls(i + layout.main.mine.length)}`}>
                <span className="zi" data-zone={`b${i}`}>
                  <b>{t(BONUS_CHARS[c.c])}</b>
                  <small>{fmt(c.units * unit)}</small>
                </span>
              </div>
            ))}
          </Spot>
        </div>
      );
  }
}

/** The part of the ticket printed in the open, above the foil (bingo board, 集字 word list). */
export function FaceOpen({ layout, revealed, opened, proven }: FaceProps): ReactElement | null {
  if (layout.kind === 'bingo') {
    // daub a square as soon as its number has been scratched open among the calls
    const seen = revealed ? layout.calls : layout.calls.filter((_, i) => opened?.has(`c${i}`));
    const marked = bingoMarked(layout.board, seen);
    const win = revealed ? new Set(bingoResult(layout.board, layout.calls).cells) : new Set(proven?.cells ?? []);
    return (
      <div className="bingo" aria-label={t('连珠卡')}>
        {bingoHead().map((h, i) => (
          <div key={i} className="bh">
            {h}
          </div>
        ))}
        {layout.board.map((n, i) => (
          <div key={i} className={`bc ${marked[i] ? 'daub' : ''} ${win.has(i) ? 'win' : ''}`}>
            {i === BINGO_FREE ? '🐾' : n}
          </div>
        ))}
      </div>
    );
  }
  if (layout.kind === 'words') {
    const found = new Set(revealed ? layout.mine : layout.mine.filter((_, i) => opened?.has(`w${i}`)));
    const done = new Set(revealed ? completedWords(layout.words, layout.mine) : completedWords(layout.words, [...found]));
    return (
      <div className="wordlist" aria-label={t('词语')}>
        {layout.words.map((w, i) => (
          <span key={w} className={`word ${done.has(i) ? 'done' : ''}`} data-glyph>
            {[...w].map((ch, j) => (
              <i key={j} className={found.has(ch) ? 'got' : ''}>
                {ch}
              </i>
            ))}
          </span>
        ))}
      </div>
    );
  }
  return null;
}

/** How a card is played, in a sentence or two (shown behind the card's 「?」). */
export function ruleText(layout: Layout): string {
  switch (layout.kind) {
    case 'match3':
      return t('刮出三个一样的图案，得这个图案的奖金。');
    case 'numbers':
      return t('我的号码对上任一幸运号码，得它下面的奖金。');
    case 'treasure':
      return t('宝箱里刮出的奖金都归你。');
    case 'multiplier':
      return t('刮出的奖金加起来，再乘以倍数。');
    case 'lines':
      return t('三个爪印连成一线（横、竖、斜），得线端的奖金。');
    case 'beat':
      return t('同一行我的数比对面大，得这一行的奖金；一样大不算。');
    case 'symbol':
      return t('刮出🧧得它下面的奖金，刮出🏮得 {x} 倍。', { x: LANTERN_X });
    case 'slots':
      return t('同一排三个一样，得这一排右边的奖金。');
    case 'blackjack':
      return t('一组两颗星加起来比守关喵大，得这一组的奖金；正好凑满 21，奖金 ×{x}（两颗 11 合计算 12）。', { x: BJ_TRIPLE });
    case 'bingo':
      return t('刮出的幸运号码会在上面的连珠卡上标出（中间格免费）。连成下面的图案之一就中，只算最高的一个。');
    case 'words':
      return t('刮出的字会点亮上面的词，拼成的词越多奖越大。');
    case 'combo':
      return t('游戏一：我的号码对上任一幸运号码，得它下面的奖金；刮出🐉得 {x} 倍。游戏二：刮出「{w}」字得它的奖金。两个游戏都算。', { x: COMBO_X, w: t(BONUS_CHARS[0]) });
  }
}

/** The prize key printed on the ticket, under the title. */
export function Legend({ layout, tier, unit, showRule = false }: { layout: Layout; tier: number; unit: number; showRule?: boolean }): ReactElement | null {
  const fmt = useFmt();
  const def = tierDef(tier);
  const levels = [7, 6, 5, 4, 3, 2, 1];
  let key: ReactNode = null;
  if (layout.kind === 'match3') {
    key = levels.map((l) => (
      <span key={l}>
        {def.symbols[l]}
        {def.symbols[l]}
        {def.symbols[l]}={fmt(PRIZE_MULTS[l] * unit)}
      </span>
    ));
  } else if (layout.kind === 'bingo') {
    key = BINGO_PATTERNS.slice()
      .reverse()
      .map((p) => (
        <span key={p.level}>
          {t(p.name)}={fmt(PRIZE_MULTS[p.level] * unit)}
        </span>
      ));
  } else if (layout.kind === 'words') {
    key = levels.map((l) => (
      <span key={l}>
        {l === 1 ? t('拼成1个') : t('拼成{n}个', { n: l })}={fmt(PRIZE_MULTS[l] * unit)}
      </span>
    ));
  }
  if (!showRule && !key) return null;
  return (
    <div className="legend" aria-label={t('玩法与奖金表')}>
      {showRule && <p className="rule">{ruleText(layout)}</p>}
      {key}
    </div>
  );
}

/** Ticket number printed on the card: game number (by tier), pack and ticket — like a real ticket. */
export function ticketNumber(tier: number, uid: string): string {
  const n = parseInt(uid.replace(/[^0-9a-z]/gi, '').slice(0, 9) || '0', 36);
  const pack = String(Math.floor(n / 1000) % 10_000_000).padStart(7, '0');
  const ticket = String(n % 150).padStart(3, '0');
  return `${2600 + tier}-${pack}-${ticket}`;
}

/** A decorative bar code drawn from the ticket number (it encodes nothing). */
export function Barcode({ value }: { value: string }) {
  const digits = value.replace(/\D/g, '');
  let x = 0;
  const bars: ReactElement[] = [];
  for (let i = 0; i < digits.length; i++) {
    const d = Number(digits[i]);
    for (const w of [1 + (d % 3), 1 + ((d >> 1) % 2), 1 + ((d + i) % 3)]) {
      bars.push(<rect key={bars.length} x={x} y={0} width={w} height={22} />);
      x += w + 1 + ((d + w) % 2);
    }
  }
  return (
    <svg className="barcode" viewBox={`0 0 ${x} 22`} preserveAspectRatio="none" aria-hidden>
      {bars}
    </svg>
  );
}

/** A mark too long for one line breaks only at its dots: "Game card ·" / "Not a lottery", never "Not a" / "lottery". */
const keepWords = (s: string) =>
  s
    .split(' · ')
    .map((part) => part.replace(/ /g, '\u00a0'))
    .join(' · ');

/** Footer printed along the bottom of every ticket. */
export function TicketFooter({ tier, uid }: { tier: number; uid: string }) {
  const no = ticketNumber(tier, uid);
  return (
    <div className="ticket-foot">
      <div className="tf-code">
        <Barcode value={no} />
        {/* on every card: a game card, plainly not a lottery ticket */}
        <span className="mark" data-testid="not-lottery">
          {keepWords(t('娱乐卡 · 非彩票'))}
        </span>
      </div>
      <div className="tf-text">
        <span className="num">
          {t('卡号')} <span className="no">{no}</span>
        </span>
      </div>
    </div>
  );
}

export { LEVEL_NAMES };
