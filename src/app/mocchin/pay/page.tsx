// ⚠️ 公開ページ(認証なし)。理由: 申込者本人の支払いページ。pay_token 完全一致の1件だけ表示する
// (列挙不可・トークンなしでは何も出さない)。本人宛てメールのリンクなので、お名前は出す(2026-11-08 TARO)。連絡先は出さない。
import type { Metadata } from 'next';
import {
  LESSON_PLANS,
  LESSON_PLAN_LABEL,
  MOCCHIN_BANK,
  MOCCHIN_PLAN_CHOOSE_BY,
  mocchinNeedsLessonPlan,
  formatJpDate,
  formatMocchinNo,
  mocchinNextStep,
  mocchinPaySteps,
  mocchinTransferPrefix,
  paidStepSet,
  yen,
} from '@/lib/mocchinEntry';
import { isMocchinTestEntry, loadMocchinEntryByToken, mocchinCardAmount } from '@/lib/mocchinEntryDb';
import CheckoutButton from '../CheckoutButton';
import LessonPlanPicker from './LessonPlanPicker';
import { Notice, Panel, Shell } from '../ui';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'BW6 スペシャルナンバー by MOCCHIN お支払い', robots: { index: false } };

export default async function MocchinPayPage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams;
  const e = t ? await loadMocchinEntryByToken(t) : null;
  if (!e || e.status !== 'active') {
    return (
      <Shell title="お支払い">
        <Notice>お支払いのページが見つかりません。メールのリンクをご確認いただくか、BOOMの公式LINEからお問い合わせください。</Notice>
      </Shell>
    );
  }
  const steps = mocchinPaySteps(e.paymentPlan, e.isMember, e.appliedOn);
  const paid = paidStepSet(e.paid, e.lessonPaid);
  const next = mocchinNextStep(steps, paid);
  const needsPlan = mocchinNeedsLessonPlan(e);
  const planOptions = LESSON_PLANS.map((k) => ({
    key: k,
    label: LESSON_PLAN_LABEL[k],
    lines: mocchinPaySteps(k, e.isMember, e.appliedOn)
      .filter((s) => s.step > 0)
      .map((s) => `${s.label}：${yen(s.amount)}（${formatJpDate(s.due)}まで）`),
  }));

  return (
    <Shell
      title="お支払い"
      lead={
        <>
          <span className="block text-base font-black text-white">{e.name} 様</span>
          <span className="block">申込番号 {formatMocchinNo(e.id)}</span>
        </>
      }
    >
      <Panel title="お支払いの状況">
        <ul className="space-y-2 text-base">
          {steps.map((s) => (
            <li key={s.step} className="border-b border-sand-200 pb-2 last:border-0">
              {s.label}：{yen(s.amount)}
              <span className="block text-sm text-navy-700/70">
                {paid.has(s.step) ? <span className="font-bold text-brand-700">お支払い済み</span> : `${formatJpDate(s.due)} まで`}
              </span>
            </li>
          ))}
        </ul>
      </Panel>
      {needsPlan && (
        <Panel title="レッスン代の払い方を選んでください">
          <p className="mb-3 text-sm text-navy-700/70">選択の期限：{formatJpDate(MOCCHIN_PLAN_CHOOSE_BY)}。お決めいただいたあと、このページからクレジットカードでもお支払いいただけます。</p>
          <LessonPlanPicker token={e.payToken} options={planOptions} />
        </Panel>
      )}
      {next ? (
        <>
          <Panel title="クレジットカードでお支払い">
            <p className="text-base">次のお支払い：<span className="font-black">{next.label} {yen(next.amount)}</span></p>
            {isMocchinTestEntry(e) && <p className="mt-1 text-sm font-bold text-amber-800">動作確認の申込なので、カードの請求は{yen(mocchinCardAmount(e, next))}です</p>}
            <CheckoutButton token={e.payToken} label={`カードで ${yen(mocchinCardAmount(e, next))} を支払う`} />
            <p className="mt-2 text-sm text-navy-700/70">クレジットカードの手数料はかかりません。お支払い後、反映まで少しお時間がかかる場合があります。</p>
          </Panel>
          <Panel title="銀行振込でお支払い">
            <p className="text-base font-bold">
              {MOCCHIN_BANK.bank} {MOCCHIN_BANK.branch}
              <br />
              {MOCCHIN_BANK.type} {MOCCHIN_BANK.number}
              <br />
              口座名義：{MOCCHIN_BANK.holder}
            </p>
            <p className="mt-2 text-sm text-navy-700/70">
              振込名義の前に、申込番号「{mocchinTransferPrefix(e.id)}」を付けてください。振込手数料はご負担をお願いいたします。
            </p>
          </Panel>
        </>
      ) : needsPlan ? null : (
        <Notice>お支払いはすべて完了しています。ありがとうございました。</Notice>
      )}
      {!needsPlan && e.paymentPlan === 'pending' && (
        <p className="text-sm text-navy-700/70">
          参加費のお支払いを確認したら、このページでレッスン代の払い方を選べるようになります(メールでもご案内します)。
        </p>
      )}
    </Shell>
  );
}
