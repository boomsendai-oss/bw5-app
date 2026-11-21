// スタッフ：BW6 発表会の「代わりに申し込む」（段階2 Task 20。設計書 1906・2387・4796行、K74・K93、裁定 R-125・H8）。
// 教室で家庭の人と一緒に入れる・締切のあと（2/1 から）の新しい世帯のただ1つの入口。欄の並びは申込フォーム（/bw6/entry）のまま。
// できた世帯は世帯の画面へ（「マイページのURLを写す」で紙か LINE で渡す）。
// 個人情報を入れるので、proxy の cookie の確認に加えてセッションを本検証する（規約4.5）。?ev= は pickStaffEventKey で決まった3つだけ。
import { redirect } from 'next/navigation';
import StaffPageHeader from '@/components/StaffPageHeader';
import { isAuthorizedServer } from '@/lib/eventAuth';
import { RECITAL_EVENT, entryPhase, pickStaffEventKey, type EntryPhase, type RecitalSettings } from '@/lib/recital';
import { getRecitalSettings, listWorks } from '@/lib/recitalDb';
import { isSelectable } from '@/lib/recitalEntryDb';
import StaffEntryForm, { type StaffEntryWork } from './StaffEntryForm';

export const dynamic = 'force-dynamic';
// この画面のボタンの処理（お金が変わったあとの仕事・メールの待ちの積み）が、ふつうの時間で切れないように（Server Action はこの画面の時間を使う）
export const maxDuration = 60;

/** 今の受付の状態（時刻を読むのはここだけ。描画の中で Date.now を呼ばない） */
function phaseNow(s: RecitalSettings): EntryPhase {
  return entryPhase(s, Date.now());
}

export default async function StaffEntryNewPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await isAuthorizedServer())) redirect('/staff/events/login');
  const sp = await props.searchParams;
  const ev = pickStaffEventKey(Array.isArray(sp.ev) ? sp.ev[0] : sp.ev);
  const [settings, works] = await Promise.all([getRecitalSettings(ev), listWorks(ev)]);
  const phase = phaseNow(settings);
  // 選べる作品はスタッフの縛り（entry_mode が form・staff、status が open・fixed）。判定は recitalEntryDb の isSelectable だけ
  const choices: StaffEntryWork[] = works
    .filter((w) => isSelectable(w, 'staff'))
    .map((w) => ({ id: Number(w.id), workCode: String(w.work_code), title: String(w.title), staffOnly: w.entry_mode === 'staff' }));

  return (
    <div>
      <StaffPageHeader
        title="代わりに申し込む"
        description="家庭の人と一緒に入れる・締切のあとの新しい世帯"
        backHref={`/staff/bw6/entries?ev=${encodeURIComponent(ev)}`}
        backLabel="申込の一覧"
      />
      <div className="mx-auto max-w-2xl space-y-4 p-4">
        {ev !== RECITAL_EVENT.live && (
          <p className="rounded-lg border border-navy-200 bg-navy-50 px-3 py-2 text-sm text-navy-700">試しの発表会（{ev}）に入れます。</p>
        )}
        {phase === 'suspended' ? (
          <p className="rounded-lg border border-sand-300 bg-sand-50 px-3 py-2 text-sm font-bold text-navy-700">
            いまは受付を止めています（設定の「受付を止める」）。止めている間は、代わりの申込もできません。
          </p>
        ) : (
          <>
            {phase !== 'open' && (
              <p className="rounded-lg border border-sand-300 bg-sand-50 px-3 py-2 text-sm text-navy-700">
                受付の期間の外です。ここから入れた申込は「決まりの外」として記録に残ります（TARO か KEIKO が決めた物だけ入れてください）。
              </p>
            )}
            <StaffEntryForm
              ev={ev}
              works={choices}
              afterClose={phase === 'closed'}
              settings={{
                tshirtSizes: settings.tshirt_sizes,
                maxWorks: settings.max_works_per_person,
                minSelfApplyAge: settings.min_self_apply_age,
                privacyText: settings.privacy_text,
                consentItems: settings.consent_items,
              }}
            />
          </>
        )}
      </div>
    </div>
  );
}
