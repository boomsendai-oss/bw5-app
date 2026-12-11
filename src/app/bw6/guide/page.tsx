// ⚠️ 公開ページ(認証なし)。理由: BW6 発表会の出演のご案内(家庭がだれでも読める・印刷できる)。
// 出すのは公開情報(案内の文・設定の日付と金額・料金の早見)だけで、申込の中身は出さない。
// 文は設計書 7-9 の表の11行のまま（7-6：問いかけの見出し・チェックの列挙・あおる言い方は使わない）。
// 見た目は 11/22 TARO の指摘（文字の羅列で読む気にならない／読みやすさ重視）で、カードと大きな見出しに作り直した。
// 12/3 TARO「文字が多い」→ 合う絵があるカードは絵に替え、見出し＋1〜2行にして残りは「くわしく」で開く（文は消さない）。
// 12/3 TARO（2回目）→ 見える所は申し込む前に要る3つだけ。残りは「そのほかの決まり」1つにたたむ。
// 12/3 TARO（スマホで見て）→ お金・期限・取り消せないことにピンクのマーカー（1カードに1か所まで）・下に「出演を申し込む」の帯。
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Bw6ApplyBar, Bw6Card, Bw6Heading, Bw6Illust, Bw6Marker, Bw6More, Bw6MoneySteps, Bw6Page, type Bw6IllustName, BW6_GLOSS_WHITE } from '@/components/recital/Bw6Look';
import { FeeTable } from '@/components/recital/FeeTable';
import { cardPayOn } from '@/lib/recital';
import { listFeeRules } from '@/lib/recitalDb';
import { laterAddLine } from '@/lib/recitalEntryForm';
import { BW6_PUBLISH_LINE, feeTableFromRules, jpDate, slashDate } from '@/lib/recitalPublic';
import { getRecitalPublicContext } from '../context';
import PrintButton from './PrintButton';

export const dynamic = 'force-dynamic';

/** 見出しと短い文のカード（左に絵。合う絵が無い物は記号）。more はくわしく（たたむ） */
function Item({ art, mark, title, children, more }: { art?: Bw6IllustName; mark?: string; title: ReactNode; children: ReactNode; more?: ReactNode }) {
  return (
    <Bw6Card className="break-inside-avoid">
      <div className={`flex gap-3 ${art ? 'items-center' : ''}`}>
        {art ? (
          <Bw6Illust name={art} size={64} />
        ) : (
          <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-xl">
            {mark}
          </span>
        )}
        <div className="min-w-0">
          <h3 className="text-base font-black leading-snug">{title}</h3>
          <div className="mt-1 space-y-1 text-sm leading-relaxed text-navy-700/85">{children}</div>
          {more && <Bw6More>{more}</Bw6More>}
        </div>
      </div>
    </Bw6Card>
  );
}

/** 「そのほかの決まり」の中の1項目（小さな見出し＋文） */
function Rule({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border-t border-sand-200 pt-3 first:border-t-0 first:pt-1">
      <h3 className="text-base font-black leading-snug text-navy-700">{title}</h3>
      <div className="mt-1 space-y-1">{children}</div>
    </div>
  );
}

export default async function Bw6GuidePage({ searchParams }: { searchParams: Promise<{ ev?: string; pv?: string }> }) {
  const ctx = await getRecitalPublicContext(await searchParams);
  const { event, settings: s, phase, qs } = ctx;
  if (!event) {
    return <p className="py-10 text-center text-navy-700">準備中です</p>;
  }
  const rules = await listFeeRules(ctx.eventKey);
  const table = rules.length > 0 ? feeTableFromRules(rules, s.max_works_per_person) : null;

  return (
    <Bw6Page>
      {ctx.preview && <p className="bg-brand-600 px-3 py-1.5 text-center text-xs font-bold text-white print:hidden">試し用の表示です</p>}

      <header className="bg-navy-700 px-4 pb-6 pt-4 text-white print:bg-white print:text-navy-700">
        <div className="flex items-center justify-between gap-3 print:hidden">
          <Link href={`/bw6${qs}`} className="text-sm font-bold underline">
            ← 発表会のページ
          </Link>
          <PrintButton />
        </div>
        <p className="mt-5 text-sm font-bold text-brand-300">BOOM WOP vol.6</p>
        <h1 className="mt-1 text-3xl font-black">出演のご案内</h1>
        <p className="mt-2 text-base font-bold">
          {jpDate(event.show_date)}
          {event.venue ? `　${event.venue}` : ''}
        </p>
      </header>

      <div className="space-y-8 px-4 pt-6">
        {/* 1 お金の決まり */}
        <section>
          <Bw6Heading>お申し込みの流れ</Bw6Heading>
          <Bw6MoneySteps changeCloseLabel={slashDate(s.change_close_at)} payDueLabel={slashDate(s.pay_due)} highlight cardOn={cardPayOn(s)} />
        </section>

        {/* 12/3 TARO「全部このボリュームでここで示しておくべき？」→ 申し込む前に要る3つだけを見出し＋1行で見せる。
            残り（出演いただける方・合同・中止・そのほかの費用・振付を見てから決めたい方 など）は「そのほかの決まり」にたたむ（文は消さない） */}
        <section className="space-y-3">
          <Bw6Heading>お申し込みの前にご確認ください</Bw6Heading>

          {/* 9 家族（フォームのはじめと同じ文） */}
          <Item art="family" title={<>ごきょうだい・ご家族は、<Bw6Marker>1回のお申し込みでまとめて</Bw6Marker>ご登録ください</>}>
            <p>別々にお申し込みいただくと、ご家族の料金が適用されません。</p>
          </Item>

          {/* 8 払い方（5-6 の一言と同じ） */}
          {/* マーカーは1カードに1か所：期限（見出し）。振込の手数料は太字で */}
          <Item art="pay" title={<>お支払いは<Bw6Marker>{jpDate(s.pay_due)}まで</Bw6Marker>です</>}>
            <p>{cardPayOn(s) ? 'クレジットカードまたは銀行振込' : '銀行振込'}でお支払いください。<span className="font-bold text-navy-700">銀行振込の手数料は、お客様のご負担となります。</span></p>
          </Item>

          {/* 4・5・6 名前と写真・SNS・載せられないとき（くわしくは下の「そのほかの決まり」） */}
          <Item art="camera" title="お名前・写真・映像の掲載について">
            <p>{BW6_PUBLISH_LINE}</p>
          </Item>

          <Bw6Card className="break-inside-avoid">
            <Bw6More label="そのほかの決まり">
              <Rule title="振付を見てから出演を決めたい方">
                <p>出演が決まっている作品で、お申し込みください。</p>
                <p>{laterAddLine(s.change_close_at)}</p>
              </Rule>
              {/* 7 出られる人（7-9 の文のまま） */}
              <Rule title="出演いただける方">
                <p>12月11日（金）より後にご入会の方も、お申し込みいただけます。</p>
              </Rule>
              {/* 3 合同 */}
              <Rule title="合同の作品">
                <p>人数の少ないクラスは、他のクラスと合同で作品を制作する場合があります。</p>
              </Rule>
              {/* 12/12 TARO：発表会の作品で外部のイベントに出るとき（同意事項にも同じ1行） */}
              <Rule title="発表会の作品で外部のイベントに出演する場合">
                <p>基本的に、発表会に出演したメンバーの中から出演者を募集します。振りを覚えていても、発表会に出演していない作品で外部のイベントに出演することは、基本的にできません。</p>
              </Rule>
              {/* 10 なくなった作品（短い5行の5つめ） */}
              <Rule title="作品が中止となった場合">
                <p>スクールの都合により作品が中止となった場合は、その分をご返金いたします。</p>
              </Rule>
              <Rule title="お支払いが難しい場合">
                <p>いずれのお支払い方法も難しい場合は、公式LINEでご相談ください。</p>
              </Rule>
              <Rule title="お名前・写真・映像の使い方">
                <p>お名前は、パンフレットとエンドロールに掲載します。写真・映像は、パンフレット、当日会場で上映する映像、記録映像に使用します。</p>
                <p>発表会の写真・映像は、スクールのSNS（Instagram など）でも使用させていただきます。</p>
              </Rule>
              {/* 11 このほかにかかるもの（設定 extra_costs_text。空のあいだは出さない） */}
              {s.extra_costs_text.trim() !== '' && (
                <Rule title="そのほかの費用">
                  <p className="whitespace-pre-wrap">{s.extra_costs_text}</p>
                </Rule>
              )}
            </Bw6More>
          </Bw6Card>
        </section>

        {/* 料金表（金額は料金のページの「金額を調べる」で。表はたたむ。このほかにかかるものは上に出したので、ここでは重ねない） */}
        <section className="break-inside-avoid">
          <Bw6Heading>料金</Bw6Heading>
          <Bw6Card className="space-y-2">
            <Link href={`/bw6/fee${qs}`} className={`block w-full rounded-2xl px-4 py-3 text-center font-bold print:hidden ${BW6_GLOSS_WHITE}`}>
              金額を調べる（料金のページ）
            </Link>
            {table ? (
              <Bw6More label="料金表を見る">
                <FeeTable table={table} payDue={s.pay_due} extraCostsText="" cardOn={cardPayOn(s)} />
              </Bw6More>
            ) : (
              <p className="text-sm">準備中です</p>
            )}
          </Bw6Card>
        </section>

        <Link href={`/bw6${qs}`} className={`block w-full rounded-2xl px-4 py-3 text-center font-bold print:hidden ${BW6_GLOSS_WHITE}`}>
          発表会のページへ戻る
        </Link>
      </div>
      {phase === 'open' && <Bw6ApplyBar href={`/bw6/entry${qs}`} />}
    </Bw6Page>
  );
}
