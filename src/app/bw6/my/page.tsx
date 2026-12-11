// ⚠️ 公開ページ(認証なし)。理由: 家庭が控えのメールのリンク（鍵つきURL /bw6/my?t=…）から開くマイページ。
// 鍵（edit_token・16進48けた）の完全一致の1世帯だけを出す。形の合わない鍵は DB を引かない（recitalGuard.ts）。
// 出すのはその世帯の申込の中身・金額・支払いの状態だけ。ほかの世帯の情報・作品ごとの名簿は出さない。
// 電話・メール・生年月日・スタッフのメモ・メールの記録・変えた記録は、画面にもクライアントの部品にも渡さない（R-66）。
// 文の正本は設計書 04 4-2「マイページ」。「払う」（PaySection・Task 21）は payState が show の時だけ MoneyBox の children に入れる。
// 「お振込みのご案内」（Task 23）の金額・期限・振込先・名義の1行・年末年始の1行・振込の進みは、ここで今の値から作って渡す。
// 開いている支払い（カードの決済の画面）がある世帯は、描く前に Stripe に聞いて合わせる。聞けなければ「ご入金を確認しています」で「払う」を出さない（R-98）。
// 12/3 TARO「文字が多い」→ いちばん上に今の状態を絵と大きな文字で、つぎにやること1つのボタンを目立たせる（払える時は MoneyBox の中の「お支払いへ進む」）。
// 12/3 TARO「ホーム画面に追加の案内を最初にポップアップで」→ HomeScreenGuide。/bw6/my は manifest を付けない（理由は src/app/layout.tsx）。
// MOCCHIN（別建て fee_type='separate'）の作品は見るだけの1行（段階2 Task 22）。作品を足す・やめる・全部やめるには入れない。MOCCHIN から読んだ生年月日の空の人には生年月日の欄。
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { getOne } from '@/lib/db';
import { todayJst } from '@/lib/dateJst';
import { RECITAL_EVENT, canFamilyEdit, cardPayOn, deadlineMs, type CastStatus, entryPhase, householdViewLabel, payButtonState, payGate, payableAmount } from '@/lib/recital';
import { getRecitalEvent, getRecitalSettings, listWorks, type HouseholdDetail, type PersonRow, type WorkRow } from '@/lib/recitalDb';
import { listPublicWorks, markMyPageOpened } from '@/lib/recitalFamilyDb';
import { requireHouseholdByToken } from '@/lib/recitalGuard';
import { recitalPreviewKey } from '@/lib/recitalPreview';
import { schoolChoicePending } from '@/lib/recitalSchoolChoice';
import { CARD_CHECKING_TEXT, CARD_PAID_RETURN_TEXT, syncCardCheckout } from '@/lib/recitalPayDb';
import { bankProgressLines, bankRestLine, closedNotice, lastLiveBankPayment, longJpDate, myTopLines, nextTodos, payAreaText } from '@/lib/recitalMyPage';
import { slashDate } from '@/lib/recitalPublic';
import { workEditOptions, type EditWorkLite } from '@/lib/recitalWorkEdit';
import { MOCCHIN_MY_LINE, hasMocchinCast } from '@/lib/recitalMocchin';
import { BW6_BTN_SECONDARY, Bw6Band, Bw6Heading, Bw6MoneySteps, Bw6Notice, Bw6Page, type Bw6IllustName } from '@/components/recital/Bw6Look';
import { MoneyBox } from '@/components/recital/MoneyBox';
import { FamilyAddForm } from './FamilyAddForm';
import { HomeScreenGuide } from './HomeScreenGuide';
import { InstaEditor } from './InstaEditor';
import { MocchinBirthday } from './MocchinBirthday';
import type { BankGuideData } from './BankGuide';
import { PaySection } from './PaySection';
import { SchoolChoice } from './SchoolChoice';
import { WithdrawAll } from './WithdrawAll';
import { WorkEditor, type WorkEditorPerson } from './WorkEditor';

export const dynamic = 'force-dynamic';
// この画面のボタンの処理（メール・お金が変わったあとの仕事）が、ふつうの時間で切れないように（Server Action はこの画面の時間を使う）
export const maxDuration = 60;

export const metadata: Metadata = {
  title: 'BW6 マイページ',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

const boxCls = 'rounded-2xl bg-white p-5 text-navy-700 shadow-[0_2px_12px_rgba(16,16,64,0.08)]';
const noticeCls = 'rounded-xl border border-sand-300 bg-sand-100 px-4 py-3 text-sm font-bold leading-relaxed text-navy-700';
const linkBtnCls = 'block w-full rounded-2xl border-2 border-navy-700 bg-white px-4 py-3 text-center font-bold text-navy-700';

/** 同じ名前の引数が2つ来ると配列になるので、文字1つだけを受ける */
function one(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : null;
}

function personName(p: PersonRow): string {
  return `${p.last_name} ${p.first_name ?? ''}`.trim();
}

/**
 * 「マイページのURLを受け取る」のリンク先。試しの発表会（is_test=1）の世帯なら、その発表会の ?ev= と試しの鍵 ?pv= を付ける
 * （付けないと送り直しの画面が本番の発表会を向く）。本番の世帯・世帯が分からない時は付けない。
 */
async function resendHrefFor(eventKey: string | null): Promise<string> {
  if (!eventKey || eventKey === RECITAL_EVENT.live) return '/bw6/resend';
  const ev = await getRecitalEvent(eventKey);
  if (ev?.is_test !== 1) return '/bw6/resend';
  return `/bw6/resend?ev=${encodeURIComponent(eventKey)}&pv=${encodeURIComponent(recitalPreviewKey(eventKey))}`;
}

function Notice({ title, lines, resendHref = '/bw6/resend' }: { title?: string; lines: ReactNode[]; resendHref?: string }) {
  return (
    <Bw6Page>
      <Bw6Band title="マイページ" />
      <main className="space-y-5 px-4 pt-5 text-navy-700">
        <Bw6Notice title={title}>
          {lines.map((l, i) => (
            <p key={i}>{l}</p>
          ))}
        </Bw6Notice>
        <Link href={resendHref} className={linkBtnCls}>
          マイページのURLを受け取る
        </Link>
      </main>
    </Bw6Page>
  );
}

/** 設定・作品・今の時刻から、ページに出す状態と文を決める（時刻を読むのはここだけ）。
 *  checking＝カードの入金を確かめられなかった（「払う」は出さない） */
async function loadMyPageState(d: HouseholdDetail, x: { checking: boolean }) {
  const h = d.household;
  const [settings, works] = await Promise.all([getRecitalSettings(h.event_key), listWorks(h.event_key)]);
  const nowMs = Date.now();
  const workById = new Map(works.map((w) => [Number(w.id), w]));
  const people = d.people.filter((p) => p.status === 'active');
  const activeIds = new Set(people.map((p) => Number(p.id)));
  const liveCasts = d.casts.filter((c) => activeIds.has(Number(c.person_id)) && workById.get(Number(c.work_id))?.status !== 'dropped');
  const hasIn = liveCasts.some((c) => c.status === 'in');
  const hasMaybe = liveCasts.some((c) => c.status === 'maybe');

  const phase = entryPhase(settings, nowMs, h.extend_until);
  const gate = payGate(settings, nowMs);
  const payState = payButtonState({ gate, view: d.view, m: d.money, refundTodo: d.refundTodo });
  // 「払う」のボタンが今この画面に出るか。出ない時は、つぎにやること・期限切れの文でも「払う」を指さない（K221）
  const payShown = payState === 'show' && !x.checking;
  const payDue = h.pay_due_override ?? settings.pay_due;
  // 延長の世帯は延長の日まで false（判定は canFamilyEdit だけ）
  const afterChangeClose = nowMs > deadlineMs(settings.change_close_at) && !canFamilyEdit(settings, nowMs, h.extend_until);
  // 作品を足す・やめる（Task 15）を出すか。8 の applyHouseholdEdits が家庭の変更を通す条件と同じ（止めている間・締切のあとは出さない。延長の世帯は延長の日まで）
  const canEditWorks = canFamilyEdit(settings, nowMs, h.extend_until);

  const lines = myTopLines({
    view: d.view, m: d.money, hasIn, hasMaybe, payDue, todayYmd: todayJst(), changeClose: settings.change_close_at, afterChangeClose,
    payMethod: h.pay_method, payShown,
  });
  const todos = nextTodos({ payState: payShown ? 'show' : 'hidden', remaining: d.money.remaining, payDue, hasMaybe, canEditWorks, changeClose: settings.change_close_at });
  const closed = closedNotice({ afterChangeClose, remaining: d.money.remaining, payDue, changeClose: settings.change_close_at });

  return { settings, works, workById, people, hasIn, hasMaybe, phase, payState, payDue, lines, todos, closed, canEditWorks };
}

/** 「お振込みのご案内」の中身と振込の進み（Task 23・D5 2-20・2-24）。bank_text が空なら案内は null（銀行振込は選べない） */
function bankViewOf(d: HouseholdDetail, bankText: string, payDue: string, restFrom: string, restTo: string) {
  const h = d.household;
  const told = h.bank_told_at == null ? null : { amount: Number(h.bank_told_amount ?? 0) };
  const today = todayJst();
  const kana = [h.contact_last_kana, h.contact_first_kana].filter((x) => x && x.trim() !== '').join(' ');
  const guide: BankGuideData | null = bankText.trim() === ''
    ? null
    : {
        amount: payableAmount(d.money, told),
        payDueLong: longJpDate(payDue),
        bankText,
        refCode: h.ref_code,
        nameLine: `${h.ref_code} ${kana}`.trim(),
        restLine: bankRestLine(restFrom, restTo, today),
      };
  // いちばん新しい、取り消していない振込の入金（明細の日付と額）。印が閉じたあとの「◯月◯日に ◯円を確認しました」に使う（Task 28：取り消した振込は出さない）
  const progress = bankProgressLines({
    toldAt: h.bank_told_at,
    toldAmount: told ? told.amount : null,
    remaining: d.money.remaining,
    lastBank: lastLiveBankPayment(d.payments),
  });
  return { guide, progress, today };
}

/** 作品を足す・やめる（Task 15）に渡す人ごとの行と足せる作品。準備中（form かつ draft）の作品は、まだ足せる人にだけ見せる（選べない） */
function workEditorPeople(d: HouseholdDetail, people: PersonRow[], works: WorkRow[], maxWorks: number): WorkEditorPerson[] {
  // works は listWorks の並び（sort_order, id）。行も足せる作品もこの並びで出す
  const editWorks: EditWorkLite[] = works.filter((w) => w.fee_type !== 'separate').map((w) => ({
    id: Number(w.id), title: w.title, status: w.status, selectable: w.entry_mode === 'form' && w.status === 'open',
  }));
  const order = new Map(editWorks.map((w, i) => [w.id, i]));
  const titleOf = new Map(editWorks.map((w) => [w.id, w.title]));
  return people.map((p) => {
    const casts = d.casts
      .filter((c) => Number(c.person_id) === Number(p.id) && order.has(Number(c.work_id)))
      .sort((a, b) => order.get(Number(a.work_id))! - order.get(Number(b.work_id))!)
      .map((c) => ({ workId: Number(c.work_id), status: c.status as CastStatus }));
    const o = workEditOptions({ paid: d.money.paid, casts, works: editWorks, maxWorks });
    const live = new Set(o.rows.filter((r) => !r.dropped && (r.status === 'in' || r.status === 'maybe')).map((r) => r.workId));
    const drafts = live.size < maxWorks
      ? works.filter((w) => w.entry_mode === 'form' && w.status === 'draft' && !live.has(Number(w.id))).map((w) => ({ id: Number(w.id), title: w.title, draft: true }))
      : [];
    return {
      personId: Number(p.id),
      name: personName(p),
      rows: o.rows,
      addable: [...o.addable.map((id) => ({ id, title: titleOf.get(id) ?? '' })), ...drafts],
    };
  });
}

/** 今の状態の絵（仮受付・追加分の支払い待ち＝お支払い、申込完了＝本番）。出演なしは絵を出さない */
const VIEW_ART: Record<HouseholdDetail['view'], Bw6IllustName | null> = { none: null, tentative: 'pay', complete_extra: 'pay', complete: 'stage' };

const CAST_LABEL: Record<string, string> = { in: '出演', maybe: '検討中', out: '取り消した作品', passed: '見送り' };

export default async function Bw6MyPage({ searchParams }: { searchParams: Promise<{ t?: string; from?: string; paid?: string }> }) {
  const sp = await searchParams;
  const first = await requireHouseholdByToken(one(sp.t));
  if (!first) {
    return (
      <Notice
        title="お申し込みが見つかりません"
        lines={['URLが正しいかご確認ください。マイページのURLは、こちらから再度メールで受け取れます。']}
      />
    );
  }
  if (first.household.status === 'merged') {
    // まとめ先の整理番号だけを読む（まとめ先の鍵・URL・中身は出さない）
    const into = first.household.merged_into;
    const to = into == null ? null : await getOne('SELECT ref_code FROM recital_households WHERE id = ?', [into]);
    const resendHref = await resendHrefFor(first.household.event_key);
    return (
      <Notice
        resendHref={resendHref}
        lines={[
          `ご家族のお申し込みは、整理番号 ${to ? String(to.ref_code) : ''} のマイページに1つにまとめました。新しいマイページのURLは、メールでお送りしております。`,
          '届いていない場合は、こちらから再度受け取れます。',
        ]}
      />
    );
  }

  const householdId = first.household.id;
  try {
    await markMyPageOpened(householdId, one(sp.from) === 'mail');
  } catch (e) {
    // 開いた印が書けなくてもページは出す（ログに個人の情報は出さない）
    console.error(`[recital] マイページを開いた印を書けませんでした household=${householdId}`, e instanceof Error ? e.message : String(e));
  }

  // 開いている支払いがあれば、描く前に Stripe に聞いて合わせ（払い終わっていれば入金を記録）、世帯を読み直す
  let checking = false;
  let reread: HouseholdDetail | null = null;
  const openCheckout = await getOne("SELECT id FROM recital_checkouts WHERE household_id = ? AND status = 'open' LIMIT 1", [householdId]);
  if (openCheckout) {
    try {
      await syncCardCheckout(householdId);
    } catch (e) {
      checking = true;
      console.error(`[recital] マイページでカードの入金を確かめられませんでした household=${householdId}`, e instanceof Error ? e.message : String(e));
    }
    reread = await requireHouseholdByToken(first.household.edit_token);
  }
  const d = reread ?? first;
  const h = d.household;
  const { settings, works, workById, people, hasIn, hasMaybe, phase, payState, payDue, lines, closed, canEditWorks } = await loadMyPageState(d, { checking });
  const bankView = bankViewOf(d, settings.bank_text, payDue, settings.bank_rest_from, settings.bank_rest_to);
  // ご家族を足す（段階2 Task 8）は、作品を足す・やめると同じ時だけ出す（canFamilyEdit。締切のあとは出さない。延長の世帯は延長の日まで）
  const addWorks = canEditWorks ? await listPublicWorks(h.event_key) : [];
  // スクールの都合の取りやめ・合同のあと、まだ選んでいない世帯（12/7 TARO）。返事待ちの返す分（4番）があれば「ご返金を受ける」、無ければ「このまま続ける」
  const schoolPending = (await schoolChoicePending(householdId)) !== null;
  const schoolRefund = d.refunds
    .filter((r) => r.status === 'todo' && Number(r.waiting_reply) === 1 && Number(r.reason_no) === 4)
    .reduce((a, r) => a + Number(r.amount), 0);
  const showPaySection = payState === 'show' && !checking;
  const showChecking = checking && payState !== 'hidden';
  // 決済の画面から戻った（?paid=1）時の受付の文は、今の状態と合う時だけ（残りが無い・確認中）。
  // URL に paid=1 が残っていても、残りがあれば「払う」をふつうに出す
  const showPaidReturn = one(sp.paid) === '1' && (checking || d.money.remaining === 0);

  // 人ごとの内わけ（生きている請求の行）。人の付かない行は「ご家族」にまとめる
  const nameById = new Map(d.people.map((p) => [Number(p.id), personName(p)]));
  const groups = new Map<number | null, { label: string; amount: number }[]>();
  for (const c of d.charges) {
    if (c.status !== 'active') continue;
    const key = c.person_id == null ? null : Number(c.person_id);
    const list = groups.get(key) ?? [];
    list.push({ label: c.label, amount: Number(c.amount) });
    groups.set(key, list);
  }
  const breakdown = [
    ...d.people.filter((p) => groups.has(Number(p.id))).map((p) => ({ who: `${personName(p)}さん`, items: groups.get(Number(p.id))! })),
    ...[...groups.entries()]
      .filter(([k]) => k === null || !nameById.has(k))
      .map(([, items]) => ({ who: 'ご家族', items })),
  ];
  const lastPayment = [...d.payments].reverse().find((p) => Number(p.amount) > 0) ?? null;

  // MOCCHIN（別建て）の出演：見るだけの1行。家庭の操作（足す・やめる・全部やめる）には入れない
  const separateIds = new Set(works.filter((w) => w.fee_type === 'separate').map((w) => Number(w.id)));
  const activeIdSet = new Set(people.map((p) => Number(p.id)));
  const mocchinRows = hasMocchinCast(d.casts, activeIdSet)
    ? d.casts
      .filter((c) => c.source === 'mocchin' && c.status === 'in' && activeIdSet.has(Number(c.person_id)) && workById.get(Number(c.work_id))?.status !== 'dropped')
      .map((c) => ({ id: Number(c.id), who: nameById.get(Number(c.person_id)) ?? '', title: workById.get(Number(c.work_id))?.title ?? '' }))
    : [];
  const regularLive = d.casts.some((c) => activeIdSet.has(Number(c.person_id)) && !separateIds.has(Number(c.work_id))
    && workById.get(Number(c.work_id))?.status !== 'dropped' && (c.status === 'in' || c.status === 'maybe'));
  const birthdayPeople = people
    .filter((p) => p.birthday == null && d.casts.some((c) => Number(c.person_id) === Number(p.id) && c.source === 'mocchin'))
    .map((p) => ({ id: Number(p.id), name: personName(p) }));

  const lineUrl = settings.line_url;
  const lineButton = lineUrl ? (
    <a href={lineUrl} target="_blank" rel="noreferrer noopener" className={linkBtnCls}>
      公式LINE
    </a>
  ) : null;

  return (
    <Bw6Page>
      <header className="bg-navy-700 px-4 pb-5 pt-5 text-white">
        <p className="text-sm font-bold text-brand-300">BOOM WOP vol.6</p>
        <h1 className="mt-1 text-3xl font-black">マイページ</h1>
        <p className="mt-1 text-sm text-white/80">お申し込み内容とお支払い状況をご確認いただけます。</p>
      </header>
    <main className="space-y-8 px-4 pt-5 text-navy-700">
      {schoolPending && <SchoolChoice token={h.edit_token} refundAmount={schoolRefund} totalAfter={d.money.total} canMove={canEditWorks} />}
      <MoneyBox
        refCode={h.ref_code}
        viewLabel={householdViewLabel(d.view, d.money.remaining).replace('申込完了', 'お申し込み完了')}
        lines={lines}
        money={d.money}
        breakdown={breakdown}
        lastPaid={lastPayment ? { method: lastPayment.method, paidOn: lastPayment.paid_on } : null}
        manyPeople={people.length > 1}
        hasMaybe={hasMaybe}
        payText={showChecking ? CARD_CHECKING_TEXT : payAreaText(payState, settings.pay_open_at)}
        art={VIEW_ART[d.view]}
      >
        {showPaidReturn && (
          <p className="rounded-xl border border-sand-300 bg-sand-100 px-4 py-3 text-base font-bold leading-relaxed text-navy-700">{CARD_PAID_RETURN_TEXT}</p>
        )}
        {showPaySection && (
          <PaySection
            token={h.edit_token}
            remaining={d.money.remaining}
            toldAmount={h.bank_told_at == null ? null : Number(h.bank_told_amount ?? 0)}
            bank={bankView.guide}
            payMethod={h.pay_method}
            progress={bankView.progress}
            today={bankView.today}
            cardOn={cardPayOn(settings)}
          />
        )}
      </MoneyBox>

      {/* つぎにやること：払える時は上の「お支払いへ進む」。払う物が無く作品を変えられる時は、お申し込み内容へ */}
      {!showPaySection && canEditWorks && (
        <a href="#works" className={BW6_BTN_SECONDARY}>
          出演作品の追加・取り消し
        </a>
      )}

      <section id="works" className="scroll-mt-4">
        <Bw6Heading sub="出演作品の追加・取り消しは、こちらから行えます。">お申し込み内容</Bw6Heading>
        <div className={`${boxCls} space-y-4`}>
        {closed.length > 0 && (
          <div className={noticeCls}>
            {closed.map((l, i) => (
              <p key={i}>{l}</p>
            ))}
          </div>
        )}
        {phase === 'suspended' && <p className={noticeCls}>ただいま受付を一時停止しております。再開までお待ちください。</p>}
        {canEditWorks && (
          <WorkEditor
            token={h.edit_token}
            people={workEditorPeople(d, people, works, settings.max_works_per_person)}
            catalog={addWorks}
            maxWorks={settings.max_works_per_person}
            paid={d.money.paid}
            total={d.money.total}
            remaining={d.money.remaining}
          />
        )}
        {/* 全部やめる（段階2 Task 9・K11）：払う前の世帯だけ。払ったあとは、その人の最後の「出る」の行に公式LINEの文（WorkEditor の lineOnly・K222） */}
        {canEditWorks && (hasIn || hasMaybe) && regularLive && d.money.paid <= 0 && <WithdrawAll token={h.edit_token} />}
        {!canEditWorks && people.map((p) => {
          const casts = d.casts
            .filter((c) => Number(c.person_id) === Number(p.id) && workById.has(Number(c.work_id)) && !separateIds.has(Number(c.work_id)))
            .sort((a, b) => {
              const wa = workById.get(Number(a.work_id))!;
              const wb = workById.get(Number(b.work_id))!;
              return wa.sort_order - wb.sort_order || wa.id - wb.id;
            });
          return (
            <div key={p.id}>
              <p className="font-bold">{personName(p)}さん</p>
              <ul className="mt-1 space-y-1 text-sm">
                {casts.map((c) => {
                  const w = workById.get(Number(c.work_id))!;
                  const dropped = w.status === 'dropped';
                  const faded = !dropped && (c.status === 'out' || c.status === 'passed');
                  return (
                    <li key={c.id} className={`flex justify-between gap-3 ${faded ? 'opacity-50' : ''}`}>
                      <span>{w.title}</span>
                      <span className="shrink-0 font-bold">{dropped ? 'スクールの都合により中止となりました' : CAST_LABEL[c.status] ?? ''}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
        {mocchinRows.length > 0 && (
          <div className="space-y-1 rounded-xl border border-sand-200 px-4 py-3 text-sm">
            {mocchinRows.map((r) => (
              <p key={r.id} className="flex justify-between gap-3">
                <span>{r.who}さん　{r.title}</span>
                <span className="shrink-0 font-bold">{CAST_LABEL.in}</span>
              </p>
            ))}
            <p className="font-bold">{MOCCHIN_MY_LINE}</p>
          </div>
        )}
        </div>
      </section>

      {birthdayPeople.length > 0 && phase !== 'suspended' && <MocchinBirthday token={h.edit_token} people={birthdayPeople} />}

      {canEditWorks && (
        <section>
          <Bw6Heading sub="ごきょうだい・ご家族も、このお申し込みにまとめてご登録いただけます。">ご家族の追加</Bw6Heading>
          <div className={`${boxCls} space-y-4`}>
          <FamilyAddForm
            token={h.edit_token}
            works={addWorks}
            maxWorks={settings.max_works_per_person}
            tshirtSizes={settings.tshirt_sizes}
            todayYmd={todayJst()}
            changeCloseAt={settings.change_close_at}
          />
          </div>
        </section>
      )}

      <InstaEditor
        token={h.edit_token}
        people={people.map((p) => ({ id: Number(p.id), name: personName(p), insta: p.insta_handle }))}
        readOnly={phase === 'suspended'}
      />

      <section>
        <Bw6Heading>お申し込みの流れ</Bw6Heading>
        <Bw6MoneySteps changeCloseLabel={slashDate(settings.change_close_at)} payDueLabel={slashDate(payDue)} cardOn={cardPayOn(settings)} />
      </section>

      <section>
        <Bw6Heading>お問い合わせ</Bw6Heading>
        <div className={`${boxCls} space-y-3`}>
          <p className="text-base leading-relaxed">{cardPayOn(settings) ? 'クレジットカード・銀行振込のいずれも難しい場合は、公式LINEでご相談ください。' : '銀行振込が難しい場合は、公式LINEでご相談ください。'}</p>
          {lineButton}
        </div>
      </section>

      {/* ホーム画面に追加（12/3 TARO）。初めて開いた時の案内と同じ物を、いつでも開けるボタン */}
      <section>
        <HomeScreenGuide />
      </section>
    </main>
    </Bw6Page>
  );
}
