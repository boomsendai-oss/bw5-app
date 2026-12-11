// BW6 発表会の家庭向けの画面の見た目。読みやすさ優先（明るい地・濃い紺の文字・大きな文字・ティールの差し色）。
// 11/22 TARO：「文字の羅列で読む気にならない」→ 写真・大きな文字・マーカー・流れの図で見せる。
//              「申込の画面が黒だと見づらい。かっこよさは告知の方で、ここは読みやすさ・わかりやすさ重視」→ 明るい地にした。
// 12/3 TARO：「文字が多くて見づらい。画像素材を適切に配置して、説明はもっと簡潔に」→ 絵（public/bw6/illust）＋大きな見出し＋1〜2行。くわしくは たたむ。
import Image from 'next/image';
import { Bw6ApplyBarShow } from './Bw6ApplyBarShow';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { yenJa } from '@/lib/recitalPublic';

export const BW6_TEAL = '#00A090';

/** ページ全体（/bw6 の layout の上下の余白を、このページだけ写真が端まで届くように外す） */
export function Bw6Page({ children }: { children: ReactNode }) {
  return (
    <>
      <style>{'html, body { background: #f4f6f8 !important; color: #101040 !important; } @media print { html, body { background: #fff !important; } details > :not(summary) { display: block !important; } details::details-content { display: block !important; content-visibility: visible !important; } }'}</style>
      <div className="-mx-4 -mt-6 pb-10 text-navy-700">{children}</div>
    </>
  );
}

/** 小さな札（ティールの地に白文字） */
export function Bw6Tag({ children }: { children: ReactNode }) {
  return <span className="inline-block rounded-md bg-brand-600 px-2 py-0.5 text-xs font-black tracking-wide text-white">{children}</span>;
}

/** まとまりの見出し（左にティールの太い線） */
export function Bw6Heading({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-3 border-l-[6px] border-brand-600 pl-3">
      <h2 className="text-xl font-black leading-tight">{children}</h2>
      {sub && <p className="mt-1 text-sm text-navy-700/70">{sub}</p>}
    </div>
  );
}

/** 白いカード */
export function Bw6Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl bg-white p-5 shadow-[0_2px_12px_rgba(16,16,64,0.08)] ${className}`}>{children}</div>;
}

/** 文字の後ろに引くマーカー（薄いピンク。12/3 TARO「すごく大事な所は後ろにピンクのマーカー」。マーカーの色はこの1つだけ）。
 *  引くのはお金・期限・取り消せないことだけ。1カードに1か所まで（引きすぎると効かない） */
export function Bw6Marker({ children }: { children: ReactNode }) {
  return <span className="bg-[linear-gradient(transparent_55%,#fbcfe8_55%)] px-0.5 font-bold">{children}</span>;
}

/** 「予定」の小さな札 */
export function Bw6Tentative() {
  return <span className="ml-2 inline-block rounded border border-amber-500 px-1.5 text-[11px] font-bold text-amber-700 align-middle">予定</span>;
}

/** 番号つきの段（1・2・3） */
export function Bw6Step({ no, when, title, children }: { no: number; when: string; title: string; children: ReactNode }) {
  return (
    <li className="relative pl-12">
      <span className="absolute left-0 top-0 flex h-9 w-9 items-center justify-center rounded-full bg-brand-600 text-base font-black text-white">{no}</span>
      <p className="text-sm font-bold text-brand-700">{when}</p>
      <p className="text-lg font-black leading-snug">{title}</p>
      <div className="mt-1 text-sm leading-relaxed text-navy-700/80">{children}</div>
    </li>
  );
}

/** 絵（public/bw6/illust の webp・480×480・白い背景）。白いカードの中に置く */
export type Bw6IllustName = 'apply' | 'practice' | 'calendar' | 'pay' | 'stage' | 'tshirt' | 'family' | 'tickets' | 'camera' | 'together';
export function Bw6Illust({ name, size = 64, className = '' }: { name: Bw6IllustName; size?: number; className?: string }) {
  return (
    <Image
      src={`/bw6/illust/${name}.webp`}
      alt=""
      width={size}
      height={size}
      className={`shrink-0 object-contain ${className}`}
      style={{ width: size, height: size }}
    />
  );
}

/** 絵＋大きな見出し＋1〜2行（1つのまとまり） */
export function Bw6IconRow({ name, title, children, size = 64 }: { name: Bw6IllustName; title: ReactNode; children?: ReactNode; size?: number }) {
  return (
    <div className="flex items-center gap-3">
      <Bw6Illust name={name} size={size} />
      <div className="min-w-0">
        <p className="text-base font-black leading-snug">{title}</p>
        {children && <div className="mt-0.5 text-sm leading-relaxed text-navy-700/80">{children}</div>}
      </div>
    </div>
  );
}

/** 「くわしく」で開く所（印刷では開いた形で出す） */
export function Bw6More({ children, label = 'くわしく' }: { children: ReactNode; label?: string }) {
  return (
    <details className="group mt-2 text-sm">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 font-bold text-brand-700 print:hidden [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="inline-block text-xs transition-transform group-open:rotate-90">▶</span>
        {label}
      </summary>
      <div className="mt-1 space-y-1 leading-relaxed text-navy-700/85">{children}</div>
    </details>
  );
}

/** 絵つきの段（番号・いつ・見出し・1行）。縦に並べる */
function Bw6ArtStep({ no, name, when, title, children }: { no: number; name: Bw6IllustName; when: string; title: string; children?: ReactNode }) {
  return (
    <li className="flex items-center gap-3">
      <div className="relative shrink-0">
        <Bw6Illust name={name} size={72} />
        <span className="absolute -left-1 -top-1 flex h-7 w-7 items-center justify-center rounded-full bg-brand-600 text-sm font-black text-white">{no}</span>
      </div>
      <div className="min-w-0">
        <p className="text-sm font-bold text-brand-700">{when}</p>
        <p className="text-lg font-black leading-snug">{title}</p>
        {children && <div className="mt-0.5 text-sm leading-relaxed text-navy-700/80">{children}</div>}
      </div>
    </li>
  );
}

/** 本番までの流れ（入口のページ）。申し込む → 作品を決める → お支払い → 本番 の4つの段。リハーサルは本番の下に小さく */
export function Bw6RoadSteps({
  entryCloseLabel, changeCloseLabel, payDueLabel, showLabel, rehearsalLabel,
}: { entryCloseLabel: string; changeCloseLabel: string; payDueLabel: string; showLabel: string; rehearsalLabel: string | null }) {
  return (
    <Bw6Card>
      <ol className="space-y-5">
        <Bw6ArtStep no={1} name="apply" when={`〜${entryCloseLabel}`} title="申し込む">
          <Bw6Marker>お申し込みを先に済ませていただいて大丈夫です。</Bw6Marker>お支払いは、{payDueLabel}までにお願いいたします。
        </Bw6ArtStep>
        <Bw6ArtStep no={2} name="calendar" when={`${changeCloseLabel}まで`} title="出る作品を決める">
          作品の追加・取り消しは、マイページでできます。
        </Bw6ArtStep>
        <Bw6ArtStep no={3} name="pay" when={`${payDueLabel}まで`} title="お支払い">
          お支払いの確認をもって「お申し込み完了」となります。
        </Bw6ArtStep>
        <Bw6ArtStep no={4} name="stage" when={showLabel} title="本番">
          <Bw6Marker>当日は終日のご予定を空けておいてください。</Bw6Marker>
        </Bw6ArtStep>
      </ol>
      <p className="mt-4 rounded-xl bg-sand-100 px-3 py-2 text-xs leading-relaxed text-navy-700/80">
        1月から各クラスで振付を練習します。リハーサルは、3月にブロックリハーサル（2回）
        {rehearsalLabel ? `・${rehearsalLabel}に前日会場リハーサル` : ''}の予定です。日程・集合時間は決まり次第お知らせします。
      </p>
    </Bw6Card>
  );
}

/**
 * お申し込みの流れ（料金・お支払いの決まり）を、絵つきの3つの段で見せる（ご案内・申込のはじめ・マイページで同じ物）。
 * highlight（ご案内のページ）：「お申し込みを先に済ませていただいて大丈夫です」と「お支払い後のご返金はいたしかねます」にマーカー。
 * マーカーは1カードに1か所までなので、ご返金の一言はカードの外の箱に出す（12/3 TARO）。
 * cardOn=false（設定 pay_methods=bank。12/11）の時は、3つ目の見出しを「お支払い（銀行振込）」にする。
 */
export function Bw6MoneySteps({ changeCloseLabel, payDueLabel, highlight = false, cardOn = true }: { changeCloseLabel: string; payDueLabel: string; highlight?: boolean; cardOn?: boolean }) {
  const refund = (
    <>
      {highlight ? <Bw6Marker>お支払い後のご返金はいたしかねます。</Bw6Marker> : 'お支払い後のご返金はいたしかねます。'}
      スクールの都合により作品が中止となった場合は、その分をご返金いたします。
    </>
  );
  return (
    <>
      <Bw6Card>
        <ol className="space-y-5">
          <Bw6ArtStep no={1} name="apply" when="受付期間中" title="お申し込み">
            {highlight ? <Bw6Marker>お申し込みを先に済ませていただいて大丈夫です。</Bw6Marker> : 'お申し込みを先に済ませていただいて大丈夫です。'}
            送信いただくと「仮受付」となります。
          </Bw6ArtStep>
          <Bw6ArtStep no={2} name="calendar" when={`${changeCloseLabel}まで`} title="出演作品の追加・取り消し">
            マイページから変更いただけます。
          </Bw6ArtStep>
          <Bw6ArtStep no={3} name="pay" when={`${payDueLabel}まで`} title={cardOn ? 'お支払い（クレジットカード・銀行振込）' : 'お支払い（銀行振込）'}>
            お支払いの確認をもって「お申し込み完了」となります。あとから足した作品は、追加分のみお支払いください。
          </Bw6ArtStep>
        </ol>
        {!highlight && <p className="mt-5 rounded-xl bg-sand-100 px-3 py-2 text-xs leading-relaxed text-navy-700/80">{refund}</p>}
      </Bw6Card>
      {highlight && <p className="mt-3 rounded-2xl bg-white px-4 py-3 text-sm leading-relaxed text-navy-700/85 shadow-[0_2px_12px_rgba(16,16,64,0.08)]">{refund}</p>}
    </>
  );
}

/** 上の紺の帯（小見出し・大見出し・下に添える物） */
export function Bw6Band({ kicker = 'BOOM WOP vol.6', title, children }: { kicker?: string; title: string; children?: ReactNode }) {
  return (
    <header className="bg-navy-700 px-4 pb-6 pt-5 text-white">
      <p className="text-sm font-bold text-brand-300">{kicker}</p>
      <h1 className="mt-1 text-3xl font-black leading-tight">{title}</h1>
      {children && <div className="mt-3 text-sm">{children}</div>}
    </header>
  );
}

/** フォームの進み具合（例「2 / 6 ご連絡先」と棒） */
export function Bw6Progress({ pos, count, label }: { pos: number; count: number; label: string }) {
  const pct = Math.max(0, Math.min(100, Math.round((pos / count) * 100)));
  return (
    <div className="rounded-2xl bg-white px-4 py-3 shadow-[0_2px_12px_rgba(16,16,64,0.08)]">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-base font-black">{label}</p>
        <p className="shrink-0 text-sm font-bold text-brand-700">
          {pos} / {count}
        </p>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200" aria-hidden>
        <div className="h-full rounded-full bg-brand-600" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/**
 * ボタンの立体感（12/3 TARO「ツヤ感のある、押したくなるボタンに。ほかのボタンもそろえて」）。
 * 上半分のツヤ（before。isolate の中の -z-10 なので文字の下に入る）・下の厚み（影）・押すと沈む。
 */
const BW6_GLOSS_BASE =
  'relative isolate overflow-hidden transition-[transform,box-shadow] duration-100 active:translate-y-[3px] disabled:opacity-40 disabled:active:translate-y-0 ' +
  'before:pointer-events-none before:absolute before:inset-x-1.5 before:top-1 before:-z-10 before:h-[46%] before:rounded-t-xl before:rounded-b-[40%] before:bg-gradient-to-b before:to-white/0 ';
/** ティールの塗り（お支払いへ進む・次へ など） */
export const BW6_GLOSS_TEAL =
  BW6_GLOSS_BASE +
  'text-white bg-[linear-gradient(180deg,#33c7b1_0%,#00a090_50%,#00806f_100%)] [text-shadow:0_1px_2px_rgba(0,60,50,0.35)] before:from-white/45 ' +
  'shadow-[0_4px_0_#005a4f,0_10px_20px_rgba(0,140,125,0.3),inset_0_1px_0_rgba(255,255,255,0.55)] active:shadow-[0_1px_0_#005a4f,0_4px_10px_rgba(0,140,125,0.25),inset_0_1px_0_rgba(255,255,255,0.55)]';
/** 白地に紺の枠（金額を調べる・ご案内 など） */
export const BW6_GLOSS_WHITE =
  BW6_GLOSS_BASE +
  'border-2 border-navy-700 text-navy-700 bg-[linear-gradient(180deg,#ffffff_0%,#f6f1ea_100%)] before:from-white/90 ' +
  'shadow-[0_4px_0_#101040,0_8px_16px_rgba(16,16,64,0.14)] active:shadow-[0_1px_0_#101040,0_3px_8px_rgba(16,16,64,0.12)]';
/** 紺の地の上に置く白いボタン（MOCCHIN の欄） */
export const BW6_GLOSS_ON_NAVY =
  BW6_GLOSS_BASE +
  'text-navy-700 bg-[linear-gradient(180deg,#ffffff_0%,#ece4da_100%)] before:from-white/90 ' +
  'shadow-[0_4px_0_#b9a792,0_10px_18px_rgba(0,0,0,0.3)] active:shadow-[0_1px_0_#b9a792,0_4px_8px_rgba(0,0,0,0.25)]';

/** 大きなボタンの見た目（主・副）。a・button・Link のどれにも付けられる */
export const BW6_BTN_PRIMARY =
  'flex min-h-[52px] w-full items-center justify-center rounded-2xl px-4 py-3 text-center text-lg font-black ' + BW6_GLOSS_TEAL;
export const BW6_BTN_SECONDARY =
  'flex min-h-12 w-full items-center justify-center rounded-2xl px-4 py-3 text-center text-base font-bold ' + BW6_GLOSS_WHITE;

/**
 * 「出演を申し込む」だけに使う強い色（あたたかいコーラル。12/3 TARO「ボタンが馴染みすぎて目立たない」）。
 * 見出しやカードのティールとは分けて、ひと目でボタンとわかるようにする。ほかのボタンには使わない。
 */
// 12/3 TARO「まだフラットすぎる。ツヤ感のある、押したくなるボタンに」→ 上が明るく下が濃い塗り・上半分のツヤ・下に厚み（押すと沈む）・ときどき光が横切る。
export const BW6_BTN_APPLY =
  'relative isolate flex min-h-[60px] w-full items-center justify-center overflow-hidden rounded-2xl px-4 py-3 text-center text-lg font-black text-white ' +
  'bg-[linear-gradient(180deg,#ff8f5e_0%,#f26a3a_48%,#d8461d_100%)] [text-shadow:0_1px_2px_rgba(120,30,0,0.35)] ' +
  'shadow-[0_5px_0_#a5340e,0_12px_24px_rgba(216,70,29,0.42),inset_0_1px_0_rgba(255,255,255,0.6),inset_0_-2px_0_rgba(0,0,0,0.12)] ' +
  'transition-[transform,box-shadow] duration-100 active:translate-y-[4px] active:shadow-[0_1px_0_#a5340e,0_4px_10px_rgba(216,70,29,0.35),inset_0_1px_0_rgba(255,255,255,0.6)] ' +
  'before:pointer-events-none before:absolute before:inset-x-1.5 before:top-1 before:-z-10 before:h-[46%] before:rounded-t-xl before:rounded-b-[40%] before:bg-gradient-to-b before:from-white/50 before:to-white/0 ' +
  'after:pointer-events-none after:absolute after:inset-y-0 after:-left-1/3 after:w-1/4 after:skew-x-[-20deg] after:bg-white/35 after:blur-[2px] after:animate-[bw6-shine_3.6s_ease-in-out_infinite] motion-reduce:after:hidden';

/** 「出演を申し込む →」（入口の日付カードの中・下に固定の帯で同じ形） */
export function Bw6ApplyLink({ href, className = '', main = false }: { href: string; className?: string; main?: boolean }) {
  return (
    <Link href={href} className={`${BW6_BTN_APPLY} ${className}`} data-bw6-apply-main={main ? '' : undefined}>
      <span className="relative z-10 flex items-center gap-2">
        出演を申し込む
        <span aria-hidden className="text-xl leading-none">→</span>
      </span>
    </Link>
  );
}

/**
 * 画面の下にいつも出る「出演を申し込む」の帯（12/3 TARO「どこかにずっとフローティングさせた方がいい」）。
 * 受付中（試しの時もふくむ）だけ出す。iPhone の下の余白（safe-area）の分を足し、帯がページのいちばん下を隠さないよう同じ高さの余白を置く。
 */
export function Bw6ApplyBar({ href }: { href: string }) {
  return (
    <>
      <div aria-hidden className="h-[calc(5.5rem+env(safe-area-inset-bottom))] print:hidden" />
      <div className="fixed inset-x-0 bottom-0 z-40 print:hidden">
        <Bw6ApplyBarShow>
          <div className="border-t border-sand-200 bg-white/90 backdrop-blur">
            <div className="mx-auto w-full max-w-xl px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3">
              <Bw6ApplyLink href={href} />
            </div>
          </div>
        </Bw6ApplyBarShow>
      </div>
    </>
  );
}

/**
 * 作品ごとの金額の段（12/3 TARO「2作品目からはすごく安い、というのが目で見てわかるように」）。
 * 棒の長さは金額に合わせる。scaleMax を2つの図でそろえると、ご家族の分の安さも見てわかる。
 * steps[0] は1作品目の金額、steps[k] は k+1 作品目で増える額（feeStepsFromRules）。
 */
export function Bw6FeeSteps({ steps, scaleMax, tone = 'first' }: { steps: number[]; scaleMax: number; tone?: 'first' | 'family' }) {
  const max = Math.max(1, scaleMax);
  const bar = tone === 'first' ? 'bg-brand-600' : 'bg-navy-700/70';
  return (
    <ol className="space-y-2">
      {steps.map((yen, i) => {
        const pct = Math.max(3, Math.round((yen / max) * 100));
        return (
          <li key={i} className="flex items-center gap-2">
            <span className="w-[4.5rem] shrink-0 text-sm font-bold">{i + 1}作品目</span>
            <span className="flex min-w-0 flex-1 items-center gap-2">
              <span className={`h-7 shrink-0 rounded-md ${bar}`} style={{ width: `${pct * 0.62}%` }} aria-hidden />
              <span className={`shrink-0 font-black tabular-nums ${i === 0 ? 'text-lg' : 'text-base text-brand-700'}`}>
                {i === 0 ? yenJa(yen) : `+${yenJa(yen)}`}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** 知らせの箱（URLがちがう・受付前など） */
export function Bw6Notice({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <Bw6Card className="space-y-2 text-center">
      {title && <p className="text-lg font-black">{title}</p>}
      <div className="space-y-1 text-base leading-relaxed">{children}</div>
    </Bw6Card>
  );
}
