// スタッフ：BW6 発表会の申込の一覧（04 4-4・R-101）。上に見え方ごとの世帯と人の数、しぼりこみ ?view=、行を押すと世帯の画面。
// 見方は ?by=household（世帯ごと・初め）／person（人ごと）／work（作品ごと。?work= で1作品）。段階2 Task 11。
// 人ごとは「特別な料金の人」「会員の確認待ち」のしぼりこみも。CSV は /staff/bw6/entries/csv（見方ごと・しぼりこみは効かない）。
// 個人情報を出すので、proxy の cookie の確認に加えてセッションを本検証する（規約4.5）。
// ?ev= は pickStaffEventKey で決まった3つだけ。スマホ（md 未満）は1世帯1カード、広い画面は表。
// 「期限を過ぎた」のしぼりこみは総点検のあと（後の計画）。右上の「代わりに申し込む」は /staff/bw6/entries/new（段階2 Task 20）。
import Link from 'next/link';
import { redirect } from 'next/navigation';
import StaffPageHeader from '@/components/StaffPageHeader';
import { RECITAL_INPUT_CLS } from '@/components/recital/inputCls';
import { isAuthorizedServer } from '@/lib/eventAuth';
import { RECITAL_EVENT, householdViewLabel, pickStaffEventKey, type HouseholdView } from '@/lib/recital';
import { listCastRows, listEntryRows, listPersonRows, listWorks, type CastListRow, type EntryListRow, type PersonListRow } from '@/lib/recitalDb';
import { householdViewShortLabel } from '@/lib/recitalCsv';
import { countRecitalMailsToday } from '@/lib/recitalMail';
import { CAST_STATUS_LABEL, CATEGORY_LABEL, FEE_CLASS_LABEL, MATCH_STATUS_LABEL, labelOf } from '../labels';

export const dynamic = 'force-dynamic';

const VIEWS: { key: HouseholdView; label: string }[] = [
  { key: 'tentative', label: '仮受付' },
  { key: 'complete', label: '申込完了' },
  { key: 'complete_extra', label: '申込完了（追加分がお支払い待ち）' },
  { key: 'none', label: '出演なし' },
];
const FILTERS: readonly string[] = ['all', ...VIEWS.map((v) => v.key)];
// 人ごとだけのしぼりこみ
const PERSON_FILTERS: { key: string; label: string }[] = [
  { key: 'special', label: '特別な料金の人' },
  { key: 'member_pending', label: '会員の確認待ち' },
];

type By = 'household' | 'person' | 'work';
const BYS: { key: By; label: string }[] = [
  { key: 'household', label: '世帯ごと' },
  { key: 'person', label: '人ごと' },
  { key: 'work', label: '作品ごと' },
];

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function listHref(ev: string, view: string, by: By = 'household', work?: number): string {
  return `/staff/bw6/entries?ev=${encodeURIComponent(ev)}${by === 'household' ? '' : `&by=${by}`}${view === 'all' ? '' : `&view=${view}`}${work ? `&work=${work}` : ''}`;
}

function csvHref(ev: string, by: By, work?: number): string {
  const kind = by === 'work' ? 'cast' : by;
  return `/staff/bw6/entries/csv?ev=${encodeURIComponent(ev)}&kind=${kind}${by === 'work' && work ? `&work=${work}` : ''}`;
}

const chipCls = (on: boolean) =>
  on ? 'rounded-md bg-brand-600 px-3 py-1 font-bold text-white' : 'rounded-md border border-sand-200 bg-white px-3 py-1 text-brand-700';

function Marks({ r }: { r: EntryListRow }) {
  return (
    <>
      {!r.mailOpened && <span className="rounded bg-sand-100 px-1.5 text-xs text-sand-800">控えから未開</span>}
      {r.bankTold && <span className="rounded bg-navy-50 px-1.5 text-xs font-bold text-navy-700">確認中</span>}
    </>
  );
}

function HouseholdList({ shown, rowHref }: { shown: EntryListRow[]; rowHref: (id: number) => string }) {
  return (
    <>
        {shown.length === 0 ? (
          <p className="text-sm text-sand-700">申込はありません</p>
        ) : (
          <>
            <ul className="space-y-2 md:hidden">
              {shown.map((r) => (
                <li key={r.id}>
                  <Link href={rowHref(r.id)} className="block rounded-xl border border-sand-200 bg-white p-3 text-navy-700">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="font-mono text-lg font-bold text-brand-700">{r.refCode}</span>
                      <span className="min-w-0 break-words">{r.contactName}</span>
                      <Marks r={r} />
                    </div>
                    <p className="mt-1 text-sm font-bold">{householdViewLabel(r.view, r.remaining)}</p>
                    <p className="mt-1 text-sm">
                      {r.peopleCount}人・{r.worksCount}作品 ／ 今 {yen(r.total)}・払った {yen(r.paid)}・残り <span className="font-bold">{yen(r.remaining)}</span>
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto rounded-xl border border-sand-200 bg-white md:block">
              <table className="w-full text-sm text-navy-700">
                <thead className="bg-sand-50 text-left text-xs text-sand-800">
                  <tr>
                    <th className="px-3 py-2">整理番号</th>
                    <th className="px-3 py-2">連絡する人</th>
                    <th className="px-3 py-2 text-right">人数</th>
                    <th className="px-3 py-2 text-right">作品</th>
                    <th className="px-3 py-2 text-right">今の金額</th>
                    <th className="px-3 py-2 text-right">払った額</th>
                    <th className="px-3 py-2 text-right">残り</th>
                    <th className="px-3 py-2">状態</th>
                    <th className="px-3 py-2">印</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand-100">
                  {shown.map((r) => {
                    // 行のどこを押しても世帯の画面へ（各セルの中身を block の Link にする。Tab で止まるのは整理番号だけ）
                    const cell = (children: React.ReactNode, cls = '', focus = false) => (
                      <td className="p-0">
                        <Link href={rowHref(r.id)} tabIndex={focus ? undefined : -1} className={`block px-3 py-2 ${cls}`}>{children}</Link>
                      </td>
                    );
                    return (
                      <tr key={r.id} className="cursor-pointer hover:bg-sand-50">
                        {cell(r.refCode, 'font-mono font-bold text-brand-700 underline', true)}
                        {cell(r.contactName)}
                        {cell(r.peopleCount, 'text-right')}
                        {cell(r.worksCount, 'text-right')}
                        {cell(yen(r.total), 'text-right')}
                        {cell(yen(r.paid), 'text-right')}
                        {cell(yen(r.remaining), 'text-right font-bold')}
                        {cell(householdViewLabel(r.view, r.remaining))}
                        {cell(<span className="flex flex-wrap gap-1"><Marks r={r} /></span>)}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
    </>
  );
}

function PersonList({ shown, rowHref }: { shown: PersonListRow[]; rowHref: (id: number) => string }) {
  if (shown.length === 0) return <p className="text-sm text-sand-700">出る人はいません</p>;
  const marks = (p: PersonListRow) => (
    <>
      {p.feeClass && <span className="rounded bg-brand-50 px-1.5 text-xs font-bold text-brand-700">{labelOf(FEE_CLASS_LABEL, p.feeClass)}</span>}
      {p.matchStatus === 'pending' && <span className="rounded bg-navy-50 px-1.5 text-xs font-bold text-navy-700">会員の確認待ち</span>}
      {!p.snsOk && <span className="rounded bg-sand-100 px-1.5 text-xs text-sand-800">SNS に出さない</span>}
      {!p.photoOk && <span className="rounded bg-sand-100 px-1.5 text-xs text-sand-800">写真に出さない</span>}
    </>
  );
  return (
    <>
      <p className="text-sm text-sand-700">{shown.length}人</p>
      <ul className="space-y-2 md:hidden">
        {shown.map((p) => (
          <li key={p.personId}>
            <Link href={rowHref(p.householdId)} className="block rounded-xl border border-sand-200 bg-white p-3 text-navy-700">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-mono font-bold text-brand-700">{p.personCode}</span>
                <span className="min-w-0 break-words font-bold">{p.name}</span>
                <span className="text-sm text-sand-700">{p.kana}</span>
                {marks(p)}
              </div>
              <p className="mt-1 text-sm">
                {p.grade || '学年不明'}・{labelOf(CATEGORY_LABEL, p.category)}・整理番号 <span className="font-mono">{p.refCode}</span>・{householdViewShortLabel(p.householdView)}
              </p>
              <p className="mt-1 text-sm">
                出る {p.inWorks.join('・') || 'なし'}{p.maybeWorks.length > 0 && ` ／ 迷っている ${p.maybeWorks.join('・')}`}・Tシャツ {p.tshirtSize ?? 'なし'}
              </p>
            </Link>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto rounded-xl border border-sand-200 bg-white md:block">
        <table className="w-full text-sm text-navy-700">
          <thead className="bg-sand-50 text-left text-xs text-sand-800">
            <tr>
              <th className="px-3 py-2">P番号</th>
              <th className="px-3 py-2">名前</th>
              <th className="px-3 py-2">学年</th>
              <th className="px-3 py-2">区分</th>
              <th className="px-3 py-2">出る作品</th>
              <th className="px-3 py-2">迷っている</th>
              <th className="px-3 py-2">Tシャツ</th>
              <th className="px-3 py-2">会員の確認</th>
              <th className="px-3 py-2">整理番号</th>
              <th className="px-3 py-2">世帯の状態</th>
              <th className="px-3 py-2">印</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-sand-100">
            {shown.map((p) => {
              const cell = (children: React.ReactNode, cls = '', focus = false) => (
                <td className="p-0">
                  <Link href={rowHref(p.householdId)} tabIndex={focus ? undefined : -1} className={`block px-3 py-2 ${cls}`}>{children}</Link>
                </td>
              );
              return (
                <tr key={p.personId} className="cursor-pointer hover:bg-sand-50">
                  {cell(p.personCode, 'font-mono font-bold text-brand-700 underline', true)}
                  {cell(<><span className="font-bold">{p.name}</span><span className="block text-xs text-sand-700">{p.kana}</span></>)}
                  {cell(p.grade || '—')}
                  {cell(labelOf(CATEGORY_LABEL, p.category))}
                  {cell(p.inWorks.join('・') || '—', 'font-mono')}
                  {cell(p.maybeWorks.join('・') || '—', 'font-mono')}
                  {cell(p.tshirtSize ?? '—')}
                  {cell(labelOf(MATCH_STATUS_LABEL, p.matchStatus, '—'))}
                  {cell(p.refCode, 'font-mono')}
                  {cell(householdViewShortLabel(p.householdView))}
                  {cell(<span className="flex flex-wrap gap-1">{marks(p)}</span>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function CastList({ shown, personById, rowHref }: {
  shown: CastListRow[]; personById: Map<number, PersonListRow>; rowHref: (id: number) => string;
}) {
  if (shown.length === 0) return <p className="text-sm text-sand-700">出る人はいません</p>;
  const groups: { workId: number; workCode: string; title: string; rows: CastListRow[] }[] = [];
  for (const c of shown) {
    const g = groups.at(-1);
    if (g && g.workId === c.workId) g.rows.push(c);
    else groups.push({ workId: c.workId, workCode: c.workCode, title: c.title, rows: [c] });
  }
  return (
    <div className="space-y-4">
      {groups.map((g) => {
        const nIn = g.rows.filter((r) => r.status === 'in').length;
        // 作品の画面と同じ決まり：出る人に sns_ok=0 の人がいる作品
        const snsNg = g.rows.some((r) => r.status === 'in' && !r.snsOk);
        return (
          <section key={g.workId} className="rounded-xl border border-sand-200 bg-white text-navy-700">
            <h2 className="flex flex-wrap items-baseline gap-x-2 gap-y-1 border-b border-sand-100 px-3 py-2">
              <span className="font-mono font-bold text-brand-700">{g.workCode}</span>
              <span className="min-w-0 break-words font-bold">{g.title}</span>
              <span className="text-sm">出る {nIn}人・迷っている {g.rows.length - nIn}人</span>
              {snsNg && <span className="rounded bg-sand-100 px-1.5 text-xs text-sand-800">SNS に出さない人がいる</span>}
            </h2>
            <ul className="divide-y divide-sand-100 text-sm">
              {g.rows.map((r) => {
                const hid = personById.get(r.personId)?.householdId;
                const inner = (
                  <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2">
                    <span className="font-mono text-brand-700">{r.personCode}</span>
                    <span className="min-w-0 break-words font-bold">{r.name}</span>
                    <span>{r.grade || '学年不明'}</span>
                    <span className={r.status === 'in' ? 'font-bold' : 'text-sand-700'}>{labelOf(CAST_STATUS_LABEL, r.status)}</span>
                    <span>{r.paid ? 'お支払いずみ' : 'まだ'}</span>
                    {!r.snsOk && <span className="rounded bg-sand-100 px-1.5 text-xs text-sand-800">SNS に出さない</span>}
                  </span>
                );
                return <li key={`${r.workId}:${r.personId}`}>{hid ? <Link href={rowHref(hid)} className="block hover:bg-sand-50">{inner}</Link> : inner}</li>;
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

export default async function StaffBw6EntriesPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  if (!(await isAuthorizedServer())) redirect('/staff/events/login');
  const sp = await searchParams;
  const ev = pickStaffEventKey(first(sp.ev));
  const byParam = first(sp.by);
  const by: By = byParam === 'person' || byParam === 'work' ? byParam : 'household';
  const viewParam = first(sp.view) ?? 'all';
  const allowed = by === 'person' ? [...FILTERS, ...PERSON_FILTERS.map((f) => f.key)] : FILTERS;
  const filter = allowed.includes(viewParam) ? viewParam : 'all';
  const workParam = Number(first(sp.work));
  const isLive = ev === RECITAL_EVENT.live;

  const [rows, mailsToday] = await Promise.all([listEntryRows(ev), countRecitalMailsToday()]);
  const counts = new Map<HouseholdView, { households: number; people: number }>(VIEWS.map((v) => [v.key, { households: 0, people: 0 }]));
  for (const r of rows) {
    const c = counts.get(r.view)!;
    c.households++;
    c.people += r.peopleCount;
  }
  const shown = filter === 'all' ? rows : rows.filter((r) => r.view === filter);
  const rowHref = (id: number) => `/staff/bw6/entries/${id}`;

  // 人ごと・作品ごと（世帯ごとの時は読まない）
  const people = by === 'household' ? [] : await listPersonRows(ev);
  const personShown = people.filter((p) =>
    filter === 'all' ? true
      : filter === 'special' ? p.feeClass != null
      : filter === 'member_pending' ? p.matchStatus === 'pending'
      : p.householdView === filter);
  const works = by === 'work' ? (await listWorks(ev)).filter((w) => w.status !== 'dropped') : [];
  const workId = works.some((w) => w.id === workParam) ? workParam : undefined;
  const personById = new Map(people.map((p) => [p.personId, p]));
  const casts = by === 'work' ? (await listCastRows(ev, workId)).filter((c) => filter === 'all' || personById.get(c.personId)?.householdView === filter) : [];
  const filterChips = [{ key: 'all', label: 'すべて' }, ...VIEWS, ...(by === 'person' ? PERSON_FILTERS : [])];

  return (
    <div>
      <StaffPageHeader
        title="申込の一覧"
        description="BW6 発表会"
        backHref={`/staff/bw6?ev=${encodeURIComponent(ev)}`}
        backLabel="BW6 発表会"
        rightExtra={
          <Link href={`/staff/bw6/entries/new?ev=${encodeURIComponent(ev)}`} className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-bold text-white">
            代わりに申し込む
          </Link>
        }
      />
      <div className="mx-auto max-w-5xl space-y-5 p-4">
        <p className="text-sm text-sand-800">
          今日の送信 {mailsToday.count}通{mailsToday.warn && <span className="ml-1 font-bold text-red-700">（上限に近いです）</span>}
        </p>
        {!isLive && (
          <p className="rounded-lg border border-navy-200 bg-navy-50 px-3 py-2 text-sm text-navy-700">
            試しの発表会（{ev}）を見ています。
          </p>
        )}

        <section className="rounded-xl border border-sand-200 bg-white p-4 text-navy-700">
          <ul className="grid gap-1 text-sm sm:grid-cols-2">
            {VIEWS.map((v) => {
              const c = counts.get(v.key)!;
              return (
                <li key={v.key}>
                  {v.label} <span className="font-bold">{c.households}世帯（{c.people}人）</span>
                </li>
              );
            })}
          </ul>
          <form method="get" action="/staff/bw6" className="mt-3 flex gap-2">
            <input type="hidden" name="ev" value={ev} />
            <input type="search" name="q" placeholder="名前・カナ・整理番号で探す" className={RECITAL_INPUT_CLS} />
            <button type="submit" className="shrink-0 rounded-lg bg-brand-600 px-4 py-2 font-bold text-white">探す</button>
          </form>
        </section>

        <nav className="flex flex-wrap items-center gap-2 text-sm" aria-label="見方">
          {BYS.map((b) => (
            <Link key={b.key} href={listHref(ev, 'all', b.key)} className={chipCls(b.key === by)}>{b.label}</Link>
          ))}
          <a href={csvHref(ev, by, workId)} className="ml-auto rounded-md border border-brand-600 bg-white px-3 py-1 font-bold text-brand-700">
            CSV を出す{by === 'work' && workId ? '（この作品）' : '（全部）'}
          </a>
        </nav>

        <nav className="flex flex-wrap gap-2 text-sm" aria-label="しぼりこみ">
          {filterChips.map((v) => (
            <Link key={v.key} href={listHref(ev, v.key, by, workId)} className={chipCls(v.key === filter)}>
              {v.label}
            </Link>
          ))}
        </nav>

        {by === 'work' && (
          <nav className="flex flex-wrap gap-2 text-sm" aria-label="作品をえらぶ">
            <Link href={listHref(ev, filter, 'work')} className={chipCls(workId === undefined)}>全部の作品</Link>
            {works.map((w) => (
              <Link key={w.id} href={listHref(ev, filter, 'work', w.id)} className={chipCls(w.id === workId)}>
                <span className="font-mono">{w.work_code}</span> {w.title}
              </Link>
            ))}
          </nav>
        )}

        {by === 'household' && <HouseholdList shown={shown} rowHref={rowHref} />}
        {by === 'person' && <PersonList shown={personShown} rowHref={rowHref} />}
        {by === 'work' && <CastList shown={casts} personById={personById} rowHref={rowHref} />}
      </div>
    </div>
  );
}
