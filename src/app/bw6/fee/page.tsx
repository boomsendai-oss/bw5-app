// ⚠️ 公開ページ(認証なし)。理由: BW6 発表会の料金の早見(家庭がだれでも見られる)。
// 出すのは公開情報(料金の規則から出した金額・設定の日付・このほかにかかるもの)だけで、申込の中身は出さない。
import Link from 'next/link';
import { FeeTry } from './FeeTry';
import { FeeTable } from '@/components/recital/FeeTable';
import { Bw6Band, Bw6Card, Bw6Heading, Bw6Page } from '@/components/recital/Bw6Look';
import { listFeeRules } from '@/lib/recitalDb';
import { feeTableFromRules } from '@/lib/recitalPublic';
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
          <Bw6Heading>料金の早見</Bw6Heading>
          <Bw6Card>
            <FeeTable table={table} payDue={s.pay_due} extraCostsText={s.extra_costs_text} />
          </Bw6Card>
        </section>
        <section>
          <Bw6Heading>料金を計算する</Bw6Heading>
          <FeeTry eventKey={ctx.eventKey} pv={ctx.pv} maxWorks={s.max_works_per_person} />
        </section>
      </main>
    </Bw6Page>
  );
}
