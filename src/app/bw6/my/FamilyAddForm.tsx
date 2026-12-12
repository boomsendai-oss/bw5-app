'use client';

// BW6 発表会のマイページの「ご家族を足す」（段階2 Task 8。設計書 2549〜2562行・2259行）。
// 入れる物は申込フォームの画面2〜4と同じ（姓・名／セイ・メイ／生年月日／インスタ／出演作品（＋で追加）／Tシャツ）。見た目も申込フォームの部品にそろえる。
// 順は「えらぶ → 金額を見る（previewFamilyAddAction・書かない）→ 決定」。通すかどうかの確かめは全部サーバ（ここは見せ方だけ）。
// 二度押しは、ここでボタンを止めるのと、サーバの applyFamilyAdd（同じ人がもういれば前の結果を返す）の2つで守る。
// サーバのファイルの型は import type で読む。
import { BW6_GLOSS_TEAL } from '@/components/recital/Bw6Look';
import { useRef, useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { PublicWork } from '@/lib/recitalFamilyDb';
import { laterAddLine, orderedWorkIds, toKatakana } from '@/lib/recitalEntryForm';
import { yenJa } from '@/lib/recitalPublic';
import { RECITAL_INPUT_CLS } from '@/components/recital/inputCls';
import { TshirtPurpose, TshirtSizeChartButton } from '@/components/recital/TshirtGuide';
import { ChosenWorkCard, WorkAddPicker } from '@/components/recital/WorkAddPicker';
import { previewFamilyAddAction, saveFamilyAddAction, type FamilyAddInput } from './actions';

const btnPrimary = `block w-full rounded-2xl px-4 py-4 text-center text-lg font-black ${BW6_GLOSS_TEAL}`;
const btnSecondary = 'block w-full rounded-xl border-2 border-navy-700 bg-white px-4 py-3 text-center text-base font-bold text-navy-700 disabled:opacity-40';
const msgCls = 'rounded-xl border border-sand-300 bg-sand-100 px-4 py-3 text-base font-bold leading-relaxed text-navy-700';
const stopCls = 'rounded-xl border-2 border-brand-600 bg-brand-50 p-4 text-sm font-bold leading-relaxed text-navy-700';
const errCls = 'mt-1 block text-sm font-bold text-red-700';
const FAMILY_BEST_LINE = 'ご家族の中で、最もお得になる組み合わせで計算しています。';
const FAILED = '処理できませんでした。もう一度お試しください。';
// 家庭に見える文（仮。12/8 に TARO が見る）
const DONE_TEXT = 'ご家族を追加しました。変更内容の控えをメールでお送りします。';
const REPLAY_TEXT = 'ご家族は、すでに追加されています。';

type Choice = 'in' | 'out';
type Preview = { totalBefore: number; totalAfter: number; remainingAfter: number };
type Draft = { lastName: string; firstName: string; lastKana: string; firstKana: string; birthday: string; instaHandle: string; tshirtSize: string | null; works: Record<number, Choice>; workOrder: number[] };

const EMPTY: Draft = { lastName: '', firstName: '', lastKana: '', firstKana: '', birthday: '', instaHandle: '', tshirtSize: null, works: {}, workOrder: [] };

function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-sm font-bold text-navy-700">{label}</span>
      {hint && <span className="mt-0.5 block text-xs leading-relaxed text-navy-700">{hint}</span>}
      <span className="mt-1 block">{children}</span>
      {error && <span className={errCls}>{error}</span>}
    </label>
  );
}

export function FamilyAddForm(props: { token: string; works: PublicWork[]; maxWorks: number; tshirtSizes: string[]; todayYmd: string; changeCloseAt: string }) {
  const { token, works, maxWorks, tshirtSizes, todayYmd, changeCloseAt } = props;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<Draft>(EMPTY);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [samePerson, setSamePerson] = useState(false);
  const [confirmSame, setConfirmSame] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const saving = useRef(false);

  // 中身を変えたら、出した金額・同じ人の確かめ・チェックは消す（古い金額や別の人へのチェックで決定させない）
  const update = (f: (x: Draft) => Draft) => {
    setD(f);
    setPreview(null);
    setSamePerson(false);
    setConfirmSame(false);
    setError(null);
    setDone(null);
  };
  const chosenIds = orderedWorkIds(d.works, d.workOrder);
  const chosen = chosenIds.length;
  const setWork = (id: number, v: Choice) => {
    // 足した順に「○作品目」と並べる。前に出た作品の赤い文は消す
    update((y) => {
      const order = orderedWorkIds(y.works, y.workOrder).filter((x) => x !== id);
      return { ...y, works: { ...y.works, [id]: v }, workOrder: v === 'in' ? [...order, id] : order };
    });
    setFieldErrors((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'works')));
  };
  const input = (): FamilyAddInput => ({
    lastName: d.lastName.trim(), firstName: d.firstName.trim(), lastKana: toKatakana(d.lastKana).trim(), firstKana: toKatakana(d.firstKana).trim(),
    birthday: d.birthday, instaHandle: d.instaHandle.trim() === '' ? null : d.instaHandle.trim(), tshirtSize: tshirtSizes.length > 0 ? d.tshirtSize : null,
    works: Object.entries(d.works).filter(([, v]) => v === 'in').map(([id]) => ({ workId: Number(id), status: 'in' as const })),
  });
  const showFail = (r: { code: string; message: string; fieldErrors?: Record<string, string> }) => {
    if (r.code === 'same_person') { setSamePerson(true); setError(null); return; }
    setFieldErrors(r.fieldErrors ?? {});
    setError(r.message);
  };

  const look = () => {
    setError(null);
    setPreview(null);
    setFieldErrors({});
    startTransition(async () => {
      try {
        const r = await previewFamilyAddAction(token, input(), confirmSame);
        if (!r.ok) { showFail(r); return; }
        setPreview({ totalBefore: r.totalBefore, totalAfter: r.totalAfter, remainingAfter: r.remainingAfter });
      } catch {
        setError(FAILED);
      }
    });
  };

  const save = () => {
    if (saving.current) return;
    saving.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const r = await saveFamilyAddAction(token, input(), confirmSame);
        if (!r.ok) { setPreview(null); showFail(r); return; }
        setD(EMPTY);
        setPreview(null);
        setSamePerson(false);
        setConfirmSame(false);
        // 二度押しの2回目（replay）は足していないので、控えの文は出さない
        setDone(r.replay ? REPLAY_TEXT : DONE_TEXT);
        setOpen(false);
        router.refresh();
      } catch {
        setError(FAILED);
      } finally {
        saving.current = false;
      }
    });
  };

  if (!open) {
    return (
      <div className="space-y-3">
        {done && <p className={msgCls}>{done}</p>}
        <button type="button" className={btnSecondary} onClick={() => { setOpen(true); setDone(null); }}>
          ご家族を追加する
        </button>
      </div>
    );
  }

  const [by = '', bm = '', bd = ''] = d.birthday ? d.birthday.split('-') : [];
  const setBirth = (part: 0 | 1 | 2, v: string) => {
    const parts = [by, bm, bd];
    parts[part] = v;
    update((x) => ({ ...x, birthday: parts.every((s) => s === '') ? '' : parts.join('-') }));
  };
  const thisYear = Number(todayYmd.slice(0, 4));
  const years = Array.from({ length: 91 }, (_, i) => String(thisYear - i));
  const kanaInput = (value: string, onChange: (v: string) => void, placeholder: string) => (
    <input type="text" className={RECITAL_INPUT_CLS} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} onBlur={(e) => onChange(toKatakana(e.target.value))} />
  );
  const fe = (k: string) => fieldErrors[k];

  return (
    <div className="space-y-4">
      <p className="text-xs">パンフレットとエンドロールに掲載します</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="姓" error={fe('lastName')}>
          <input type="text" className={RECITAL_INPUT_CLS} value={d.lastName} onChange={(e) => update((x) => ({ ...x, lastName: e.target.value }))} />
        </Field>
        <Field label="名" error={fe('firstName')}>
          <input type="text" className={RECITAL_INPUT_CLS} value={d.firstName} onChange={(e) => update((x) => ({ ...x, firstName: e.target.value }))} />
        </Field>
        <Field label="セイ" error={fe('lastKana')}>
          {kanaInput(d.lastKana, (v) => update((x) => ({ ...x, lastKana: v })), 'ヤマダ')}
        </Field>
        <Field label="メイ" error={fe('firstKana')}>
          {kanaInput(d.firstKana, (v) => update((x) => ({ ...x, firstKana: v })), 'ハナコ')}
        </Field>
      </div>
      <div>
        <span className="block text-sm font-bold">生年月日</span>
        <div className="mt-1 grid grid-cols-[2fr_1fr_1fr] gap-2">
          <select aria-label="年" className={RECITAL_INPUT_CLS} value={by} onChange={(e) => setBirth(0, e.target.value)}>
            <option value="">年</option>
            {years.map((y) => <option key={y} value={y}>{y}年</option>)}
          </select>
          <select aria-label="月" className={RECITAL_INPUT_CLS} value={bm} onChange={(e) => setBirth(1, e.target.value)}>
            <option value="">月</option>
            {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((m) => <option key={m} value={m}>{Number(m)}月</option>)}
          </select>
          <select aria-label="日" className={RECITAL_INPUT_CLS} value={bd} onChange={(e) => setBirth(2, e.target.value)}>
            <option value="">日</option>
            {Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0')).map((x) => <option key={x} value={x}>{Number(x)}日</option>)}
          </select>
        </div>
        <p className="mt-1 text-xs">生年月日は、学年別の名簿、控室の割り当て、会員情報の確認に使用します</p>
        {fe('birthday') && <p className={errCls}>{fe('birthday')}</p>}
      </div>
      <Field label="Instagram（任意）" hint="お子さまのアカウントがない場合は、保護者の方のアカウントでも構いません（どなたのアカウントかを添えてください）。">
        <input type="text" autoCapitalize="none" autoCorrect="off" className={RECITAL_INPUT_CLS} value={d.instaHandle} placeholder="@boom_sendai（母）" onChange={(e) => update((x) => ({ ...x, instaHandle: e.target.value }))} />
      </Field>

      <div className="space-y-2">
        <span className="block text-sm font-bold">出演作品の選択（お1人{maxWorks}作品まで）</span>
        <p className="text-xs leading-relaxed">{laterAddLine(changeCloseAt)}</p>
        {/* 12/12 TARO：申込フォームと同じ「＋ → 曜日 → 一覧 → ○作品目」 */}
        {chosenIds.map((id, i) => (
          <ChosenWorkCard key={id} label={`${i + 1}作品目`} work={works.find((w) => w.id === id)} onRemove={() => setWork(id, 'out')} />
        ))}
        <WorkAddPicker
          works={works}
          isAdded={(id) => d.works[id] === 'in'}
          onAdd={(id) => setWork(id, 'in')}
          addLabel={chosen === 0 ? '出演する作品を追加する' : `${chosen + 1}作品目を追加する`}
          limitText={chosen >= maxWorks ? `お1人${maxWorks}作品までです。` : null}
        />
        {fe('works') && <p className={errCls}>{fe('works')}</p>}
      </div>

      {tshirtSizes.length > 0 && (
        <div className="space-y-2">
          <span className="block text-sm font-bold text-navy-700">Tシャツ</span>
          <TshirtPurpose className="text-xs" />
          <TshirtSizeChartButton />
          <Field label="Tシャツのサイズ" error={fe('tshirtSize')}>
            <select className={RECITAL_INPUT_CLS} value={d.tshirtSize ?? ''} onChange={(e) => update((x) => ({ ...x, tshirtSize: e.target.value === '' ? null : e.target.value }))}>
              <option value="">あとで選ぶ</option>
              {tshirtSizes.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
        </div>
      )}

      {samePerson && (
        <div className={stopCls}>
          <p>同じお名前・生年月日のお申し込みがすでにあります。ご家族がお申し込み済みでないか、ご確認ください。</p>
          <label className="mt-3 flex items-center gap-3">
            <input type="checkbox" className="h-5 w-5 accent-navy-700" checked={confirmSame} onChange={(e) => { setConfirmSame(e.target.checked); setPreview(null); }} />
            このまま進む
          </label>
        </div>
      )}
      {error && <p className={msgCls}>{error}</p>}

      {!preview && (
        <button type="button" className={btnSecondary} disabled={busy || chosen === 0 || (samePerson && !confirmSame)} onClick={look}>
          追加後の金額を確認する
        </button>
      )}
      {preview && (
        <div className="space-y-3 rounded-xl border border-sand-300 bg-sand-100 p-4 text-navy-700">
          <p className="text-base font-bold">ご家族の合計　{yenJa(preview.totalBefore)} → {yenJa(preview.totalAfter)}</p>
          <p className="text-base font-bold">追加後のお支払い残額　{yenJa(preview.remainingAfter)}</p>
          <p className="text-xs">{FAMILY_BEST_LINE}</p>
          <button type="button" className={btnPrimary} disabled={busy} onClick={save}>
            決定する
          </button>
        </div>
      )}
      <button type="button" className="block w-full text-center text-sm font-bold text-navy-700 underline" disabled={busy} onClick={() => { setOpen(false); setD(EMPTY); setPreview(null); setSamePerson(false); setConfirmSame(false); setError(null); setFieldErrors({}); }}>
        キャンセル
      </button>
    </div>
  );
}
