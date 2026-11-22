// ⚠️ 公開ページ（認証なし）。理由：イントラ専用の鍵つき URL で開くため。合い言葉は無い（T8）。鍵が合わなければ何も出さない。
// 鍵（access_token・16進48けた）の形が合わなければ DB を引かない。止めた鍵・作り直した古い鍵は開かない（recitalInstructorDb.loadInstructorPage）。
// 出すのは（設計書 4-3・D4 2-12・K64）：自分の作品の名簿（名前・学年・出る／迷っている）と、出す物と期限（頼みごと9個。11/22 TARO の答え）。
// 電話・メール・金額・入金・お支払いの状態・整理番号は出さない（読まない）。名簿の確かめのボタンは置かない。名簿の並べ直しは段階3。
// 段階2 Task 24：初めて開いた時だけ、知らせを受けるメールアドレスの欄を出す（入れなくても使える。設計書 1737・1762行）。
// 11/22 TARO の答え：使う曲（作品ごと）・Tシャツのサイズ・リハに出られる日は、このページで入れる（AnswerForms。鍵の確かめは Server Action の中）。
// 外へのリンクに元の URL（鍵）を渡さないよう Referrer-Policy は no-referrer。検索にも出さない。
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { todayJst } from '@/lib/dateJst';
import { askNowCount, dueLabel, isLinkPreviewAgent, type InstructorPage } from '@/lib/recitalInstructor';
import { loadInstructorPage } from '@/lib/recitalInstructorDb';
import { loadInstructorForms } from '@/lib/recitalInstructorAnswersDb';
import { AnswerForms } from './AnswerForms';
import { EmailForm } from './EmailForm';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'BW6 イントラのページ',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

const boxCls = 'rounded-xl border border-sand-200 bg-white p-4 text-navy-700';
const noticeCls = 'rounded-xl border border-sand-300 bg-sand-100 px-4 py-3 text-sm font-bold leading-relaxed text-navy-700';

/** 同じ名前の引数が2つ来ると配列になるので、文字1つだけを受ける */
function one(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

type Ask = InstructorPage['asks'][number];

/** すんでいない物を期限でくくる（期限の近い順。askListOf の並びのまま）。期限の無い物、入れなくてもよい物（決まったら）、すんだ物は最後 */
function askGroups(asks: Ask[]): { title: string; items: Ask[] }[] {
  const groups: { title: string; items: Ask[] }[] = [];
  for (const a of asks.filter((x) => !x.done && !x.optional && x.dueOn != null)) {
    const title = dueLabel(a.dueOn as string);
    const last = groups[groups.length - 1];
    if (last && last.title === title) last.items.push(a);
    else groups.push({ title, items: [a] });
  }
  const noDue = asks.filter((x) => !x.done && !x.optional && x.dueOn == null);
  if (noDue.length > 0) groups.push({ title: '期限はこれから', items: noDue });
  const optional = asks.filter((x) => !x.done && x.optional);
  if (optional.length > 0) groups.push({ title: '決まったら（入れなくても大丈夫です）', items: optional });
  const done = asks.filter((x) => x.done);
  if (done.length > 0) groups.push({ title: 'すんだ', items: done });
  return groups;
}

function AskItem({ a }: { a: Ask }) {
  return (
    <li className="leading-relaxed">
      <span className={a.done ? 'text-navy-700/60' : ''}>{a.title}</span>
      {a.tentativeOk && !a.done && <span className="ml-2 rounded bg-sand-100 px-1.5 py-0.5 text-xs font-bold">仮でよい</span>}
      {!a.done && a.dueOn == null && a.dueNote && <span className="block text-sm text-navy-700/70">{a.dueNote}</span>}
      {!a.done && a.optional && a.dueOn != null && <span className="block text-sm text-navy-700/70">{dueLabel(a.dueOn)}</span>}
    </li>
  );
}

export default async function Bw6InstructorPage({ searchParams }: { searchParams: Promise<{ t?: string | string[] }> }) {
  const sp = await searchParams;
  const now = new Date();
  // LINE などが URL のプレビューを作りに来た時は「開いた」にしない（初めて開いた時だけの文を本人に残す・スタッフ画面の「開いたか」をずらさない）
  const record = !isLinkPreviewAgent((await headers()).get('user-agent'));
  const token = one(sp.t);
  const page = await loadInstructorPage(token, now, { record });
  if (!page) {
    // 鍵が合わない・止めた鍵：中身は何も出さない（名前も出さない）
    return (
      <main className="text-navy-700">
        <p className="text-base leading-relaxed">このURLは使えません。</p>
      </main>
    );
  }

  const forms = await loadInstructorForms(token);
  const nowCount = askNowCount(page.asks, todayJst(now));

  return (
    <main className="space-y-6 text-navy-700">
      <header className="space-y-2">
        <h1 className="text-xl font-bold">{page.name}さんのページ</h1>
        <p className="text-base leading-relaxed">おつかれさまです。いまお願いしたいのは {nowCount}つ です。</p>
      </header>

      {page.firstOpen && (
        <p className={noticeCls}>このページは、みんなが目の前の生徒さんに集中できるように作りました。入れるのは、期限の近いものだけで大丈夫です。分からない所は空のままでOKです</p>
      )}
      {page.firstOpen && <EmailForm token={token} />}

      <section className="space-y-3">
        <h2 className="text-lg font-bold">自分の作品の名簿</h2>
        {page.passedCount != null && page.passedCount > 0 && <p className={noticeCls}>迷っていた {page.passedCount}人が外れました</p>}
        <p className="font-bold">出る {page.totals.inCount}人／迷っている {page.totals.maybeCount}人。1/31（日）までは、人数が動きます。</p>
        <p className="text-sm leading-relaxed">
          1/31（日）までは、人数が動きます。名簿に無い人も、振り入れに入れてください。本人への確認は、こちらでします。気になる人がいたら、TARO・KEIKO に直接（口か LINE で）知らせてください。
        </p>
        {page.works.length === 0 && <p className={boxCls}>担当の作品は、まだありません。</p>}
        {page.works.map((w) => (
          <details key={w.workCode} className={boxCls}>
            <summary className="cursor-pointer font-bold">
              {w.title}（{w.workCode}）
              <span className="ml-2 font-normal">出る {w.inCount}人／迷っている {w.maybeCount}人</span>
            </summary>
            {w.people.length === 0 ? (
              <p className="mt-3 text-sm">まだ申し込みはありません。</p>
            ) : (
              <ul className="mt-3 divide-y divide-sand-200">
                {w.people.map((p, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 py-2">
                    <span>
                      {p.name}
                      {p.grade && <span className="ml-2 text-sm text-navy-700/70">{p.grade}</span>}
                    </span>
                    <span className={p.status === 'in' ? 'text-sm font-bold' : 'text-sm text-navy-700/70'}>{p.status === 'in' ? '出る' : '迷っている'}</span>
                  </li>
                ))}
              </ul>
            )}
          </details>
        ))}
      </section>

      {forms && <AnswerForms token={token} forms={forms} />}

      <section className="space-y-3">
        <h2 className="text-lg font-bold">出す物と期限</h2>
        {page.asks.length === 0 && <p className={boxCls}>いまお願いしている物はありません。</p>}
        {askGroups(page.asks).map((g) => (
          <div key={g.title} className={boxCls}>
            <h3 className="mb-2 font-bold">{g.title}</h3>
            <ul className="space-y-2">
              {g.items.map((a) => <AskItem key={a.askNo} a={a} />)}
            </ul>
          </div>
        ))}
      </section>

      <p className="border-t border-sand-200 pt-4 text-sm font-bold">現金は受け取らずに、公式LINEを案内してください。</p>
    </main>
  );
}
