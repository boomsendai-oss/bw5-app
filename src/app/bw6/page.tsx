// ⚠️ 公開ページ(認証なし)。理由: BW6 発表会の家庭向けの案内(だれでも見られる入口)。
// 出すのは公開情報(発表会の名前・日時・会場・締切・受付の状態・お金の決まり・料金の目安)だけで、申込の中身は出さない。
// 見た目は読みやすさ優先（明るい地・写真・大きな文字・流れの図）。11/22 TARO の2つの指摘（文字の羅列／黒は見づらい）で作り直し。
// 12/3 TARO「文字が多くて見づらい」→ 「本番までの流れ」と「お申し込みの流れ」を絵つきの4つの段に1つにまとめ、料金は絵で中身を見せる。
import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Bw6Card, Bw6Heading, Bw6Illust, Bw6Page, Bw6Marker, Bw6RoadSteps, Bw6Tag, type Bw6IllustName } from '@/components/recital/Bw6Look';
import { listFeeRules } from '@/lib/recitalDb';
import { daysUntilClose, feeTableFromRules, jpOpenLabel, slashDate } from '@/lib/recitalPublic';
import { getRecitalPublicContext } from './context';

export const dynamic = 'force-dynamic';

const primaryBtnCls = 'block w-full rounded-2xl bg-brand-600 px-4 py-4 text-center text-lg font-black text-white shadow-md';
const ghostBtnCls = 'block w-full rounded-2xl border-2 border-navy-700 bg-white px-4 py-3 text-center font-bold text-navy-700';
const noticeCls = 'rounded-2xl border border-sand-300 bg-sand-100 px-4 py-4 text-center font-bold text-navy-700';

const yen = (n: number) => `¥${n.toLocaleString('ja-JP')}`;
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
  const coop = rules.filter((r) => r.payer_role === 'first' && r.item_code === 'coop_ticket').reduce((a, r) => a + r.unit_amount * r.qty, 0);
  const oneWork = table?.first[0] ?? null;
  const show = bigDate(event.show_date);
  const daysLeft = phase === 'open' ? daysUntilClose(s.entry_close_at, new Date(ctx.nowMs)) : null;

  let entryArea: ReactNode;
  if (phase === 'open') {
    entryArea = (
      <Link href={`/bw6/entry${qs}`} className={primaryBtnCls}>
        出演を申し込む
      </Link>
    );
  } else if (phase === 'before') {
    entryArea = <p className={noticeCls}>{jpOpenLabel(s.entry_open_at)}より受付を開始します</p>;
  } else if (phase === 'suspended') {
    entryArea = <p className={noticeCls}>ただいま受付を一時停止しております。再開までお待ちください。</p>;
  } else {
    entryArea = (
      <div className={noticeCls}>
        受付は終了しました。ご相談は
        {s.line_url ? (
          <a href={s.line_url} target="_blank" rel="noreferrer noopener" className="underline">
            公式LINE
          </a>
        ) : (
          '公式LINE'
        )}
        へ
      </div>
    );
  }

  return (
    <Bw6Page>
      {ctx.preview && <p className="bg-brand-600 px-3 py-1.5 text-center text-xs font-bold text-white print:hidden">試し用の表示です</p>}

      {/* いちばん上：写真と名前 */}
      <section className="relative overflow-hidden">
        <Image src="/bw6/hero.webp" alt="" width={900} height={900} priority className="h-[380px] w-full object-cover object-top" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-black/20 to-black/80" />
        <div className="absolute inset-x-0 bottom-0 px-5 pb-5 text-white">
          <Image src="/bw6/logo_white.png" alt="BOOM" width={56} height={56} className="mb-2 h-12 w-12" />
          <Bw6Tag>出演者募集</Bw6Tag>
          <p className="mt-2 text-[44px] font-black leading-none tracking-tight">BOOM WOP</p>
          <Image src="/bw6/fv-vol6.webp" alt="VOL.6" width={400} height={145} className="mt-1 h-auto w-40" />
          <p className="mt-3 text-sm font-bold text-white/80">BOOMダンススクール 発表会</p>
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
              <p className="text-sm font-bold">1作品{coop > 0 ? '　実質' : ''}</p>
              <p className="text-5xl font-black text-brand-600">{yen(coop > 0 ? oneWork - coop : oneWork)}</p>
              <ul className="mt-4 grid grid-cols-3 gap-2">
                {FEE_PARTS.map((f) => (
                  <li key={f.name} className="flex flex-col items-center gap-1">
                    <Bw6Illust name={f.name} size={64} />
                    <span className="text-xs font-bold leading-tight">{f.label}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-navy-700/70">この3つ込みで {yen(oneWork)}</p>
              {coop > 0 && (
                <p className="mt-2 text-sm leading-relaxed">
                  チケット3枚をご家族・ご友人にお譲りいただくと<Bw6Marker>実質 {yen(oneWork - coop)}</Bw6Marker>
                </p>
              )}
              <Link href={`/bw6/fee${qs}`} className={`${ghostBtnCls} mt-4`}>
                2作品以上・ご家族の料金はこちら
              </Link>
            </Bw6Card>
          </section>
        )}

        {/* スペシャルナンバー */}
        <section>
          <Bw6Heading>スペシャルナンバー</Bw6Heading>
          <Link href="/mocchin" className="block">
            <Bw6Card className="relative overflow-hidden !bg-navy-700 text-white">
              <Image src="/bw6/mocchin-cut.webp" alt="" width={132} height={400} className="absolute -bottom-6 right-0 h-48 w-auto opacity-90" />
              <div className="relative max-w-[62%]">
                <p className="text-xs font-bold text-brand-300">by MOCCHIN</p>
                <p className="mt-1 text-xl font-black leading-snug">D&apos;OAMのMOCCHINさんが振付する特別な作品</p>
                <p className="mt-2 text-sm text-white/85">クラスの作品とは別に、お申し込みが必要です。</p>
                <p className="mt-3 text-sm font-bold underline">詳細はこちら</p>
              </div>
            </Bw6Card>
          </Link>
        </section>

        {/* 写真 */}
        <section className="grid grid-cols-2 gap-2">
          <Image src="/bw6/ending.webp" alt="" width={400} height={400} className="aspect-square w-full rounded-xl object-cover" />
          <Image src="/bw6/waack.webp" alt="" width={400} height={400} className="aspect-square w-full rounded-xl object-cover" />
        </section>

        <section className="space-y-3">
          <Link href={`/bw6/guide${qs}`} className={ghostBtnCls}>
            出演のご案内（詳細）
          </Link>
          {entryArea}
        </section>
      </div>
    </Bw6Page>
  );
}
