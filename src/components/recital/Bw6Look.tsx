// BW6 発表会の家庭向けの画面の見た目。読みやすさ優先（明るい地・濃い紺の文字・大きな文字・ティールの差し色）。
// 11/22 TARO：「文字の羅列で読む気にならない」→ 写真・大きな文字・マーカー・流れの図で見せる。
//              「申込の画面が黒だと見づらい。かっこよさは告知の方で、ここは読みやすさ・わかりやすさ重視」→ 明るい地にした。
// 12/3 TARO：「文字が多くて見づらい。画像素材を適切に配置して、説明はもっと簡潔に」→ 絵（public/bw6/illust）＋大きな見出し＋1〜2行。くわしくは たたむ。
import Image from 'next/image';
import type { ReactNode } from 'react';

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

/** 文字の後ろに引くマーカー（黄色） */
export function Bw6Marker({ children }: { children: ReactNode }) {
  return <span className="bg-[linear-gradient(transparent_55%,#fde68a_55%)] px-0.5 font-bold">{children}</span>;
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
          <Bw6Marker>お申し込みの時点でのお支払いはありません。</Bw6Marker>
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

/** お申し込みの流れ（料金・お支払いの決まり）を、絵つきの3つの段で見せる（ご案内・申込のはじめ・マイページで同じ物） */
export function Bw6MoneySteps({ changeCloseLabel, payDueLabel }: { changeCloseLabel: string; payDueLabel: string }) {
  return (
    <Bw6Card>
      <ol className="space-y-5">
        <Bw6ArtStep no={1} name="apply" when="受付期間中" title="お申し込み">
          この時点でのお支払いはありません。送信いただくと「仮受付」となります。
        </Bw6ArtStep>
        <Bw6ArtStep no={2} name="calendar" when={`${changeCloseLabel}まで`} title="出演作品の追加・取り消し">
          マイページから変更いただけます。
        </Bw6ArtStep>
        <Bw6ArtStep no={3} name="pay" when={`${payDueLabel}まで`} title="お支払い（クレジットカード・銀行振込）">
          お支払いの確認をもって「お申し込み完了」となります。あとから足した作品は、追加分のみお支払いください。
        </Bw6ArtStep>
      </ol>
      <p className="mt-5 rounded-xl bg-sand-100 px-3 py-2 text-xs leading-relaxed text-navy-700/80">
        お支払い後のご返金はいたしかねます。スクールの都合により作品が中止となった場合は、その分をご返金いたします。
      </p>
    </Bw6Card>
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

/** 大きなボタンの見た目（主・副）。a・button・Link のどれにも付けられる */
export const BW6_BTN_PRIMARY =
  'flex min-h-[52px] w-full items-center justify-center rounded-2xl bg-brand-600 px-4 py-3 text-center text-lg font-black text-white shadow-md disabled:opacity-40';
export const BW6_BTN_SECONDARY =
  'flex min-h-12 w-full items-center justify-center rounded-2xl border-2 border-navy-700 bg-white px-4 py-3 text-center text-base font-bold text-navy-700 disabled:opacity-40';

/** 知らせの箱（URLがちがう・受付前など） */
export function Bw6Notice({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <Bw6Card className="space-y-2 text-center">
      {title && <p className="text-lg font-black">{title}</p>}
      <div className="space-y-1 text-base leading-relaxed">{children}</div>
    </Bw6Card>
  );
}
