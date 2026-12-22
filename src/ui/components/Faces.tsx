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
const SUITS = ['♠', '♥', '♣', '♦'];
const RANKS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const BINGO_HEAD = ['B', 'I', 'N', 'G', 'O'];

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
      <Cap>中奖号码</Cap>
      <Spot className="lucky">
        {l.winning.map((n, j) => (
          <div key={n} className="ball">
            <span className="zi" data-zone={`n${j}`}>
              {n}
            </span>
          </div>
        ))}
      </Spot>
      <Cap>我的号码</Cap>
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

function PlayingCard({ rank, suit }: { rank: number; suit: number }) {
  return (
    <span className={`pcard ${suit % 2 ? 'red' : ''}`}>
      <b>{RANKS[rank]}</b>
      <i>{SUITS[suit]}</i>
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
          <Cap>游戏区</Cap>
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
          <Cap>宝箱</Cap>
          <div className="chest-grid">
            {layout.boxes.map((b, i) => (
              <Spot key={i} label="宝箱" className={`cell ${cls(i)}`}>
                <span className="zi" data-zone={`t${i}`}>
                  <span>{b > 0 ? def.symbols[symbolFor(b)] : '🦴'}</span>
                  <b>{b > 0 ? fmt(b * unit) : '空'}</b>
                </span>
              </Spot>
            ))}
          </div>
        </div>
      );
    case 'multiplier':
      return (
        <div className="face mult">
          <Cap>奖金区</Cap>
          <Spot label="main" className="amts">
            {layout.amounts.map((a, i) => (
              <div key={i} className={`amt ${cls(i)}`}>
                <span className="zi" data-zone={`a${i}`}>
                  <span style={{ fontSize: 26 }}>{a > 0 ? '💴' : '🥣'}</span>
                  <b>{a > 0 ? fmt(a * unit) : '空碗'}</b>
                </span>
              </div>
            ))}
          </Spot>
          <div className="x">
            <span>奖金合计 × 倍数</span>
            <Spot label="倍数" className="xbox">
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
          <Cap>游戏区</Cap>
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
          <Cap>对方点数</Cap>
          <span />
          <Cap>我的点数</Cap>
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
          <Cap>游戏区</Cap>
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
            <Cap>图案</Cap>
            <Cap>该排奖金</Cap>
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
            <span>庄家点数</span>
            <Spot className="dbox">
              <b className="zi" data-zone="d">
                {layout.dealer}
              </b>
            </Spot>
          </div>
          {layout.hands.map((h, i) => (
            <div key={i} className="hand-wrap">
              <Cap>第 {i + 1} 手</Cap>
              <Spot className={`hand ${cls(i)}`}>
                <div className="cards">
                  {h.cards.map((c, j) => (
                    <span key={j} className="zi" data-zone={`k${i}-${j}`}>
                      <PlayingCard rank={c} suit={h.suits[j]} />
                    </span>
                  ))}
                </div>
                <span className="zi hprize" data-zone={`kp${i}`}>
                  {fmt(h.units * unit)}
                </span>
                {revealed && <small className="htotal">{isBlackjack(h.cards) ? `21点 ×${BJ_TRIPLE}` : `${bjTotal(h.cards)} 点`}</small>}
              </Spot>
            </div>
          ))}
        </div>
      );
    case 'bingo':
      return (
        <div className="face calls">
          <Cap>开奖号码</Cap>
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
          <Cap>我的字</Cap>
          <Spot label="main" className="chars-grid">
            {layout.mine.map((ch, i) => (
              <div key={i} className="char">
                <span className="zi" data-zone={`w${i}`}>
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
          <div className="area-label">游戏一 · 对号码</div>
          <NumbersBody l={layout.main} unit={unit} cls={cls} symbol="🐉" />
          <div className="area-label">游戏二 · 奖中奖</div>
          <Spot className="bonus">
            {layout.bonus.cells.map((c, i) => (
              <div key={i} className={`slot ${cls(i + layout.main.mine.length)}`}>
                <span className="zi" data-zone={`b${i}`}>
                  <b>{BONUS_CHARS[c.c]}</b>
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
      <div className="bingo" aria-label="宾果卡">
        {BINGO_HEAD.map((h) => (
          <div key={h} className="bh">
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
      <div className="wordlist" aria-label="词语">
        {layout.words.map((w, i) => (
          <span key={w} className={`word ${done.has(i) ? 'done' : ''}`}>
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

/** Rule wording in the style printed on real tickets. */
export function ruleText(layout: Layout): string {
  switch (layout.kind) {
    case 'match3':
      return '刮开覆盖膜，如果出现三个相同的图案，即中得该图案对应的奖金。';
    case 'numbers':
      return '刮开覆盖膜，如果「我的号码」中任意一个与「中奖号码」之一相同，即中得该号码下方所示的奖金。';
    case 'treasure':
      return '刮开覆盖膜，如果出现奖金，即中得该奖金；多个奖金兼中兼得。';
    case 'multiplier':
      return '刮开覆盖膜，刮出的奖金相加，再乘以「倍数」框中的倍数，即为所得奖金。';
    case 'lines':
      return '刮开覆盖膜，如果三个爪印连成一线（横、竖、斜），即中得该线末端所示的奖金。';
    case 'beat':
      return '刮开覆盖膜，如果同一行「我的点数」大于「对方点数」，即中得该行奖金；点数相同不中奖。';
    case 'symbol':
      return `刮开覆盖膜，如果出现🧧，即中得其下方奖金；出现🏮，中得其下方奖金的 ${LANTERN_X} 倍。`;
    case 'slots':
      return '刮开覆盖膜，如果同一横排出现三个相同的图案，即中得该排右侧所示的奖金。';
    case 'blackjack':
      return `两张牌点数相加（A 算 11，两张 A 算 12；J、Q、K 算 10），大于「庄家点数」即中得该手奖金；两张牌正好 21 点，奖金 ×${BJ_TRIPLE}。`;
    case 'bingo':
      return '刮开涂层里的开奖号码，上方宾果卡上相同的号码会被标记（中间为免费格）。完成下列图案之一即中奖，只按最高的一个图案计奖。';
    case 'words':
      return '刮开涂层里的字，上方词语的每个字都刮出来，就算拼成这个词。拼成的词越多，奖金越高。';
    case 'combo':
      return `游戏一：「我的号码」与任一「中奖号码」相同，即中得该号码下方奖金；刮出🐉，中得其下方奖金的 ${COMBO_X} 倍。游戏二：刮出「奖」字，即中得该奖金。两个游戏兼中兼得。`;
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
          {p.name}={fmt(PRIZE_MULTS[p.level] * unit)}
        </span>
      ));
  } else if (layout.kind === 'words') {
    key = levels.map((l) => (
      <span key={l}>
        拼成{l}个={fmt(PRIZE_MULTS[l] * unit)}
      </span>
    ));
  }
  if (!showRule && !key) return null;
  return (
    <div className="legend" aria-label="玩法与奖金表">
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

/** Footer printed along the bottom of every ticket. */
export function TicketFooter({ tier, uid, winRate }: { tier: number; uid: string; winRate: number }) {
  const no = ticketNumber(tier, uid);
  return (
    <div className="ticket-foot">
      <div className="tf-code">
        <Barcode value={no} />
        {/* printed to look like coating, as on a real ticket: it is for the lottery shop, not the player */}
        <span className="guard" aria-label="保安区，请勿刮开">
          保安区 · 请勿刮开
        </span>
      </div>
      <div className="tf-text">
        <span className="num">票号 {no}</span>
        <span>{winRate >= 1 ? '必中' : `中奖率 1:${(1 / winRate).toFixed(2)}`}</span>
      </div>
    </div>
  );
}

export { LEVEL_NAMES };
