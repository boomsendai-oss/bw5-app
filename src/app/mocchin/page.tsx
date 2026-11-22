// ⚠️ 公開ページ(認証なし)。理由: BW6スペシャルナンバー by MOCCHIN の申込(会員以外・県外の方も申し込める)。
// 表示するのは日程・料金・受付状態などの公開情報のみ。
import { todayJst } from '@/lib/dateJst';
import { isXmasPreview } from '@/lib/partyPreview';
import {
  MOCCHIN_DEADLINE,
  MOCCHIN_FEE,
  MOCCHIN_LESSON_DAYS,
  MOCCHIN_LESSON_FEE_GUEST,
  MOCCHIN_LESSON_FEE_MEMBER,
  MOCCHIN_MEMBER_START,
  MOCCHIN_OPEN_START,
  MOCCHIN_SCHEDULE,
  addDays,
  formatJpDate,
  mocchinGate,
  yen,
} from '@/lib/mocchinEntry';
import { MOCCHIN_SETTINGS_KEY } from '@/lib/mocchinEntryDb';
import EntryForm from './EntryForm';
import { Notice, Panel, PreviewBanner, Shell } from './ui';

export const dynamic = 'force-dynamic';

export default async function MocchinPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const { preview } = await searchParams;
  const isPreview = isXmasPreview(MOCCHIN_SETTINGS_KEY, preview);
  const real = mocchinGate(todayJst());
  // プレビューは受付開始前でも「会員の先行期間」の画面を出す
  const gate = isPreview && real === 'before' ? 'member' : real;

  return (
    <Shell
      title={
        <>
          MOCCHIN スペシャルナンバー
          <br />
          出演者募集
        </>
      }
      lead={<>BOOM WOP vol.6（2027年4月11日・若林区文化センター）で、D&apos;OAMのMOCCHINさんが振付するスペシャルナンバーです。</>}
    >
      {isPreview && <PreviewBanner />}

      <Panel title="料金">
        <dl className="space-y-3 text-base">
          <div>
            <dt className="text-sm font-bold text-brand-700">参加費</dt>
            <dd>
              <span className="text-3xl font-black">{yen(MOCCHIN_FEE)}</span>
              <span className="block text-sm text-navy-700/70">
                クラスのナンバーにも出演される場合は、そちらの参加費が別途かかります
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-sm font-bold text-brand-700">レッスン代</dt>
            <dd>
              <span className="font-black">1日 {yen(MOCCHIN_LESSON_FEE_MEMBER)}</span>（2レッスン分・1レッスンあたり{yen(MOCCHIN_LESSON_FEE_MEMBER / 2)}）
              <span className="block text-sm text-navy-700/70">
                BOOM会員以外の方は1日{yen(MOCCHIN_LESSON_FEE_GUEST)}。全{MOCCHIN_LESSON_DAYS}日分のお支払いとなります
              </span>
            </dd>
          </div>
        </dl>
        <p className="mt-3 rounded-xl bg-sand-100 px-3 py-2 text-sm leading-relaxed">お支払いは銀行振込またはクレジットカードです。お申し込み時にお支払いいただくのは参加費のみです。レッスン代の払い方（一括または分割・最大3回）は、参加費のお支払い確認後にメールでご案内いたします。</p>
      </Panel>

      <Panel title="日程・会場">
        <ul className="space-y-2 text-base">
          {MOCCHIN_SCHEDULE.map((s) => (
            <li key={s.date} className="border-b border-sand-200 pb-2 last:border-0">
              <span className="font-black text-brand-700">{s.date}</span> <span className="font-bold">{s.venue}</span>
              <span className="block text-sm text-navy-700/70">{s.time}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm leading-relaxed text-navy-700/80">
          1日あたり90分のレッスンが2本（間に15分の休憩）です。2本目のあとは、参加者全員での練習・質問の時間を設けます。
        </p>
      </Panel>

      {gate === 'before' && (
        <Notice>
          申込の受付は<b>{formatJpDate(MOCCHIN_MEMBER_START)}</b>からです。{formatJpDate(MOCCHIN_MEMBER_START)}〜
          {formatJpDate(addDays(MOCCHIN_OPEN_START, -1))}はBOOM会員の方の先行申込期間です。
        </Notice>
      )}
      {gate === 'closed' && <Notice>申込の受付は終了しました。</Notice>}
      {(gate === 'member' || gate === 'open') && (
        <>
          <Notice>
            {gate === 'member' ? (
              <>
                いまは<b>BOOM会員の方の先行申込期間</b>です。会員以外の方は{formatJpDate(MOCCHIN_OPEN_START)}から申し込めます。
                <span className="block mt-1">
                  <a href="https://lin.ee/4EYB9zZ" target="_blank" rel="noopener noreferrer" className="font-bold text-brand-700 underline">BOOMの公式LINE</a>
                  に友だち登録しておくと、受付開始の日にお知らせが届きます。
                </span>
              </>
            ) : (
              <>BOOM会員以外の方も申し込めます。</>
            )}
            <span className="mt-2 block rounded-xl bg-amber-50 px-3 py-2 text-center ring-1 ring-amber-200"><span className="block text-xs font-bold text-amber-800">申込の締切</span><span className="text-xl font-black">{formatJpDate(MOCCHIN_DEADLINE)}</span></span>
          </Notice>
          <EntryForm memberOnly={gate === 'member'} preview={isPreview ? preview : undefined} />
        </>
      )}
    </Shell>
  );
}
