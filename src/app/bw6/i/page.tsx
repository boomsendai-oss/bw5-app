// ⚠️ 公開ページ（認証なし）。理由：イントラ専用の鍵つき URL で開くため。合い言葉は無い（T8）。鍵が合わなければ何も出さない。
// 鍵（access_token・16進48けた）の形が合わなければ DB を引かない。止めた鍵・作り直した古い鍵は開かない（recitalInstructorDb.loadInstructorPage）。
// 出すのは（設計書 4-3・D4 2-12・K64）：自分の作品の名簿（名前・学年。12/3 TARO で「出る」人だけ・「迷っている」は出さない）と、出す物と期限（頼みごと9個。11/22 TARO の答え）。
// 電話・メール・金額・入金・お支払いの状態・整理番号は出さない（読まない）。名簿の確かめのボタンは置かない。名簿の並べ直しは段階3。
// 段階2 Task 24 の「初めて開いた時のメールアドレスの欄」は、12/3 TARO でイントラへの自動メールをやめたので出さない。
// 11/22 TARO の答え：使う曲（作品ごと）・Tシャツのサイズ・リハに出られる日は、このページで入れる（AnswerForms。鍵の確かめは Server Action の中）。
// 12/11 TARO：衣装の案（作品ごと）も入れる。「みんなの作品（曲と衣装）」＝発表会の作品すべての作品名・担当の名前・使う曲・衣装の案を、
// 鍵の確かめを通ったイントラにだけ出す（かぶりたくない人が自分で見て決めるため。名簿・連絡先は出さない）。
// 外へのリンクに元の URL（鍵）を渡さないよう Referrer-Policy は no-referrer。検索にも出さない。
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { todayJst } from '@/lib/dateJst';
import { askNowCount, dueLabel, isLinkPreviewAgent, type InstructorPage } from '@/lib/recitalInstructor';
import { loadInstructorPage } from '@/lib/recitalInstructorDb';
import { loadInstructorForms, loadWorksBoard } from '@/lib/recitalInstructorAnswersDb';
import { Bw6Band, Bw6Heading, Bw6Marker, Bw6Notice, Bw6Page } from '@/components/recital/Bw6Look';
import { AnswerForms } from './AnswerForms';
import { WorksBoard } from './WorksBoard';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'BW6 イントラのページ',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

const boxCls = 'rounded-2xl bg-white p-5 shadow-[0_2px_12px_rgba(16,16,64,0.08)] text-navy-700';
const noticeCls = 'rounded-2xl border-2 border-amber-300 bg-amber-50 px-4 py-3 text-sm font-bold leading-relaxed text-navy-700';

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
      <Bw6Page>
        <Bw6Band kicker="BW6" title="イントラのページ" />
        <main className="px-4 pt-5 text-navy-700">
          <Bw6Notice>
            <p>このURLは使えません。</p>
          </Bw6Notice>
        </main>
      </Bw6Page>
    );
  }

  // 鍵が生きている時だけ中身が返る（止めた直後などは null で出さない）
  const [forms, works] = await Promise.all([loadInstructorForms(token), loadWorksBoard(token)]);
  const nowCount = askNowCount(page.asks, todayJst(now));

  return (
    <Bw6Page>
      <Bw6Band kicker="BW6 イントラのページ" title={`${page.name}さんのページ`}>
        <p className="text-base">
          おつかれさまです。いまお願いしたいのは <span className="text-2xl font-black text-brand-300">{nowCount}</span>つ です。
        </p>
      </Bw6Band>
    <main className="space-y-8 px-4 pt-5 text-navy-700">

      {page.firstOpen && (
        <p className={noticeCls}>このページは、みんなが目の前の生徒さんに集中できるように作りました。入れるのは、期限の近いものだけで大丈夫です。分からない所は空のままでOKです</p>
      )}

      <section className="space-y-3">
        <Bw6Heading>自分の作品の名簿</Bw6Heading>
        <p className="text-lg font-black">
          <Bw6Marker>出る {page.totals.inCount}人</Bw6Marker>
          <span className="block text-sm font-bold text-navy-700/70">1/31（日）までは、人数が動きます。</span>
        </p>
        <p className="text-sm leading-relaxed text-navy-700/80">
          1/31（日）までは、人数が動きます。名簿に無い人も、振り入れに入れてください。本人への確認は、こちらでします。気になる人がいたら、TARO・KEIKO に直接（口か LINE で）知らせてください。
        </p>
        {page.works.length === 0 && <p className={boxCls}>担当の作品は、まだありません。</p>}
        {page.works.map((w) => {
          // 12/3 TARO：「迷っている」は出さない（前からある maybe の行の人は名簿に入れない）
          const inPeople = w.people.filter((p) => p.status === 'in');
          return (
          <details key={w.workCode} className={boxCls}>
            <summary className="min-h-11 cursor-pointer text-base font-bold">
              {w.title}（{w.workCode}）
              <span className="ml-2 font-normal">出る {w.inCount}人</span>
            </summary>
            {inPeople.length === 0 ? (
              <p className="mt-3 text-sm">まだ申し込みはありません。</p>
            ) : (
              <ul className="mt-3 divide-y divide-sand-200">
                {inPeople.map((p, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 py-2">
                    <span>
                      {p.name}
                      {p.grade && <span className="ml-2 text-sm text-navy-700/70">{p.grade}</span>}
                    </span>
                    <span className="text-sm font-bold">出る</span>
                  </li>
                ))}
              </ul>
            )}
          </details>
          );
        })}
      </section>

      {forms && <AnswerForms token={token} forms={forms} />}

      {works && <WorksBoard works={works} />}

      <section className="space-y-3">
        <Bw6Heading>出す物と期限</Bw6Heading>
        {page.asks.length === 0 && <p className={boxCls}>いまお願いしている物はありません。</p>}
        {askGroups(page.asks).map((g) => (
          <div key={g.title} className={boxCls}>
            <h3 className="mb-2 text-base font-black text-brand-700">{g.title}</h3>
            <ul className="space-y-2">
              {g.items.map((a) => <AskItem key={a.askNo} a={a} />)}
            </ul>
          </div>
        ))}
      </section>

      <p className="rounded-2xl bg-white p-4 text-sm font-bold shadow-[0_2px_12px_rgba(16,16,64,0.08)]">現金は受け取らずに、公式LINEを案内してください。</p>
    </main>
    </Bw6Page>
  );
}
