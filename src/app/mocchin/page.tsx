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
    <Shell>
      {isPreview && <PreviewBanner />}
      <h1 className="text-3xl font-black leading-tight">
        BW6
        <br />
        <span className="text-[#19F2D6] [text-shadow:0_0_14px_rgba(25,242,214,0.6)]">MOCCHIN</span> SPナンバー
        {gate !== 'closed' && (
          <>
            <br />
            募集スタート
          </>
        )}
      </h1>
      <p className="mt-2 text-sm font-bold text-white/85">
        BOOM WOP vol.6(2027年4月11日・若林区文化センター)で、D&apos;OAMのMOCCHINさんが振付するスペシャルナンバーです。
      </p>

      {/* 12/12 TARO：締切のあとも、どうしても出たい方は相談を受ける（受け入れられる場合がある） */}
      {gate === 'closed' && (
        <Notice>
          お申し込みの受付は終了しました。
          <span className="mt-2 block">
            どうしても出演したい方は、遠慮なく
            <a href="https://lin.ee/4EYB9zZ" target="_blank" rel="noopener noreferrer" className="mx-1 underline text-[#19F2D6]">BOOMの公式LINE</a>
            からご相談ください。お受けできる場合があります。
          </span>
        </Notice>
      )}

      <Panel title="料金">
        <dl className="space-y-2 text-sm font-bold">
          <div>
            <dt className="text-[#19F2D6]">参加費</dt>
            <dd>
              {yen(MOCCHIN_FEE)}
              <span className="block text-xs text-white/75">
                クラスのナンバーにも出る場合は、その参加費が別にかかります
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-[#19F2D6]">レッスン代</dt>
            <dd>
              1日 {yen(MOCCHIN_LESSON_FEE_MEMBER)}(2レッスン分・1レッスンあたり{yen(MOCCHIN_LESSON_FEE_MEMBER / 2)})
              <span className="block text-xs text-white/75">
                BOOM会員以外の方は1日{yen(MOCCHIN_LESSON_FEE_GUEST)}。全{MOCCHIN_LESSON_DAYS}日分のお支払いです
              </span>
            </dd>
          </div>
        </dl>
        <p className="mt-2 text-xs font-bold text-white/80">お支払いは銀行振込かカードです。お申込みのときは参加費だけ。レッスン代の払い方(一括か分割・最大3回)は、参加費のお支払いのあとにメールでご案内します。</p>
      </Panel>

      <Panel title="日程・会場">
        <ul className="space-y-2 text-sm font-bold">
          {MOCCHIN_SCHEDULE.map((s) => (
            <li key={s.date} className="border-b border-white/15 pb-2 last:border-0">
              <span className="text-[#19F2D6]">{s.date}</span> {s.venue}
              <span className="block text-xs text-white/80">{s.time}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs font-bold text-white/80">
          1日＝90分のレッスンが2本(間に10〜15分の休憩)。
        </p>
      </Panel>

      <Panel title="リハーサル">
        <ul className="space-y-2 text-sm font-bold">
          <li className="border-b border-white/15 pb-2">
            <span className="text-[#19F2D6]">4/3(土)</span> ブロックリハーサル
            <span className="block text-xs text-white/80">仙台近郊の体育館などの施設で行います</span>
          </li>
          <li>
            <span className="text-[#19F2D6]">4/10(土)</span> 前日リハーサル
            <span className="block text-xs text-white/80">夕方・若林区文化センター(本番会場)</span>
          </li>
        </ul>
        <p className="mt-2 text-xs font-bold text-white/80">会場・時間は決まり次第お知らせします。</p>
      </Panel>

      {gate === 'before' && (
        <Notice>
          申込の受付は<b>{formatJpDate(MOCCHIN_MEMBER_START)}</b>からです。{formatJpDate(MOCCHIN_MEMBER_START)}〜
          {formatJpDate(addDays(MOCCHIN_OPEN_START, -1))}はBOOM会員の方の先行申込期間です。
        </Notice>
      )}
      {(gate === 'member' || gate === 'open') && (
        <>
          <Notice>
            {gate === 'member' ? (
              <>
                いまは<b>BOOM会員の方の先行申込期間</b>です。会員以外の方は{formatJpDate(MOCCHIN_OPEN_START)}から申し込めます。
                <span className="block mt-1">
                  <a href="https://lin.ee/4EYB9zZ" target="_blank" rel="noopener noreferrer" className="underline text-[#19F2D6]">BOOMの公式LINE</a>
                  に友だち登録しておくと、受付開始の日にお知らせが届きます。
                </span>
              </>
            ) : (
              <>BOOM会員以外の方も申し込めます。</>
            )}
            <span className="block">締切：{formatJpDate(MOCCHIN_DEADLINE)}</span>
          </Notice>
          <EntryForm memberOnly={gate === 'member'} preview={isPreview ? preview : undefined} />
        </>
      )}
    </Shell>
  );
}
