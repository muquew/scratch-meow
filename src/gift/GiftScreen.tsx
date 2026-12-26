import { useEffect, useRef, useState } from 'react';
import { useStore } from '../game/store';
import { Icon } from '../ui/components/Icon';
import { copyText, isNative, readClipboard, shareImage, shareText, APP_SCHEME } from '../platform/native';
import { GiftCard } from './GiftCard';
import { clipText, decodeGift, encodeGift, extractGiftCode, giftLink, giftLinkProblem, isFramed, LIMITS, refusedOnCard, sanitizePayload, shareBase, textUnits, tidyLines, type GiftPayload, type GiftRecord } from './codec';
import { EMOJI_CHOICES, GIFT_TEMPLATES, GIFT_THEMES, offeredTemplates, PICK_BOXES, templateById, templateTexts, type GiftTemplateId } from './templates';
import { sfx } from '../engine/audio';
import { setInnerBack } from '../ui/nav';
import { EN } from '../i18n/en';
import { lang, t } from '../i18n';

/** A new card from a template, its texts in the player's language. */
function fromTemplate(id: GiftTemplateId): GiftPayload {
  const tpl = templateById(id);
  const d = templateTexts(tpl);
  return { v: 1, t: id, th: tpl.theme, c: d.cover, h: d.headline, m: d.message, e: (lang() === 'en' && tpl.emojiEn) || tpl.emoji, o: d.options };
}

/* An unsent card being written is kept on this device: switching tabs, catching a red envelope or
   reloading the page never throws it away. It is cleared once the card is made or abandoned. */
const DRAFT_KEY = 'guaguamiao.giftDraft';

function loadDraft(): GiftPayload | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as Partial<GiftPayload> | null;
    if (!d || typeof d !== 'object' || !offeredTemplates().some((x) => x.id === d.t)) return null;
    const base = fromTemplate(d.t as GiftTemplateId);
    // a text left as the template's own (in either language, the draft may be from before a language
    // switch) becomes the template's text in this language
    const tpl = GIFT_TEMPLATES.find((x) => x.id === d.t)!;
    const defaults = (zh?: string) => (zh ? [zh, EN[zh]] : []);
    const own = (x: unknown, zh: string | undefined, now: string | undefined) => (typeof x === 'string' && defaults(zh).includes(x) ? now : x);
    d.c = own(d.c, tpl.cover, base.c) as string | undefined;
    d.h = own(d.h, tpl.headline, base.h) as string | undefined;
    d.m = own(d.m, tpl.message, base.m) as string | undefined;
    // the 男孩/女孩 answer and its welcome line, too
    for (const zh of ['是个男孩！', '是个女孩！', '欢迎我们的小王子 💙', '欢迎我们的小公主 🎀']) {
      if (d.h === zh || d.h === EN[zh]) d.h = t(zh);
      if (d.m === zh || d.m === EN[zh]) d.m = t(zh);
    }
    if (Array.isArray(d.o)) d.o = d.o.map((o, i) => own(o, tpl.options?.[i], base.o?.[i]) as string);
    const str = (x: unknown, fallback?: string) => (typeof x === 'string' ? x : fallback);
    return {
      ...base,
      th: GIFT_THEMES.some((x) => x.id === d.th) ? d.th! : base.th,
      c: str(d.c, base.c) ?? base.c,
      h: str(d.h, base.h),
      m: str(d.m, base.m),
      e: str(d.e, base.e),
      to: str(d.to),
      fr: str(d.fr),
      o: Array.isArray(d.o) ? d.o.filter((x): x is string => typeof x === 'string') : base.o,
    };
  } catch {
    return null;
  }
}

/** Has the sender changed anything from the template? (Just opening a template is not a draft.) */
function isDirty(p: GiftPayload): boolean {
  const base = fromTemplate(p.t);
  const keys = ['th', 'c', 'h', 'm', 'e', 'to', 'fr'] as const;
  if (keys.some((k) => (p[k] ?? '') !== (base[k] ?? ''))) return true;
  return JSON.stringify(p.o ?? []) !== JSON.stringify(base.o ?? []);
}

function saveDraft(p: GiftPayload | null) {
  try {
    if (p && isDirty(p)) localStorage.setItem(DRAFT_KEY, JSON.stringify(p));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* storage unavailable: the draft just lives in memory */
  }
}

/** Opens a card's page as a new history entry (so the back button returns here). */
export function openGiftRoute(code: string) {
  history.pushState({ gift: true }, '', `#/g/${code}`);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

/* The sender's 预览 of their own card: coming back (its button or the back key) returns to that
   card's share panel, not to the template list. */
let returnToShare: string | null = null;
export function setReturnToShare(code: string | null) {
  returnToShare = code;
}

/** Share info for a code: the link to send (if any) and the text to go with it. */
export function shareInfo(code: string, p: GiftPayload) {
  const base = shareBase(isNative);
  const url = base ? giftLink(base, code) : null;
  const appLink = `${APP_SCHEME}://g/${code}`;
  const text = url
    ? p.to
      ? t('{to}，我给你做了一张刮刮卡🎁 打开链接，用手指刮开看看：', { to: p.to })
      : t('我给你做了一张刮刮卡🎁 打开链接，用手指刮开看看：')
    : `${p.to ? t('{to}，我给你做了一张刮刮卡🎁 打开「刮刮喵」→ 送卡 → 粘贴这段口令就能刮：', { to: p.to }) : t('我给你做了一张刮刮卡🎁 打开「刮刮喵」→ 送卡 → 粘贴这段口令就能刮：')}\n${code}\n${t('（装了 App 也可直接点：{link}）', { link: appLink })}`;
  return { url, text, qrText: url ?? appLink };
}

/** The 男孩 / 女孩 answers, in the player's language. */
const gender = () => ({
  boy: { h: t('是个男孩！'), e: '👦', m: t('欢迎我们的小王子 💙') },
  girl: { h: t('是个女孩！'), e: '👧', m: t('欢迎我们的小公主 🎀') },
});

/** 男孩/女孩: sets the answer; the welcome line only if the sender hasn't written their own. */
function genderPick(p: GiftPayload, which: 'boy' | 'girl'): Partial<GiftPayload> {
  const G = gender();
  const g = G[which];
  // the welcome lines in either language count as ours (a draft may come from before a language switch)
  const ours = ['欢迎我们的小王子 💙', '欢迎我们的小公主 🎀'].flatMap((zh) => [zh, EN[zh]]);
  const ownMessage = !!p.m?.trim() && !ours.includes(p.m);
  const ownEmoji = !!p.e && !['🍼', G.boy.e, G.girl.e].includes(p.e);
  return { h: g.h, m: ownMessage ? p.m : g.m, e: ownEmoji ? p.e : g.e };
}

/** A limit as the editor's labels state it: in English, in letters (a Latin letter counts ½, see textUnits). */
const shownLimit = (n: number) => (lang() === 'en' ? n * 2 : n);

/** What the editor's preview shows while the card isn't complete yet. */
function previewOf(p: GiftPayload, mode: 'fixed' | 'random' | 'pick'): GiftPayload {
  if (mode === 'pick') return { ...p, o: Array.from({ length: PICK_BOXES }, (_, i) => p.o?.[i]?.trim() || t('格子 {n}', { n: i + 1 })) };
  // placeholder options only for a random draw (a fixed card, e.g. 性别揭晓 before 男孩/女孩 is picked, has none)
  if (mode === 'fixed') return { ...p, h: p.h || t('（写点什么）') };
  return { ...p, h: p.h || t('（写点什么）'), o: p.o && p.o.length >= 2 ? p.o : [t('选项一'), t('选项二')] };
}

/** An edit as the text before it, what it added, and the text after it (what it replaced is gone). */
function splitEdit(prev: string, next: string): { head: string; added: string; tail: string } {
  let p = 0;
  const max = Math.min(prev.length, next.length);
  while (p < max && prev[p] === next[p]) p++;
  let s = 0;
  while (s < max - p && prev[prev.length - 1 - s] === next[next.length - 1 - s]) s++;
  // never split a character made of two code units
  while (p > 0 && /[\uDC00-\uDFFF]/.test(next[p] ?? '')) p--;
  return { head: next.slice(0, p), added: next.slice(p, next.length - s), tail: next.slice(next.length - s) };
}

type FieldProps = {
  id: string;
  value: string;
  /** most characters, as a person counts them (an emoji is one) */
  limit: number;
  onValue(v: string): void;
  /** a message: kept to a few lines */
  lines?: boolean;
  multiline?: boolean;
  placeholder?: string;
  disabled?: boolean;
  onKeyDown?(e: React.KeyboardEvent): void;
};

/**
 * A text field held to its limit as a person counts characters (an emoji is one and is never cut in
 * half), behaving like the browser's own length limit: a keystroke into a full field is refused, with
 * the text and the caret left where they were; a paste is cut to fit. Text typed through an input
 * method (pinyin and the like) is checked once its characters are chosen — if the field was already
 * full before, the composition is refused as a whole.
 */
function LimitedField({ id, value, limit, onValue, lines = false, multiline = false, placeholder, disabled, onKeyDown }: FieldProps) {
  const composing = useRef(false);
  const before = useRef(value);
  const accept = (raw: string, prev: string, el: HTMLInputElement | HTMLTextAreaElement) => {
    let v = raw;
    let caret = el.selectionStart ?? raw.length;
    if (textUnits(raw) > limit) {
      // Like a browser's own length limit: what was typed or pasted (wherever the caret was) is cut to
      // what still fits; the text that was already there is never pushed out.
      const { head, added, tail } = splitEdit(prev, raw);
      const room = Math.max(0, limit - textUnits(head + tail));
      const kept = clipText(added, room);
      v = head + kept + tail;
      caret = (head + kept).length;
    }
    if (lines) {
      const tidy = tidyLines(v);
      if (tidy !== v) caret = Math.min(caret, tidy.length);
      v = tidy;
    }
    if (v !== raw) {
      // the field shows something other than what was typed: put the caret back where it belongs
      requestAnimationFrame(() => {
        if (document.activeElement === el) el.setSelectionRange(caret, caret);
      });
    }
    onValue(v);
  };
  const props = {
    id,
    className: 'input',
    value,
    placeholder,
    disabled,
    onKeyDown,
    onCompositionStart: () => {
      composing.current = true;
      before.current = value;
    },
    onCompositionEnd: (e: React.CompositionEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      composing.current = false;
      accept(e.currentTarget.value, before.current, e.currentTarget);
    },
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      // while characters are being chosen the text is left alone (checked at the end)
      if (composing.current) onValue(e.target.value);
      else accept(e.target.value, value, e.target);
    },
  };
  return multiline ? <textarea {...props} /> : <input {...props} />;
}

function Editor({ initial, onDone, onCancel }: { initial: GiftPayload; onDone(r: GiftRecord): void; onCancel(): void }) {
  const [p, setP] = useState<GiftPayload>(initial);
  const [round, setRound] = useState(0);
  const [newOpt, setNewOpt] = useState('');
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  const tapReveal = useStore((s) => s.settings.tapReveal);
  const tpl = templateById(p.t);
  // any edit clears a shown error: it was about the card as it was
  const set = (patch: Partial<GiftPayload>) => {
    setError('');
    setP((x) => ({ ...x, ...patch }));
  };
  useEffect(() => saveDraft(p), [p]);
  // an error is shown where the sender is looking
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [error]);
  const valid = sanitizePayload(p);
  const optionsFull = (p.o?.length ?? 0) >= LIMITS.options;

  const addOption = () => {
    const v = clipText(newOpt.trim(), LIMITS.option);
    if (!v || optionsFull) return;
    if (p.o?.includes(v)) {
      setNewOpt('');
      return; // already there
    }
    set({ o: [...(p.o ?? []), v] });
    setNewOpt('');
  };

  const create = () => {
    // a gift card is never mistaken for a lottery ticket: no lottery names, no ¥
    if ([p.to, p.fr, p.c, p.h, p.m, ...(p.o ?? [])].some(refusedOnCard)) {
      setError(t('卡上不能写彩票相关的字，也不能用 ¥ 符号'));
      return;
    }
    const clean = sanitizePayload(p);
    if (tpl.headlineRequired && !(p.h ?? '').trim()) {
      setError(t(tpl.headlineRequired));
      return;
    }
    // a prefilled prompt like "口令：" alone isn't a message yet: prompt words and punctuation don't count
    // a red packet needs the code itself, not just the words around it ("支付宝口令：")
    if (clean && tpl.messageRequired && (clean.m ?? '').replace(/支付宝|微信|淘宝|吱|QQ|红包|口令|密码|领取|复制|打开|alipay|wechat|taobao|red ?packet|lucky ?envelope|envelope|code|password|copy|open|claim|[\s\p{P}\p{S}]/giu, '') === '') {
      setError(t(tpl.messageRequired));
      return;
    }
    if (!clean) {
      setError(tpl.mode === 'random' ? t('至少要有 2 个选项') : tpl.mode === 'pick' ? t('三个格子都要写上东西') : t('刮开后的大字不能为空'));
      return;
    }
    // the same card made again is the same link (one entry in the list); a new card gets its own
    const same = useStore.getState().gifts.made.find((r) => JSON.stringify(r.payload) === JSON.stringify(clean));
    const code = same?.code ?? encodeGift(clean, Math.random().toString(36).slice(2, 6));
    onDone({ id: code.slice(-10) + Date.now().toString(36), createdAt: Date.now(), code, payload: clean });
  };

  return (
    <>
      <div className="row" style={{ marginBottom: 10 }}>
        <button className="btn small" onClick={onCancel}>
          <Icon name="back" /> {t('返回')}
        </button>
        <div className="section-title" style={{ margin: 0 }}>
          {tpl.icon} {t(tpl.name)}
        </div>
      </div>

      <div style={{ marginBottom: 12 }}>
        <GiftCard payload={valid ?? previewOf(p, tpl.mode)} round={round} tapReveal={tapReveal} />
        {tpl.mode === 'random' && <p className="muted" style={{ margin: '6px 0 0', textAlign: 'center' }}>{t('试刮不算数')}</p>}
        <div style={{ textAlign: 'center', marginTop: 8 }}>
          <button className="btn small" onClick={() => setRound((r) => r + 1)}>
            <Icon name="refresh" /> {t('重新盖上涂层试刮')}
          </button>
        </div>
      </div>

      <div className="panel">
        <div className="field">
          <label htmlFor="g-to">
            {t('送给')} <small>{t('{n} 字内，可不填', { n: shownLimit(LIMITS.name) })}</small>
          </label>
          <LimitedField id="g-to" value={p.to ?? ''} limit={LIMITS.name} placeholder={t('TA 的名字')} onValue={(v) => set({ to: v })} />
        </div>
        <div className="field">
          <label htmlFor="g-cover">
            {t('涂层上的字')} <small>{t('刮开前就能看到')}</small>
          </label>
          <LimitedField id="g-cover" value={p.c} limit={LIMITS.cover} onValue={(v) => set({ c: v })} />
        </div>
        {tpl.mode === 'pick' ? (
          <>
            {Array.from({ length: PICK_BOXES }, (_, i) => (
              <div className="field" key={i}>
                <label htmlFor={`g-o${i}`}>
                  {t('格子 {n} 里藏的', { n: i + 1 })} <small>{t('{n} 字内，位置会随机打乱', { n: shownLimit(LIMITS.option) })}</small>
                </label>
                <LimitedField
                  id={`g-o${i}`}
                  value={p.o?.[i] ?? ''}
                  limit={LIMITS.option}
                  placeholder={[t('奶茶一杯'), t('按摩十分钟'), t('家务我包一天')][i]}
                  onValue={(v) => {
                    const o = Array.from({ length: PICK_BOXES }, (_, j) => p.o?.[j] ?? '');
                    o[i] = v;
                    set({ o });
                  }}
                />
              </div>
            ))}
            <div className="field">
              <label htmlFor="g-m">
                {t('刮开后显示的话')} <small>{t('{n} 字内，可不填', { n: shownLimit(LIMITS.message) })}</small>
              </label>
              <LimitedField multiline lines id="g-m" value={p.m ?? ''} limit={LIMITS.message} placeholder={tpl.messageHint && t(tpl.messageHint)} onValue={(v) => set({ m: v })} />
            </div>
          </>
        ) : tpl.mode === 'fixed' ? (
          <>
            <div className="field">
              <label htmlFor="g-h">
                {t('刮开后的大字')} <small>{t('{n} 字内，必填', { n: shownLimit(LIMITS.headline) })}</small>
              </label>
              <LimitedField id="g-h" value={p.h ?? ''} limit={LIMITS.headline} placeholder={tpl.headlineHint && t(tpl.headlineHint)} onValue={(v) => set({ h: v })} />
              {p.t === 'gender' && (
                <div className="chips" style={{ marginTop: 6 }}>
                  <button className="chip" aria-pressed={p.h === gender().boy.h} onClick={() => set(genderPick(p, 'boy'))}>
                    👦 {t('男孩')}
                  </button>
                  <button className="chip" aria-pressed={p.h === gender().girl.h} onClick={() => set(genderPick(p, 'girl'))}>
                    👧 {t('女孩')}
                  </button>
                </div>
              )}
            </div>
            <div className="field">
              <label htmlFor="g-m">
                {t('补充的话')} <small>{t('{n} 字内', { n: shownLimit(LIMITS.message) })}</small>
              </label>
              <LimitedField multiline lines id="g-m" value={p.m ?? ''} limit={LIMITS.message} placeholder={tpl.messageHint && t(tpl.messageHint)} onValue={(v) => set({ m: v })} />
            </div>
          </>
        ) : (
          <div className="field">
            <label htmlFor="g-opt">
              {t('选项（每次刮随机出一个）')} <small>{p.o?.length ?? 0}/{LIMITS.options}</small>
            </label>
            <div className="chips" style={{ marginBottom: 6 }}>
              {(p.o ?? []).map((o, i) => (
                <span key={i} className="chip">
                  {o}
                  <button className="x" aria-label={t('删除 {o}', { o })} onClick={() => set({ o: p.o!.filter((_, j) => j !== i) })}>
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="row">
              <LimitedField
                id="g-opt"
                value={newOpt}
                limit={LIMITS.option}
                disabled={optionsFull}
                placeholder={optionsFull ? t('最多 {n} 个选项', { n: LIMITS.options }) : t('添加一个选项')}
                onValue={setNewOpt}
                // (Safari reports the Enter that confirms an input method as keyCode 229)
                onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229 && addOption()}
              />
              <button className="btn" onClick={addOption} aria-label={t('添加选项')} disabled={optionsFull}>
                <Icon name="plus" />
              </button>
            </div>
          </div>
        )}
        <div className="field">
          <label>{t('图案|emoji')}</label>
          <div className="chips">
            {EMOJI_CHOICES.map((e) => (
              <button key={e} className="emoji-pick" aria-pressed={p.e === e} onClick={() => set({ e })}>
                {e}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label>{t('配色')}</label>
          <div className="swatches">
            {GIFT_THEMES.map((th) => (
              <button key={th.id} className="swatch" style={{ background: th.bg }} aria-pressed={p.th === th.id} aria-label={t(th.name)} title={t(th.name)} onClick={() => set({ th: th.id })} />
            ))}
          </div>
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="g-from">
            {t('署名')} <small>{t('可不填')}</small>
          </label>
          <LimitedField id="g-from" value={p.fr ?? ''} limit={LIMITS.name} placeholder={t('你的名字')} onValue={(v) => set({ fr: v })} />
        </div>
      </div>
      {error && (
        <div className="panel" ref={errorRef} role="alert" style={{ color: 'var(--bad)', fontWeight: 800 }} data-testid="gift-error">
          {error}
        </div>
      )}
      <button className="btn big primary block" onClick={create} data-testid="gift-create">
        <Icon name="sparkle" /> {t('做好了，生成分享')}
      </button>
    </>
  );
}

function SharePanel({ record, onBack }: { record: GiftRecord; onBack(): void }) {
  const toast = useStore((s) => s.toast);
  const qrRef = useRef<HTMLCanvasElement>(null);
  const info = shareInfo(record.code, record.payload);
  const to = record.payload.to;
  // file downloads work in browsers, not inside the app shell or an embedded preview
  const canDownload = !isNative && !isFramed();

  // the QR library loads on demand: if it can't (a new version was published while this page stayed
  // open, and the old file is gone), say so and offer the reload instead of showing an empty square
  const [qrFailed, setQrFailed] = useState(false);
  useEffect(() => {
    // drawn large so the saved PNG stays sharp; CSS shows it at 200px
    let alive = true;
    void import('qrcode')
      .then(({ default: QRCode }) => (alive && qrRef.current ? QRCode.toCanvas(qrRef.current, info.qrText, { margin: 2, width: 600, errorCorrectionLevel: 'L' }) : undefined))
      .catch(() => {
        if (alive) setQrFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [info.qrText]);

  // 分享图: the cover and a QR code in one picture — in WeChat a picture always gets through
  const [poster, setPoster] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const inWeChat = typeof navigator !== 'undefined' && /MicroMessenger/i.test(navigator.userAgent);
  const makeImage = async () => {
    setMaking(true);
    try {
      const { makePoster } = await import('./poster');
      setPoster(await makePoster(record.payload, info.qrText));
    } catch {
      toast({ icon: '⚠️', title: t('分享图生成失败'), body: t('先发链接；或刷新页面再试'), tone: 'info' });
    } finally {
      setMaking(false);
    }
  };
  const savePoster = async () => {
    if (!poster) return;
    // plain file names: some browsers turn a Chinese one into "download" with no .png
    const r = await shareImage(poster, 'guaguamiao-card.png', t('送你一张刮刮卡'));
    if (r === 'saved') toast({ icon: '🖼️', title: t('图片已保存'), tone: 'good' });
    if (r === 'failed') toast({ icon: '⚠️', title: t('保存失败'), body: t('请长按图片保存'), tone: 'info' });
  };

  const share = async () => {
    const r = await shareText({ title: t('送你一张刮刮卡'), text: info.text, url: info.url ?? undefined });
    if (r === 'copied') toast({ icon: '📋', title: t('已复制，去聊天里粘贴发送吧'), tone: 'good' });
    if (r === 'failed') toast({ icon: '⚠️', title: t('分享失败'), body: t('请长按链接手动复制'), tone: 'info' });
  };
  const copy = async () => {
    const ok = await copyText(info.url ? `${info.text}${info.url}` : info.text);
    toast(ok ? { icon: '📋', title: t('已复制'), body: t('去微信/QQ 里粘贴发给 TA'), tone: 'good' } : { icon: '⚠️', title: t('复制失败'), body: t('请长按手动复制'), tone: 'info' });
  };
  const saveQr = () => {
    const c = qrRef.current;
    if (!c) return;
    const a = document.createElement('a');
    a.download = 'guaguamiao-qr.png';
    a.href = c.toDataURL('image/png');
    a.click();
  };

  return (
    <>
      <div className="row" style={{ marginBottom: 10 }}>
        <button className="btn small" onClick={onBack}>
          <Icon name="back" /> {t('完成')}
        </button>
        <div className="section-title" style={{ margin: 0 }}>
          {t('卡片做好啦')}
        </div>
      </div>
      <div className="panel share-box" data-testid="share-panel">
        {info.url ? (
          <p style={{ margin: 0, fontWeight: 800 }}>{to ? t('发给 {to}，打开就能刮', { to }) : t('发给 TA，打开就能刮')}</p>
        ) : (
          <p style={{ margin: 0, fontWeight: 800 }}>{to ? t('把口令发给 {to}，在「送卡」里粘贴就能刮', { to }) : t('把口令发给 TA，在「送卡」里粘贴就能刮')}</p>
        )}
        {info.url && !qrFailed && <canvas ref={qrRef} className="qr" aria-label={t('分享二维码')} />}
        {info.url && qrFailed && (
          <div className="qr-failed" data-testid="qr-failed">
            {t('二维码没加载出来（刮刮喵可能刚更新过）。链接照样能发；想要二维码，')}
            <button className="btn small" onClick={() => location.reload()}>
              {t('刷新一下')}
            </button>
          </div>
        )}
        <div className="link" data-testid="share-link" tabIndex={0} aria-label={info.url ? t('分享链接') : t('分享口令')}>
          {info.url ?? record.code}
        </div>
        <button className="btn big primary block" onClick={share}>
          <Icon name="share" /> {t('发送给 TA')}
        </button>
        <div className="row">
          <button className="btn grow" onClick={copy}>
            <Icon name="copy" /> {t('复制')}
          </button>
          {canDownload && info.url && !inWeChat && (
            <button className="btn grow" onClick={saveQr}>
              <Icon name="download" /> {t('存二维码')}
            </button>
          )}
          <button
            className="btn grow"
            onClick={() => {
              setReturnToShare(record.code);
              openGiftRoute(record.code);
            }}
            data-testid="gift-preview"
          >
            <Icon name="open" /> {t('预览')}
          </button>
        </div>
        <p className="muted" style={{ margin: 0 }}>{t('内容写在链接里，别放真正的秘密')}</p>
      </div>
      <div className="panel share-box" data-testid="poster-panel">
        <h2 style={{ margin: 0 }}>{t('发微信更稳：分享图')}</h2>
        <p className="muted" style={{ margin: 0 }}>{t('微信里链接被折叠时，发图片更稳')}</p>
        {poster ? (
          <>
            <img className="poster" src={poster} alt={t('分享图：刮刮卡封面和二维码')} data-testid="poster" />
            <p style={{ margin: 0, fontWeight: 800, textAlign: 'center' }}>{t('长按图片，保存或直接发给朋友')}</p>
            {!inWeChat && (
              <button className="btn big block" onClick={savePoster} data-testid="poster-save">
                <Icon name="download" /> {isNative ? t('分享图片') : t('保存图片')}
              </button>
            )}
          </>
        ) : (
          <button className="btn big block" onClick={makeImage} disabled={making} data-testid="poster-make">
            <Icon name="share" /> {making ? t('正在生成…') : t('生成分享图')}
          </button>
        )}
      </div>
    </>
  );
}

export function GiftScreen({ retap = 0 }: { retap?: number }) {
  const [view, setView] = useState<{ kind: 'home' } | { kind: 'edit'; p: GiftPayload } | { kind: 'share'; r: GiftRecord }>(() => {
    // (kept until the player moves on from that share panel: back, forward and back again still return to it)
    const back = returnToShare && useStore.getState().gifts.made.find((g) => g.code === returnToShare);
    if (back) return { kind: 'share', r: back };
    const draft = loadDraft();
    return draft ? { kind: 'edit', p: draft } : { kind: 'home' };
  });
  // tapping 送卡 again goes back to the template list (an unsent card stays saved as a draft)
  const [seenRetap, setSeenRetap] = useState(retap);
  if (retap !== seenRetap) {
    setSeenRetap(retap);
    if (view.kind !== 'home') setView({ kind: 'home' });
  }
  useEffect(() => {
    if (view.kind !== 'share') returnToShare = null;
  }, [view.kind]);
  // the back button (browser or phone) steps from the editor or a share panel back to the template list
  useEffect(() => {
    setInnerBack(() => {
      if (view.kind === 'home') return false;
      setView({ kind: 'home' });
      return true;
    });
    return () => setInnerBack(null);
  }, [view.kind]);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  /** a template chosen while another card is still half-written: asked about first, on the page */
  const [switchTo, setSwitchTo] = useState<GiftTemplateId | null>(null);
  useEffect(() => {
    if (!confirmDelete) return;
    const timer = setTimeout(() => setConfirmDelete(null), 3000);
    return () => clearTimeout(timer);
  }, [confirmDelete]);
  const made = useStore((s) => s.gifts.made);
  const received = useStore((s) => s.gifts.received);
  const addMadeGift = useStore((s) => s.addMadeGift);
  const deleteMadeGift = useStore((s) => s.deleteMadeGift);
  const toast = useStore((s) => s.toast);
  const [code, setCode] = useState('');

  const screenTop = () => document.querySelector('.screen')?.scrollTo({ top: 0 });

  const openCode = (text: string) => {
    const c = extractGiftCode(text);
    if (c && (decodeGift(c) || giftLinkProblem(c) === 'newer')) {
      // (a card from a newer version opens its page, which says to update)
      setCode('');
      openGiftRoute(c);
    } else toast({ icon: '🤔', title: t('没认出这张卡'), body: t('请粘贴完整的链接或口令'), tone: 'info' });
  };
  const fromClipboard = async () => {
    const text = await readClipboard();
    // no permission (or nothing copied): say so, rather than "not a card"
    if (!text.trim()) toast({ icon: '📋', title: t('读不到剪贴板'), body: t('请长按上面的输入框，手动粘贴'), tone: 'info' });
    else openCode(text);
  };
  const draft = view.kind === 'home' ? loadDraft() : null;
  const openTemplate = (id: GiftTemplateId, sure = false) => {
    if (draft && draft.t === id) setView({ kind: 'edit', p: draft });
    else {
      if (draft && !sure) {
        setSwitchTo(id);
        screenTop();
        return;
      }
      saveDraft(null);
      setView({ kind: 'edit', p: fromTemplate(id) });
    }
    setSwitchTo(null);
    screenTop();
  };

  if (view.kind === 'edit')
    return (
      <Editor
        initial={view.p}
        onCancel={() => setView({ kind: 'home' })}
        onDone={(r) => {
          saveDraft(null);
          addMadeGift(r);
          sfx.sparkle();
          setView({ kind: 'share', r });
          screenTop();
        }}
      />
    );
  if (view.kind === 'share') return <SharePanel record={view.r} onBack={() => setView({ kind: 'home' })} />;

  return (
    <>
      <div className="panel">
        <h2>{t('做一张刮刮卡送人')}</h2>
      </div>
      {draft && switchTo && (
        <div className="panel draft-banner" data-testid="draft-switch" role="alert">
          <b>{t('放弃没写完的「{from}」，改做「{to}」？', { from: t(templateById(draft.t).name), to: t(templateById(switchTo).name) })}</b>
          <div className="row">
            <button className="btn primary grow" data-testid="draft-switch-yes" onClick={() => openTemplate(switchTo, true)}>
              {t('改做「{name}」', { name: t(templateById(switchTo).name) })}
            </button>
            <button className="btn grow" data-testid="draft-switch-no" onClick={() => setSwitchTo(null)}>
              {t('先不换')}
            </button>
          </div>
        </div>
      )}
      {draft && !switchTo && (
        <div className="panel draft-banner" data-testid="draft-banner">
          <b>
            {templateById(draft.t).icon} {t('有一张没写完的「{name}」', { name: t(templateById(draft.t).name) })}
          </b>
          <div className="row">
            <button
              className="btn primary grow"
              data-testid="draft-continue"
              onClick={() => {
                setView({ kind: 'edit', p: draft });
                screenTop();
              }}
            >
              {t('继续写')}
            </button>
            <button
              className="btn grow"
              data-testid="draft-discard"
              onClick={() => {
                saveDraft(null);
                setView({ kind: 'home' });
                toast({ icon: '🗑️', title: t('草稿已丢弃'), tone: 'info' });
              }}
            >
              {t('不要了')}
            </button>
          </div>
        </div>
      )}
      <div className="tpl-grid">
        {offeredTemplates().map((tpl) => {
          const theme = GIFT_THEMES.find((x) => x.id === tpl.theme)!;
          return (
            <button
              key={tpl.id}
              className="tpl"
              style={{ background: theme.paper }}
              onClick={() => openTemplate(tpl.id)}
              data-testid={`tpl-${tpl.id}`}
            >
              <span className="ic">{tpl.icon}</span>
              <b>{t(tpl.name)}</b>
              <small>{t(tpl.desc)}</small>
            </button>
          );
        })}
      </div>

      <div className="section-title">{t('收到别人的卡？')}</div>
      <div className="panel">
        <div className="row">
          <input
            className="input"
            id="gift-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={t('粘贴链接或口令')}
            onKeyDown={(e) => e.key === 'Enter' && openCode(code)}
          />
          <button className="btn primary" onClick={() => openCode(code)} disabled={!code.trim()}>
            {t('打开')}
          </button>
        </div>
        <button className="btn small ghost" style={{ marginTop: 6 }} onClick={fromClipboard}>
          <Icon name="copy" size={16} /> {t('从剪贴板读取')}
        </button>
      </div>

      {made.length > 0 && (
        <>
          <div className="section-title">
            {t('我做的卡')} <span className="muted">{t('{n} 张', { n: made.length })}</span>
          </div>
          <div className="gift-list">
            {made.map((r) => (
              <div key={r.id} className="gift-item">
                <span className="ic">{r.payload.e ?? templateById(r.payload.t).icon}</span>
                <div>
                  <b>
                    {r.payload.to ? t('给 {to}', { to: r.payload.to }) : t(templateById(r.payload.t).name)} · {r.payload.h ?? r.payload.o?.slice(0, 3).join('/')}
                  </b>
                  <small>{new Date(r.createdAt).toLocaleDateString()}</small>
                </div>
                <div className="row" style={{ gap: 4 }}>
                  <button className="btn small" onClick={() => setView({ kind: 'share', r })} aria-label={t('再次分享')}>
                    <Icon name="share" size={18} />
                  </button>
                  {confirmDelete === r.id ? (
                    <button
                      className="btn small"
                      style={{ color: 'var(--bad)' }}
                      onClick={() => {
                        deleteMadeGift(r.id);
                        setConfirmDelete(null);
                      }}
                      data-testid="gift-delete-confirm"
                    >
                      {t('删除？')}
                    </button>
                  ) : (
                    <button className="btn small" onClick={() => setConfirmDelete(r.id)} aria-label={t('删除')} data-testid="gift-delete">
                      <Icon name="trash" size={18} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      {received.length > 0 && (
        <>
          <div className="section-title">
            {t('收到的卡')} <span className="muted">{t('{n} 张', { n: received.length })}</span>
          </div>
          <div className="gift-list">
            {received.map((r) => (
              <button key={r.id} className="gift-item" style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => openGiftRoute(r.code)}>
                <span className="ic">{r.payload.e ?? templateById(r.payload.t).icon}</span>
                <div>
                  <b>{r.payload.fr ? t('来自 {fr}', { fr: r.payload.fr }) : t(templateById(r.payload.t).name)}</b>
                  <small>{r.openedAt ? new Date(r.openedAt).toLocaleDateString() : ''}</small>
                </div>
                <Icon name="open" />
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
