// ⚠️ 公開ページ(認証なし)。理由: BW6 発表会の料金の早見(家庭がだれでも見られる)。
// 出すのは公開情報(料金の規則から出した金額・設定の日付・このほかにかかるもの)だけで、申込の中身は出さない。
// 12/3 TARO「料金の早見表も読む気にならない」→ いちばん上に「金額を調べる」（押して選ぶと合計が出る）、その下に決まりを3行、
// 今の表は「くわしい料金表」としてたたんで残す。「金額を調べる」の計算は申込フォームと同じ料金の規則（quoteTry）。
import Link from 'next/link';
import { FeeQuick } from './FeeQuick';
import { FeeTable } from '@/components/recital/FeeTable';
import { Bw6Band, Bw6Card, Bw6Heading, Bw6More, Bw6Page } from '@/components/recital/Bw6Look';
import { listFeeRules } from '@/lib/recitalDb';
import { coopTicketYen, feeRuleLines, feeTableFromRules } from '@/lib/recitalPublic';
import { getRecitalPublicContext } from '../context';

export const dynamic = 'force-dynamic';

export default async function Bw6FeePage({ searchParams }: { searchParams: Promise<{ ev?: string; pv?: string }> }) {
  const ctx = await getRecitalPublicContext(await searchParams);
  const { event, settings: s, qs } = ctx;
  const rules = event ? await listFeeRules(ctx.eventKey) : [];
  if (!event || rules.length === 0) {
    return <p className="py-10 text-center text-navy-700">準備中です</p>;
  }
  const table = feeTableFromRules(rules, s.max_works_per_person);
  const ruleLines = feeRuleLines(table, coopTicketYen(rules));

  return (
    <Bw6Page>
      {ctx.preview && <p className="bg-brand-600 px-3 py-1.5 text-center text-xs font-bold text-white">試し用の表示です</p>}
      <Bw6Band title="料金表">
        <Link href={`/bw6${qs}`} className="font-bold underline">
          ← 発表会のページ
        </Link>
      </Bw6Band>
      <main className="space-y-8 px-4 pt-5 text-navy-700">
        <section>
          <Bw6Heading>金額を調べる</Bw6Heading>
          <Bw6Card>
            <FeeQuick rules={rules} maxWorks={s.max_works_per_person} />
          </Bw6Card>
        </section>
        <section>
          <Bw6Heading>料金の決まり</Bw6Heading>
          <Bw6Card className="space-y-2 text-base leading-relaxed">
            {ruleLines.map((l) => (
              <p key={l}>{l}</p>
            ))}
            <p className="pt-1 text-sm text-navy-700/80">お申し込みの画面でも、合計の金額が自動で表示されます。</p>
            <Bw6More label="くわしい料金表">
              <FeeTable table={table} payDue={s.pay_due} extraCostsText={s.extra_costs_text} />
            </Bw6More>
          </Bw6Card>
        </section>
      </main>
    </Bw6Page>
  );
}
