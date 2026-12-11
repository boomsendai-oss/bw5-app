// ⚠️ 公開ページ(認証なし)。理由: BW6 発表会の料金の早見(家庭がだれでも見られる)。
// 出すのは公開情報(料金の規則から出した金額・設定の日付・このほかにかかるもの)だけで、申込の中身は出さない。
// 12/3 TARO「料金の早見表も読む気にならない」→ いちばん上に「金額を調べる」（押して選ぶと合計が出る）、その下に決まりを3行、
// 今の表は「くわしい料金表」としてたたんで残す。「金額を調べる」の計算は申込フォームと同じ料金の規則（quoteTry）。
// 12/3 TARO（スマホで見て）：見出しは「料金表」・2作品目からの安さを段の図で見せる（Bw6FeeSteps）・下に「出演を申し込む」の帯。
import Link from 'next/link';
import { FeeQuick } from './FeeQuick';
import { FeeTable } from '@/components/recital/FeeTable';
import { Bw6ApplyBar, Bw6Band, Bw6Card, Bw6FeeSteps, Bw6Heading, Bw6More, Bw6Page } from '@/components/recital/Bw6Look';
import { cardPayOn } from '@/lib/recital';
import { listFeeRules } from '@/lib/recitalDb';
import { coopIncludedLine, coopTicketYen, feeFamilyStepLead, feeStepLead, feeStepsFromRules, feeTableFromRules } from '@/lib/recitalPublic';
import { getRecitalPublicContext } from '../context';

export const dynamic = 'force-dynamic';

export default async function Bw6FeePage({ searchParams }: { searchParams: Promise<{ ev?: string; pv?: string }> }) {
  const ctx = await getRecitalPublicContext(await searchParams);
  const { event, settings: s, phase, qs } = ctx;
  const rules = event ? await listFeeRules(ctx.eventKey) : [];
  if (!event || rules.length === 0) {
    return <p className="py-10 text-center text-navy-700">準備中です</p>;
  }
  const table = feeTableFromRules(rules, s.max_works_per_person);
  const coop = coopTicketYen(rules);
  const steps = feeStepsFromRules(rules, s.max_works_per_person);
  const lead = feeStepLead(steps);
  const familyLead = feeFamilyStepLead(steps);
  // 2つの図の棒の長さは同じ物差し（1人目の1作品の金額）で。ご家族の分の安さも見てわかるように
  const scaleMax = Math.max(steps.first[0] ?? 0, steps.family[0] ?? 0);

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
          <Bw6Heading>料金表</Bw6Heading>
          <Bw6Card className="space-y-5 text-base leading-relaxed">
            <div>
              <p className="text-sm font-bold text-navy-700/70">1人目</p>
              {lead && <p className="mb-3 mt-1 text-lg font-black leading-snug">{lead}</p>}
              <Bw6FeeSteps steps={steps.first} scaleMax={scaleMax} />
              {coop > 0 && <p className="mt-2 text-xs text-navy-700/70">1作品目の金額に、{coopIncludedLine(coop)}</p>}
            </div>
            {steps.family.length > 0 && (
              <div className="border-t border-sand-200 pt-4">
                <p className="text-sm font-bold text-navy-700/70">ご家族の2人目から</p>
                <p className="mb-3 mt-1 text-lg font-black leading-snug">{familyLead}</p>
                <Bw6FeeSteps steps={steps.family} scaleMax={scaleMax} tone="family" />
              </div>
            )}
            <p className="pt-1 text-sm text-navy-700/80">お申し込みの画面でも、合計の金額が自動で表示されます。</p>
            <Bw6More label="くわしい料金表">
              <FeeTable table={table} payDue={s.pay_due} extraCostsText={s.extra_costs_text} cardOn={cardPayOn(s)} />
            </Bw6More>
          </Bw6Card>
        </section>
      </main>
      {phase === 'open' && <Bw6ApplyBar href={`/bw6/entry${qs}`} />}
    </Bw6Page>
  );
}
