// ⚠️ 公開ページ(認証なし)。理由: BW6 発表会の出演のご案内(家庭がだれでも読める・印刷できる)。
// 出すのは公開情報(案内の文・設定の日付と金額・料金の早見)だけで、申込の中身は出さない。
// 文は設計書 7-9 の表の11行のまま（7-6：問いかけの見出し・チェックの列挙・あおる言い方は使わない）。
// 見た目は 11/22 TARO の指摘（文字の羅列で読む気にならない／読みやすさ重視）で、カードと大きな見出しに作り直した。
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Bw6Card, Bw6Heading, Bw6Marker, Bw6MoneySteps, Bw6Page } from '@/components/recital/Bw6Look';
import { FeeTable } from '@/components/recital/FeeTable';
import { listFeeRules } from '@/lib/recitalDb';
import { feeTableFromRules, jpDate, slashDate } from '@/lib/recitalPublic';
import { getRecitalPublicContext } from '../context';
import PrintButton from './PrintButton';

export const dynamic = 'force-dynamic';

/** 見出しと短い文のカード（左に記号） */
function Item({ mark, title, children }: { mark: string; title: string; children: ReactNode }) {
  return (
    <Bw6Card className="break-inside-avoid">
      <div className="flex gap-3">
        <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-xl">
          {mark}
        </span>
        <div className="min-w-0">
          <h3 className="text-base font-black leading-snug">{title}</h3>
          <div className="mt-1 space-y-1 text-sm leading-relaxed text-navy-700/85">{children}</div>
        </div>
      </div>
    </Bw6Card>
  );
}

export default async function Bw6GuidePage({ searchParams }: { searchParams: Promise<{ ev?: string; pv?: string }> }) {
  const ctx = await getRecitalPublicContext(await searchParams);
  const { event, settings: s, qs } = ctx;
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
          <Bw6MoneySteps changeCloseLabel={slashDate(s.change_close_at)} payDueLabel={slashDate(s.pay_due)} />
        </section>

        <section className="space-y-3">
          <Bw6Heading>ご確認いただきたいこと</Bw6Heading>

          {/* 2 振りを見てから決めたい人（5-12 と同じ文） */}
          <Item mark="🤔" title="振付を見てから出演を決めたい方">
            <p>
              <Bw6Marker>「検討中」を選んでお申し込みください。</Bw6Marker>
            </p>
            <p>
              {slashDate(s.change_close_at)}までに、マイページで「出演する」に変更いただけます。お支払いは出演が決まってからで構いません（お支払い期限：{jpDate(s.pay_due)}）。
            </p>
          </Item>

          {/* 9 家族（フォームのはじめと同じ文） */}
          <Item mark="👨‍👩‍👧" title="ごきょうだい・ご家族">
            <p>
              ごきょうだい・ご家族は、<Bw6Marker>1回のお申し込みでまとめて</Bw6Marker>ご登録ください。
            </p>
            <p>別々にお申し込みいただくと、ご家族の料金が適用されません。</p>
          </Item>

          {/* 7 出られる人（7-9 の文のまま） */}
          <Item mark="🙋" title="出演いただける方">
            <p>12月11日（金）より後にご入会の方も、お申し込みいただけます。</p>
          </Item>

          {/* 8 払い方（5-6 の一言と同じ） */}
          <Item mark="💳" title="お支払いの方法">
            <p>
              クレジットカードまたは銀行振込で、<Bw6Marker>{jpDate(s.pay_due)}まで</Bw6Marker>にお願いいたします。銀行振込の手数料は、お客様のご負担となります。
            </p>
            <p>いずれのお支払い方法も難しい場合は、公式LINEでご相談ください。</p>
          </Item>

          {/* 3 合同 */}
          <Item mark="🤝" title="合同の作品">
            <p>人数の少ないクラスは、他のクラスと合同で作品を制作する場合があります。</p>
          </Item>

          {/* 10 なくなった作品（短い5行の5つめ） */}
          <Item mark="↩️" title="作品が中止となった場合">
            <p>スクールの都合により作品が中止となった場合は、その分をご返金いたします。</p>
          </Item>

          {/* 4・5・6 名前と写真・SNS・載せられないとき */}
          <Item mark="📷" title="お名前・写真・映像の掲載について">
            <p>お名前は、パンフレットとエンドロールに掲載します。写真・映像は、パンフレット、当日会場で上映する映像、記録映像に使用します。</p>
            <p>発表会の写真・映像は、スクールのSNS（Instagram など）でも使用させていただきます。</p>
            <p>お名前や写真の掲載を控えたいご事情がある場合は、公式LINEでご相談ください。</p>
          </Item>

          {/* 11 このほかにかかるもの（設定 extra_costs_text。空のあいだは出さない） */}
          {s.extra_costs_text.trim() !== '' && (
            <Item mark="🧾" title="そのほかの費用">
              <p className="whitespace-pre-wrap">{s.extra_costs_text}</p>
            </Item>
          )}
        </section>

        {/* 料金の早見（このほかにかかるものは上に出したので、ここでは重ねない） */}
        <section className="break-inside-avoid">
          <Bw6Heading>料金表</Bw6Heading>
          <Bw6Card>{table ? <FeeTable table={table} payDue={s.pay_due} extraCostsText="" /> : <p className="text-sm">準備中です</p>}</Bw6Card>
        </section>

        <Link href={`/bw6${qs}`} className="block w-full rounded-2xl border-2 border-navy-700 bg-white px-4 py-3 text-center font-bold text-navy-700 print:hidden">
          発表会のページへ戻る
        </Link>
      </div>
    </Bw6Page>
  );
}
