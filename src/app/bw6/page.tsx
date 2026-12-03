// ⚠️ 公開ページ(認証なし)。理由: BW6 発表会の家庭向けの案内(だれでも見られる入口)。
// 出すのは公開情報(発表会の名前・日時・会場・締切・受付の状態・お金の決まり・料金の目安)だけで、申込の中身は出さない。
// 見た目は読みやすさ優先（明るい地・写真・大きな文字・流れの図）。11/22 TARO の2つの指摘（文字の羅列／黒は見づらい）で作り直し。
// 12/3 TARO 3回目：いちばん上を出演者募集の紙と同じ BOOMくんの見た目に・料金は「ふくまれています→差し引くと→実質」（CoopNet）。
// 12/3 TARO「文字が多くて見づらい」→ 「本番までの流れ」と「お申し込みの流れ」を絵つきの4つの段に1つにまとめ、料金は絵で中身を見せる。
// 12/3 TARO（スマホで見て）：「出演を申し込む」は目立つ色で画面の下にいつも出す（Bw6ApplyBar）・料金と MOCCHIN の欄は中身が見えるカードに。
import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { CoopNet } from '@/components/recital/CoopNet';
import { BW6_GLOSS_ON_NAVY, BW6_GLOSS_WHITE, Bw6ApplyBar, Bw6ApplyLink, Bw6Card, Bw6Heading, Bw6Illust, Bw6Page, Bw6RoadSteps, Bw6Tag, type Bw6IllustName } from '@/components/recital/Bw6Look';
import { listFeeRules } from '@/lib/recitalDb';
import { MOCCHIN_DEADLINE, formatJpDate } from '@/lib/mocchinEntry';
import { coopTicketYen, daysUntilClose, feeStepsFromRules, feeTableFromRules, jpOpenLabel, slashDate, yenJa } from '@/lib/recitalPublic';
import { getRecitalPublicContext } from './context';

export const dynamic = 'force-dynamic';

const ghostBtnCls = `block w-full rounded-2xl px-4 py-3 text-center font-bold ${BW6_GLOSS_WHITE}`;
const noticeCls = 'rounded-2xl border border-sand-300 bg-sand-100 px-4 py-4 text-center font-bold text-navy-700';

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];

/** '2027-04-11' → { md: '4.11', w: '日' } */
function bigDate(ymd: string): { md: string; w: string } {
  const y = Number(ymd.slice(0, 4));
  const m = Number(ymd.slice(5, 7));
  const d = Number(ymd.slice(8, 10));
  return { md: `${m}.${d}`, w: WEEK[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] };
}

/** 料金の中身（絵と短い名前） */
const FEE_PARTS: { name: Bw6IllustName; label: string }[] = [
  { name: 'stage', label: '出演料' },
  { name: 'tshirt', label: '記念Tシャツ' },
  { name: 'tickets', label: '協力チケット3枚' },
];

export default async function Bw6TopPage({ searchParams }: { searchParams: Promise<{ ev?: string; pv?: string }> }) {
  const ctx = await getRecitalPublicContext(await searchParams);
  const { event, settings: s, phase, qs } = ctx;
  if (!event) {
    return <p className="py-10 text-center text-navy-700">準備中です</p>;
  }
  const rules = await listFeeRules(ctx.eventKey);
  const table = rules.length > 0 ? feeTableFromRules(rules, s.max_works_per_person) : null;
  const coop = coopTicketYen(rules);
  const oneWork = table?.first[0] ?? null;
  const steps = rules.length > 0 ? feeStepsFromRules(rules, s.max_works_per_person) : null;
  const secondAdd = steps && steps.first.length > 1 ? steps.first[1] : null;
  const familyOne = steps && steps.family.length > 0 ? steps.family[0] : null;
  // MOCCHIN の締切（/mocchin のページと同じ値）。過ぎたら日付は出さない
  const mocchinOpen = new Date(ctx.nowMs + 9 * 3600 * 1000).toISOString().slice(0, 10) <= MOCCHIN_DEADLINE;
  const show = bigDate(event.show_date);
  const daysLeft = phase === 'open' ? daysUntilClose(s.entry_close_at, new Date(ctx.nowMs)) : null;

  let entryArea: ReactNode;
  if (phase === 'open') {
    entryArea = <Bw6ApplyLink href={`/bw6/entry${qs}`} main />;
  } else if (phase === 'before') {
    entryArea = <p className={noticeCls}>{jpOpenLabel(s.entry_open_at)}より受付を開始します</p>;
  } else if (phase === 'suspended') {
    entryArea = <p className={noticeCls}>ただいま受付を一時停止しております。再開までお待ちください。</p>;
  } else {
    entryArea = (
      <div className={noticeCls}>
        受付は終了しました。ご相談は、
        {s.line_url ? (
          <a href={s.line_url} target="_blank" rel="noreferrer noopener" className="underline">
            公式LINE
          </a>
        ) : (
          '公式LINE'
        )}
        でお知らせください。
      </div>
    );
  }

  return (
    <Bw6Page>
      {ctx.preview && <p className="bg-brand-600 px-3 py-1.5 text-center text-xs font-bold text-white print:hidden">試し用の表示です</p>}

      {/* いちばん上：出演者募集の紙と同じ見た目（12/3 TARO 3回目「生徒の写真じゃなくて BOOMくんの作ったやつに」）。
          濃い紺の地にうすく写真・左に札とロゴと名前・右に BOOMくん。紙の真ん中の3枚の写真は、スマホの幅では入れない。 */}
      <section className="relative overflow-hidden bg-[#14143c] text-white">
        <Image src="/bw6/hero.webp" alt="" fill priority sizes="100vw" className="object-cover object-top opacity-20" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#14143c] via-[#14143c]/70 to-transparent" />
        <div className="absolute -right-10 top-6 h-64 w-64 rounded-full bg-brand-500/30 blur-3xl" aria-hidden />
        <div className="relative flex items-center gap-1 px-4 pb-6 pt-7">
          <div className="w-[52%] shrink-0">
            <Bw6Tag>出演者募集</Bw6Tag>
            <Image src="/bw6/title_vol6.webp" alt="BOOM WOP VOL.6" width={900} height={416} priority className="mt-3 h-auto w-full" />
            <p className="mt-2 text-[13px] font-bold text-white/90 leading-snug">BOOMダンススクール<br />発表会</p>
          </div>
          <div className="-mr-2 min-w-0 flex-1">
            <Image src="/bw6/boomkun_jump.webp" alt="BOOMくん" width={696} height={685} priority className="h-auto w-full drop-shadow-[0_8px_16px_rgba(0,0,0,0.45)]" />
          </div>
        </div>
      </section>

      {/* 何のページか（11/22 TARO：ひと目でわかるように） */}
      <div className="bg-navy-700 px-5 py-4 text-white">
        <h1 className="text-2xl font-black leading-tight">出演のお申し込み</h1>
        <p className="mt-1 text-sm text-white/85">発表会に出演される方は、こちらのページからお申し込みください。</p>
      </div>

      <div className="space-y-8 px-4 pt-5">
        {/* 日付・会場・締切・申込 */}
        <Bw6Card className="space-y-4">
          <div>
            <p className="text-sm font-bold text-navy-700/70">本番</p>
            <div className="flex items-end gap-1">
              <p className="text-6xl font-black leading-none tracking-tight text-brand-600">{show.md}</p>
              <p className="pb-1 text-2xl font-black">（{show.w}）</p>
            </div>
          </div>
          {event.venue && (
            <p className="text-base">
              <span className="mr-2 rounded bg-sand-100 px-2 py-0.5 text-xs font-bold">会場</span>
              <span className="font-bold">{event.venue}</span>
            </p>
          )}
          <div className="rounded-xl bg-amber-50 px-4 py-3 text-center ring-1 ring-amber-200">
            <p className="text-xs font-bold text-amber-800">申込の締切</p>
            <p className="text-2xl font-black">{slashDate(s.entry_close_at)} まで</p>
            {daysLeft != null && (
              <p className="mt-1 text-base font-black text-red-600">{daysLeft === 0 ? '本日締切' : `締切まで あと${daysLeft}日`}</p>
            )}
          </div>
          {entryArea}
        </Bw6Card>

        {/* 本番までの流れ（12/3 TARO：入口の「本番までの流れ」と「お申し込みの流れ」を1つに） */}
        <section>
          <Bw6Heading>本番までの流れ</Bw6Heading>
          <Bw6RoadSteps
            entryCloseLabel={slashDate(s.entry_close_at)}
            changeCloseLabel={slashDate(s.change_close_at)}
            payDueLabel={slashDate(s.pay_due)}
            showLabel={slashDate(event.show_date)}
            rehearsalLabel={event.rehearsal_date ? slashDate(event.rehearsal_date) : null}
          />
          <p className="mt-2 px-1 text-xs leading-relaxed text-navy-700/70">
            お支払い後のご返金はいたしかねます（スクールの都合で作品が中止となった場合は、その分をご返金いたします）。
          </p>
        </section>

        {/* 料金の目安（大きな金額と、絵で中身） */}
        {oneWork != null && (
          <section>
            <Bw6Heading>料金について</Bw6Heading>
            <Bw6Card className="text-center">
              <p className="text-sm font-bold">1作品</p>
              <p className="text-5xl font-black tabular-nums text-brand-600">{yenJa(oneWork)}</p>
              <ul className="mt-4 grid grid-cols-3 gap-2">
                {FEE_PARTS.map((f) => (
                  <li key={f.name} className="flex flex-col items-center gap-1">
                    <Bw6Illust name={f.name} size={64} />
                    <span className="text-xs font-bold leading-tight">{f.label}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-navy-700/70">この3つを合わせた金額です。</p>
              <CoopNet total={oneWork} coop={coop} className="mt-4 border-t border-sand-200 pt-4" />
            </Bw6Card>
            {/* 12/3 TARO「『2作品以上・ご家族の料金はこちら』のボタン、押そうと全く思わない」→ 中身（数字）が見えるカードに */}
            <Link href={`/bw6/fee${qs}`} className="mt-3 block">
              <Bw6Card className="!p-4">
                <div className="grid grid-cols-2 gap-2 text-center">
                  {secondAdd != null && (
                    <div className="rounded-xl bg-brand-50 px-2 py-3">
                      <p className="text-xs font-bold">2作品目は</p>
                      <p className="text-2xl font-black tabular-nums text-brand-700">+{yenJa(secondAdd)}</p>
                    </div>
                  )}
                  {familyOne != null && (
                    <div className={`rounded-xl bg-brand-50 px-2 py-3 ${secondAdd == null ? 'col-span-2' : ''}`}>
                      <p className="text-xs font-bold">ごきょうだいは 1作品</p>
                      <p className="text-2xl font-black tabular-nums text-brand-700">{yenJa(familyOne)}</p>
                    </div>
                  )}
                </div>
                <span className={`${ghostBtnCls} mt-3`}>
                  金額を調べる <span aria-hidden>→</span>
                </span>
              </Bw6Card>
            </Link>
          </section>
        )}

        {/* スペシャルナンバー */}
        <section>
          <Bw6Heading>スペシャルナンバー</Bw6Heading>
          {/* 12/3 TARO「MOCCHIN さんのナンバーのボタンも押したいと思わない」→ 写真を大きく・短い事実・はっきりしたボタン */}
          <Link href="/mocchin" className="block">
            <Bw6Card className="relative overflow-hidden !bg-navy-700 !p-0 text-white">
              <div className="relative min-h-[17rem] px-5 pt-5">
                <Image src="/bw6/mocchin-cut.webp" alt="MOCCHINさん" width={396} height={1200} className="absolute -bottom-10 right-1 h-[19rem] w-auto" />
                <div className="relative max-w-[60%]">
                  <p className="text-xs font-bold text-brand-300">by MOCCHIN</p>
                  <p className="mt-1 text-xl font-black leading-snug">D&apos;OAMのMOCCHINさんが振付する作品です。</p>
                  <ul className="mt-3 space-y-1.5 text-sm font-bold text-white/90">
                    <li>クラスの作品とは別に、お申し込みが必要です。</li>
                    {mocchinOpen && <li>締切：{formatJpDate(MOCCHIN_DEADLINE)}</li>}
                  </ul>
                </div>
              </div>
              <div className="relative bg-navy-700 px-5 pb-5 pt-3">
                <span className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-center text-base font-black ${BW6_GLOSS_ON_NAVY}`}>
                  MOCCHINさんの作品を見る <span aria-hidden>→</span>
                </span>
              </div>
            </Bw6Card>
          </Link>
        </section>

        {/* 写真 */}
        <section className="grid grid-cols-2 gap-2">
          <Image src="/bw6/ending.webp" alt="" width={400} height={400} className="aspect-square w-full rounded-xl object-cover" />
          <Image src="/bw6/waack.webp" alt="" width={400} height={400} className="aspect-square w-full rounded-xl object-cover" />
        </section>

        {/* いちばん下の「出演を申し込む」は、下に固定の帯と重なるので出さない（12/3 TARO） */}
        <section>
          <Link href={`/bw6/guide${qs}`} className={ghostBtnCls}>
            出演のご案内（詳細）
          </Link>
        </section>
      </div>
      {phase === 'open' && <Bw6ApplyBar href={`/bw6/entry${qs}`} />}
    </Bw6Page>
  );
}
