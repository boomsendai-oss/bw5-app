'use client';

// BW6 発表会のスタッフの世帯の画面のお金のボタン：「手で入金を記録」（現金／調整）と、返す分の行の「返す分を取り消す」、
// 「お支払い」の欄の「振り込みましたの印を付ける」（Task 23）。
// 段階2 Task 7：出演とりやめ（WithdrawPanel）・取りやめを戻す・返金を記録・返す分を作る（6番）・この世帯は待つ・延長。
// 振込は選べない（「見てほしい入金」から当てる）。入金の記録は消さない。まちがいはマイナスの調整で打ち消す（5-6）。
// 2段階＋名前を選ぶ（confirm() のダイアログは使わない）。入力欄は文字色と下地色を両方決める（CLAUDE.md 11）。
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import StaffNamePicker from '@/components/recital/StaffNamePicker';
import { RECITAL_INPUT_CLS } from '@/components/recital/inputCls';
import {
  cancelRefundAction, exceptionRefundAction, resolveWaitingRefundAction, markBankToldByStaffAction, recordManualPaymentAction, recordRefundDoneAction,
  setExtendAction, setWaitAction, undoWithdrawAction, withdrawAction,
} from './actions';

const BTN_MAIN = 'rounded-lg bg-brand-600 px-4 py-2 font-bold text-white disabled:opacity-50';
const BTN_SUB = 'rounded-lg border border-sand-300 bg-white px-4 py-2 text-navy-700 disabled:opacity-50';
const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;

const PAID_MAIL_NAME: Record<string, string> = {
  complete: '「申込完了」',
  extra_complete: '「追加分のお支払い完了」',
  remaining: '「あと◯円のお知らせ」',
};
const PAID_MAIL_STATUS: Record<string, string> = {
  waiting: '待ち（あとで送られます）',
  failed: '失敗（送れませんでした）',
  duplicate: '重複（もう送ってあります）',
};

/** 入金のあとのメールの結果の文。「送りました」と言うのは sent の時だけ */
function paidMailText(mail: { kind: string; status: string } | null): string {
  if (!mail) return '';
  const name = PAID_MAIL_NAME[mail.kind] ?? mail.kind;
  if (mail.status === 'sent') return `${name}のメールを送りました。`;
  return `${name}のメール：${PAID_MAIL_STATUS[mail.status] ?? mail.status}`;
}

/** 金額の欄の字 → 整数（調整はマイナスも）。読めなければ NaN */
function parseAmount(s: string): number {
  const t = s.normalize('NFKC').replace(/[,\s円]/g, '');
  return /^-?\d+$/.test(t) ? Number(t) : NaN;
}

export default function MoneyButtons(props: { householdId: number; remaining: number; today: string }) {
  const { householdId, remaining, today } = props;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [method, setMethod] = useState<'cash' | 'adjust'>('cash');
  const [paidOn, setPaidOn] = useState(today);
  const [amountText, setAmountText] = useState('');
  const [memo, setMemo] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, startTransition] = useTransition();

  const amount = parseAmount(amountText);
  const partial = Number.isInteger(amount) && amount > 0 && amount < remaining;
  const edit = <T,>(set: (v: T) => void) => (v: T) => { set(v); setConfirming(false); };
  const reset = () => {
    setOpen(false); setConfirming(false); setMethod('cash'); setPaidOn(today); setAmountText(''); setMemo(''); setError('');
  };

  const toConfirm = () => {
    if (!Number.isInteger(amount)) { setError('金額を整数で入れてください'); return; }
    if (method === 'cash' && amount < 1) { setError('現金は1円以上で入れてください'); return; }
    if (method === 'adjust' && amount === 0) { setError('調整は0でない金額を入れてください'); return; }
    if (paidOn === '' || paidOn > today) { setError('日を確かめてください（先の日は入れられません）'); return; }
    if (method === 'adjust' && memo.trim() === '') { setError('調整はメモを入れてください'); return; }
    if (!name) { setError('名前を選んでください'); return; }
    setError('');
    setConfirming(true);
  };

  const go = () => {
    startTransition(async () => {
      const r = await recordManualPaymentAction(householdId, { method, amount, paidOn, memo }, name);
      if (!r.ok) { setError(r.error); setConfirming(false); return; }
      reset();
      setMsg(`記録しました。${paidMailText(r.mail)}`);
      router.refresh();
    });
  };

  return (
    <div className="rounded-lg border border-sand-200 bg-white p-3 text-navy-700">
      {!open ? (
        <button type="button" onClick={() => { setOpen(true); setMsg(''); }} className={BTN_SUB}>手で入金を記録</button>
      ) : (
        <div className="space-y-3">
          <h3 className="font-bold">手で入金を記録</h3>
          <p className="text-xs text-sand-700">振込は『見てほしい入金』から当てます（ここでは選べません）。</p>
          <fieldset className="flex flex-wrap gap-4 text-sm">
            <legend className="sr-only">払い方</legend>
            {(['cash', 'adjust'] as const).map((m) => (
              <label key={m} className="flex items-center gap-2">
                <input type="radio" name="manual-method" checked={method === m} onChange={() => edit(setMethod)(m)} className="h-4 w-4 accent-brand-600" />
                {m === 'cash' ? '現金' : '調整'}
              </label>
            ))}
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              日
              <input type="date" value={paidOn} max={today} onChange={(e) => edit(setPaidOn)(e.target.value)} className={`${RECITAL_INPUT_CLS} mt-1`} />
            </label>
            <label className="block text-sm">
              金額（円）
              <input
                type="text"
                inputMode={method === 'adjust' ? 'text' : 'numeric'}
                value={amountText}
                onChange={(e) => edit(setAmountText)(e.target.value)}
                placeholder={method === 'adjust' ? '例：-26500' : '例：26500'}
                className={`${RECITAL_INPUT_CLS} mt-1`}
              />
            </label>
          </div>
          {method === 'adjust' && <p className="text-xs text-sand-700">打ちまちがいは、同じ額をマイナスで入れて打ち消します。</p>}
          <label className="block text-sm">
            メモ{method === 'adjust' ? '（調整は必須）' : '（任意）'}
            <input type="text" value={memo} onChange={(e) => edit(setMemo)(e.target.value)} className={`${RECITAL_INPUT_CLS} mt-1`} />
          </label>
          {partial && (
            <p className="rounded-lg border border-sand-300 bg-sand-50 px-3 py-2 text-sm font-bold text-navy-800">
              一部だけの入金です。ご家庭には『追加分 {yen(remaining - amount)}のお支払い待ち』と出ます。
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <StaffNamePicker value={name} onChange={edit(setName)} />
            {!confirming ? (
              <button type="button" onClick={toConfirm} className={BTN_MAIN}>記録する</button>
            ) : (
              <button type="button" onClick={go} disabled={pending} className={BTN_MAIN}>
                はい、{method === 'cash' ? '現金' : '調整'} {yen(amount)}を記録する
              </button>
            )}
            <button type="button" onClick={reset} disabled={pending} className={BTN_SUB}>やめる</button>
          </div>
        </div>
      )}
      {error && <p className="mt-2 text-sm font-bold text-red-700">{error}</p>}
      {msg && <p className="mt-2 text-sm font-bold text-navy-700">{msg}</p>}
    </div>
  );
}

const RESOLVE_LABEL = { swap: '入れ替えにする', refund: '返金にする' } as const;
const RESOLVE_NOTE = {
  swap: 'この返す分を取り消します（理由「入れ替えを選んだ」）。お金は「お支払いずみの分」として残ります。家庭が選んだ作品は「代わりに直す」で足してください。',
  refund: '返事待ちを外します。返したあとに「返金を記録」を押してください。',
} as const;

/** 返事待ちの返す分（スクールの都合の4番）の横の「入れ替えにする」「返金にする」。名前・2段階（段階2 Task 21） */
export function ResolveRefundButtons({ householdId, refundId }: { householdId: number; refundId: number }) {
  const router = useRouter();
  const [choice, setChoice] = useState<'swap' | 'refund' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const close = () => { setChoice(null); setConfirming(false); setError(''); };
  const toConfirm = () => {
    if (!name) { setError('名前を選んでください'); return; }
    setError('');
    setConfirming(true);
  };
  const go = () => {
    if (!choice) return;
    startTransition(async () => {
      const r = await resolveWaitingRefundAction(householdId, refundId, choice, name);
      if (!r.ok) { setError(r.error); setConfirming(false); return; }
      close();
      router.refresh();
    });
  };
  if (!choice) {
    return (
      <>
        {(['swap', 'refund'] as const).map((c) => (
          <button key={c} type="button" onClick={() => setChoice(c)} className="rounded-md border border-sand-300 bg-white px-3 py-1 text-sm text-navy-700">
            {RESOLVE_LABEL[c]}
          </button>
        ))}
      </>
    );
  }
  return (
    <div className="mt-2 w-full space-y-2 rounded-lg bg-sand-50 p-3 text-navy-700">
      <p className="text-xs text-sand-700">{RESOLVE_NOTE[choice]}</p>
      <div className="flex flex-wrap items-center gap-2">
        <StaffNamePicker value={name} onChange={(v) => { setName(v); setConfirming(false); }} />
        {!confirming ? (
          <button type="button" onClick={toConfirm} className={BTN_MAIN}>{RESOLVE_LABEL[choice]}</button>
        ) : (
          <button type="button" onClick={go} disabled={pending} className={BTN_MAIN}>はい、{RESOLVE_LABEL[choice]}</button>
        )}
        <button type="button" onClick={close} disabled={pending} className={BTN_SUB}>やめる</button>
      </div>
      {error && <p className="text-sm font-bold text-red-700">{error}</p>}
    </div>
  );
}

/** 返す分（todo）の行の横の「返す分を取り消す」。理由必須・名前・2段階 */
export function RefundCancelButton({ householdId, refundId }: { householdId: number; refundId: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const close = () => { setOpen(false); setConfirming(false); setReason(''); setError(''); };
  const toConfirm = () => {
    if (reason.trim() === '') { setError('理由を入れてください'); return; }
    if (!name) { setError('名前を選んでください'); return; }
    setError('');
    setConfirming(true);
  };
  const go = () => {
    startTransition(async () => {
      const r = await cancelRefundAction(householdId, refundId, reason, name);
      if (!r.ok) { setError(r.error); setConfirming(false); return; }
      close();
      router.refresh();
    });
  };
  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} className="rounded-md border border-sand-300 bg-white px-3 py-1 text-sm text-navy-700">返す分を取り消す</button>;
  }
  return (
    <div className="mt-2 w-full space-y-2 rounded-lg bg-sand-50 p-3">
      <label className="block text-sm text-navy-700">
        理由（必須）
        <input type="text" value={reason} onChange={(e) => { setReason(e.target.value); setConfirming(false); }} className={`${RECITAL_INPUT_CLS} mt-1`} />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <StaffNamePicker value={name} onChange={(v) => { setName(v); setConfirming(false); }} />
        {!confirming ? (
          <button type="button" onClick={toConfirm} className={BTN_MAIN}>取り消す</button>
        ) : (
          <button type="button" onClick={go} disabled={pending} className={BTN_MAIN}>はい、この返す分を取り消す</button>
        )}
        <button type="button" onClick={close} disabled={pending} className={BTN_SUB}>やめる</button>
      </div>
      {error && <p className="text-sm font-bold text-red-700">{error}</p>}
    </div>
  );
}

/**
 * 「振り込みましたの印を付ける」（Task 23・D5 2-20）。家庭の「振り込みました」と同じ3つの欄（お振込みの日・お名前・金額）＋名前を選ぶ・2段階。
 * 初めの値：日＝今日・お名前＝空・金額＝今の残り（印があればその値）。印があるときは日・お名前・金額を直す（押した時・押した人は変わらない）。
 */
export function BankToldButton(props: { householdId: number; remaining: number; toldAmount: number | null; today: string }) {
  const { householdId, remaining, toldAmount, today } = props;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [date, setDate] = useState(today);
  const [payer, setPayer] = useState('');
  const [amountText, setAmountText] = useState(String(toldAmount ?? remaining));
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, startTransition] = useTransition();
  const edit = <T,>(set: (v: T) => void) => (v: T) => { set(v); setConfirming(false); };
  const close = () => { setOpen(false); setConfirming(false); setDate(today); setPayer(''); setAmountText(String(toldAmount ?? remaining)); setError(''); };
  const amount = parseAmount(amountText);

  const toConfirm = () => {
    if (date === '' || date > today) { setError('日を確かめてください（先の日は入れられません）'); return; }
    if (payer.trim() === '') { setError('お名前を入れてください'); return; }
    if (!Number.isInteger(amount) || amount < 1) { setError('金額は1円以上の整数で入れてください'); return; }
    if (!name) { setError('名前を選んでください'); return; }
    setError('');
    setConfirming(true);
  };
  const go = () => {
    startTransition(async () => {
      const r = await markBankToldByStaffAction(householdId, { date, name: payer, amount: amountText }, name);
      if (!r.ok) { setError(r.error); setConfirming(false); return; }
      close();
      setMsg('印を付けました。ご家庭のマイページは「確認中」になります。');
      router.refresh();
    });
  };

  if (!open) {
    return (
      <div className="mt-3">
        <button type="button" onClick={() => { setOpen(true); setMsg(''); }} className={BTN_SUB}>振り込みましたの印を付ける</button>
        {msg && <p className="mt-2 text-sm font-bold text-navy-700">{msg}</p>}
      </div>
    );
  }
  return (
    <div className="mt-3 space-y-3 rounded-lg bg-sand-50 p-3 text-navy-700">
      <h3 className="font-bold">振り込みましたの印を付ける</h3>
      <p className="text-xs text-sand-700">公式LINEで「振り込みました」と連絡が来たときに付けます。付けた日から3日は、催促が行きません。</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-sm">
          お振込みの日
          <input type="date" value={date} max={today} onChange={(e) => edit(setDate)(e.target.value)} className={`${RECITAL_INPUT_CLS} mt-1`} />
        </label>
        <label className="block text-sm">
          お名前（振込依頼人名）
          <input type="text" value={payer} onChange={(e) => edit(setPayer)(e.target.value)} placeholder="4827 ヤマダ ハナコ" autoComplete="off" className={`${RECITAL_INPUT_CLS} mt-1`} />
        </label>
        <label className="block text-sm">
          金額（円）
          <input type="text" inputMode="numeric" value={amountText} onChange={(e) => edit(setAmountText)(e.target.value)} className={`${RECITAL_INPUT_CLS} mt-1`} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <StaffNamePicker value={name} onChange={edit(setName)} />
        {!confirming ? (
          <button type="button" onClick={toConfirm} className={BTN_MAIN}>印を付ける</button>
        ) : (
          <button type="button" onClick={go} disabled={pending} className={BTN_MAIN}>はい、{yen(amount)}の印を付ける</button>
        )}
        <button type="button" onClick={close} disabled={pending} className={BTN_SUB}>やめる</button>
      </div>
      {error && <p className="text-sm font-bold text-red-700">{error}</p>}
    </div>
  );
}

// =====================================================================
// 段階2 Task 7：出演とりやめ・取りやめを戻す・返金を記録・返す分を作る（6番）・この世帯は待つ・延長。
// どれも名前を選ぶ・2段階。変更の控えのメールは送らない（出演とりやめは、家庭に連絡してから押す）。ただし、出演とりやめ・戻すで合計が変わると、
// 振込を選んでいて残りがある世帯には、afterMoneyChanged から新しい金額の「お振込みのご案内」が出る（段階1の決まり。待ちに積んで15分おきの回で出す）。
// =====================================================================

type WithdrawKind = 'family' | 'unpaid' | 'other';
const WITHDRAW_KIND_LABEL: Record<WithdrawKind, string> = { family: '家庭から、やめると連絡があった', other: 'そのほか', unpaid: '未払い' };

/** 押す前の文（設計書 1897行の2つ）。入金が無い時／ある時 */
function withdrawConfirmText(names: string[], paidKept: number): string {
  const who = names.map((n) => `${n}さん`).join('・');
  return paidKept > 0
    ? `${who}の出演を取りやめます。お支払いずみの ${yen(paidKept)}は、返しません。`
    : `${who}の出演を取りやめます。請求を消します。出演料はかかりません。`;
}

/**
 * 出演とりやめ（人ごと・世帯ごと）。人を選び、理由の種類・理由・「家庭に連絡した日」・名前を入れて「確かめる」と、
 * 書かずに計算して、押す前の文と合計の前→あとを出す。「未払い」は総点検が済むまで押せない（段階2では選べない形のまま）。
 */
export function WithdrawPanel(props: { householdId: number; people: { id: number; name: string }[]; today: string }) {
  const { householdId, people, today } = props;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [kind, setKind] = useState<WithdrawKind>('family');
  const [reason, setReason] = useState('');
  const [toldOn, setToldOn] = useState(today);
  const [name, setName] = useState('');
  const [preview, setPreview] = useState<{ text: string; totalBefore: number; totalAfter: number } | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, startTransition] = useTransition();
  const edit = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPreview(null); };
  const close = () => { setOpen(false); setPicked([]); setKind('family'); setReason(''); setToldOn(today); setPreview(null); setError(''); };
  const toggle = (id: number) => edit(setPicked)(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  const names = people.filter((p) => picked.includes(p.id)).map((p) => p.name);
  const input = (dryRun: boolean) => ({ reason, reasonKind: kind, toldOn, staffName: name, dryRun });

  const check = () => {
    if (picked.length === 0) { setError('取りやめる人を選んでください'); return; }
    if (reason.trim() === '') { setError('理由を入れてください'); return; }
    if (toldOn === '' || toldOn > today) { setError('家庭に連絡した日を確かめてください（先の日は入れられません）'); return; }
    if (!name) { setError('名前を選んでください'); return; }
    setError('');
    startTransition(async () => {
      const r = await withdrawAction(householdId, picked, input(true));
      if (!r.ok) { setError(r.error); return; }
      setPreview({ text: withdrawConfirmText(names, r.paidKept), totalBefore: r.totalBefore, totalAfter: r.totalAfter });
    });
  };
  const go = () => {
    startTransition(async () => {
      const r = await withdrawAction(householdId, picked, input(false));
      if (!r.ok) { setError(r.error); setPreview(null); return; }
      close();
      setMsg('取りやめました。変更の控えは送っていません。振込を選んでいて残りがあるご家庭には、新しい金額の『お振込みのご案内』が出ます。');
      router.refresh();
    });
  };

  if (!open) {
    return (
      <div className="rounded-lg border border-sand-200 bg-white p-3 text-navy-700">
        <button type="button" onClick={() => { setOpen(true); setMsg(''); }} className={BTN_SUB}>出演とりやめ</button>
        {msg && <p className="mt-2 text-sm font-bold text-navy-700">{msg}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-3 rounded-lg border border-sand-200 bg-white p-3 text-navy-700">
      <h3 className="font-bold">出演とりやめ</h3>
      <p className="text-xs text-sand-700">家庭に連絡してから押します。払った分は返しません（返す分は作りません）。まちがえた時は「取りやめを戻す」で戻せます。</p>
      <fieldset className="space-y-1 text-sm">
        <legend className="font-bold">取りやめる人</legend>
        {people.map((p) => (
          <label key={p.id} className="flex items-center gap-2">
            <input type="checkbox" checked={picked.includes(p.id)} onChange={() => toggle(p.id)} className="h-4 w-4 accent-brand-600" />
            {p.name}
          </label>
        ))}
        {people.length > 1 && (
          <button type="button" onClick={() => edit(setPicked)(people.map((p) => p.id))} className="mt-1 rounded-md border border-sand-300 bg-white px-3 py-1 text-sm text-navy-700">
            世帯の全員を選ぶ
          </button>
        )}
      </fieldset>
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="sr-only">理由の種類</legend>
        {(['family', 'other'] as const).map((k) => (
          <label key={k} className="flex items-center gap-2">
            <input type="radio" name="withdraw-kind" checked={kind === k} onChange={() => edit(setKind)(k)} className="h-4 w-4 accent-brand-600" />
            {WITHDRAW_KIND_LABEL[k]}
          </label>
        ))}
        <label className="flex items-center gap-2 text-sand-700">
          <input type="radio" name="withdraw-kind" disabled className="h-4 w-4" />
          {WITHDRAW_KIND_LABEL.unpaid}（総点検が済んで「見てほしい入金」が0件になるまで、押せません）
        </label>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          理由（必須）
          <input type="text" value={reason} onChange={(e) => edit(setReason)(e.target.value)} className={`${RECITAL_INPUT_CLS} mt-1`} />
        </label>
        <label className="block text-sm">
          家庭に連絡した日
          <input type="date" value={toldOn} max={today} onChange={(e) => edit(setToldOn)(e.target.value)} className={`${RECITAL_INPUT_CLS} mt-1`} />
        </label>
      </div>
      {preview && (
        <div className="rounded-lg border border-sand-300 bg-sand-50 px-3 py-2 text-sm">
          <p className="font-bold text-navy-800">{preview.text}</p>
          <p className="mt-1 text-sand-700">合計 {yen(preview.totalBefore)} → {yen(preview.totalAfter)}</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <StaffNamePicker value={name} onChange={edit(setName)} />
        {!preview ? (
          <button type="button" onClick={check} disabled={pending} className={BTN_MAIN}>確かめる</button>
        ) : (
          <button type="button" onClick={go} disabled={pending} className={BTN_MAIN}>はい、取りやめる</button>
        )}
        <button type="button" onClick={close} disabled={pending} className={BTN_SUB}>やめる</button>
      </div>
      {error && <p className="text-sm font-bold text-red-700">{error}</p>}
    </div>
  );
}

/** 取りやめを戻す（withdraw の記録1つ）。名前・2段階 */
export function UndoWithdrawButton({ householdId, changeId, label }: { householdId: number; changeId: number; label: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, startTransition] = useTransition();
  const toConfirm = () => {
    if (!name) { setError('名前を選んでください'); return; }
    setError('');
    setConfirming(true);
  };
  const go = () => {
    startTransition(async () => {
      const r = await undoWithdrawAction(householdId, changeId, name);
      if (!r.ok) { setError(r.error); setConfirming(false); return; }
      setConfirming(false);
      // 見送りの日を過ぎてから戻した時、迷っていた作品は戻さない（次の朝の見送りで黙って消えるため。最後の見直し I-5）
      const skipped = r.maybeSkipped > 0 ? `迷っていた作品（${r.maybeSkipped}件）は、締切を過ぎたので戻しません。出る場合は「出る」で足してください。` : '';
      setMsg(`取りやめを戻しました。${skipped}変更の控えは送っていません。振込を選んでいて残りがあるご家庭には、新しい金額の『お振込みのご案内』が出ます。`);
      router.refresh();
    });
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="min-w-0 break-words">{label}</span>
      <StaffNamePicker value={name} onChange={(v) => { setName(v); setConfirming(false); }} />
      {!confirming ? (
        <button type="button" onClick={toConfirm} className="rounded-md border border-sand-300 bg-white px-3 py-1 text-sm text-navy-700">取りやめを戻す</button>
      ) : (
        <button type="button" onClick={go} disabled={pending} className={BTN_MAIN}>はい、この取りやめを戻す</button>
      )}
      {error && <p className="w-full text-sm font-bold text-red-700">{error}</p>}
      {msg && <p className="w-full text-sm font-bold text-navy-700">{msg}</p>}
    </div>
  );
}

type RefundMethod = 'card' | 'bank' | 'cash';
const REFUND_METHOD_LABEL: Record<RefundMethod, string> = { bank: '振込', card: 'カード（Stripe で返金）', cash: '現金' };

/** 返す分（todo）の行の横の「返金を記録」。返したあとに押す。額は返す分のまま。日・返し方・名前・2段階 */
export function RefundDoneButton({ householdId, refundId, amount, today }: { householdId: number; refundId: number; amount: number; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [paidOn, setPaidOn] = useState(today);
  const [method, setMethod] = useState<RefundMethod | ''>('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const edit = <T,>(set: (v: T) => void) => (v: T) => { set(v); setConfirming(false); };
  const close = () => { setOpen(false); setConfirming(false); setPaidOn(today); setMethod(''); setError(''); };
  const toConfirm = () => {
    if (paidOn === '' || paidOn > today) { setError('日を確かめてください（先の日は入れられません）'); return; }
    if (!method) { setError('返し方を選んでください'); return; }
    if (!name) { setError('名前を選んでください'); return; }
    setError('');
    setConfirming(true);
  };
  const go = () => {
    if (!method) return;
    startTransition(async () => {
      const r = await recordRefundDoneAction(householdId, refundId, { paidOn, method }, name);
      if (!r.ok) { setError(r.error); setConfirming(false); return; }
      close();
      router.refresh();
    });
  };
  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} className="rounded-md border border-sand-300 bg-white px-3 py-1 text-sm text-navy-700">返金を記録</button>;
  }
  return (
    <div className="mt-2 w-full space-y-2 rounded-lg bg-sand-50 p-3 text-navy-700">
      <p className="text-xs text-sand-700">返したあとに押します（返すのは人）。{yen(amount)}をそのまま返した記録になります。ちがう額を返した時は、返す分を取り消して作り直してください。ご家庭の口座はここに入れません。</p>
      <label className="block text-sm">
        返した日
        <input type="date" value={paidOn} max={today} onChange={(e) => edit(setPaidOn)(e.target.value)} className={`${RECITAL_INPUT_CLS} mt-1`} />
      </label>
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="sr-only">返し方</legend>
        {(['bank', 'card', 'cash'] as const).map((m) => (
          <label key={m} className="flex items-center gap-2">
            <input type="radio" name={`refund-method-${refundId}`} checked={method === m} onChange={() => edit(setMethod)(m)} className="h-4 w-4 accent-brand-600" />
            {REFUND_METHOD_LABEL[m]}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        <StaffNamePicker value={name} onChange={edit(setName)} />
        {!confirming ? (
          <button type="button" onClick={toConfirm} className={BTN_MAIN}>記録する</button>
        ) : (
          <button type="button" onClick={go} disabled={pending} className={BTN_MAIN}>はい、{yen(amount)}を返したと記録する</button>
        )}
        <button type="button" onClick={close} disabled={pending} className={BTN_SUB}>やめる</button>
      </div>
      {error && <p className="text-sm font-bold text-red-700">{error}</p>}
    </div>
  );
}

/** 返す分を作る（6番・決まりの外）。お支払いずみの分まで。金額・理由・名前・2段階 */
export function ExceptionRefundButton({ householdId, overpaid }: { householdId: number; overpaid: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [amountText, setAmountText] = useState(String(overpaid));
  const [reason, setReason] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const edit = <T,>(set: (v: T) => void) => (v: T) => { set(v); setConfirming(false); };
  const close = () => { setOpen(false); setConfirming(false); setAmountText(String(overpaid)); setReason(''); setError(''); };
  const amount = parseAmount(amountText);
  const toConfirm = () => {
    if (!Number.isInteger(amount) || amount < 1) { setError('金額は1円以上の整数で入れてください'); return; }
    if (amount > overpaid) { setError(`お支払いずみの分（${yen(overpaid)}）より多くは作れません`); return; }
    if (reason.trim() === '') { setError('理由を入れてください'); return; }
    if (!name) { setError('名前を選んでください'); return; }
    setError('');
    setConfirming(true);
  };
  const go = () => {
    startTransition(async () => {
      const r = await exceptionRefundAction(householdId, { amount, reason }, name);
      if (!r.ok) { setError(r.error); setConfirming(false); return; }
      close();
      router.refresh();
    });
  };
  if (!open) {
    return (
      <div className="rounded-lg border border-sand-200 bg-white p-3 text-navy-700">
        <button type="button" onClick={() => setOpen(true)} className={BTN_SUB}>返す分を作る</button>
      </div>
    );
  }
  return (
    <div className="space-y-3 rounded-lg border border-sand-200 bg-white p-3 text-navy-700">
      <h3 className="font-bold">返す分を作る</h3>
      <p className="text-xs text-sand-700">お支払いずみの分（{yen(overpaid)}）を、返すと決めた時に作ります（決まりの外）。返したあとは「返金を記録」を押します。</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          金額（円）
          <input type="text" inputMode="numeric" value={amountText} onChange={(e) => edit(setAmountText)(e.target.value)} className={`${RECITAL_INPUT_CLS} mt-1`} />
        </label>
        <label className="block text-sm">
          理由（必須）
          <input type="text" value={reason} onChange={(e) => edit(setReason)(e.target.value)} className={`${RECITAL_INPUT_CLS} mt-1`} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <StaffNamePicker value={name} onChange={edit(setName)} />
        {!confirming ? (
          <button type="button" onClick={toConfirm} className={BTN_MAIN}>作る</button>
        ) : (
          <button type="button" onClick={go} disabled={pending} className={BTN_MAIN}>はい、{yen(amount)}の返す分を作る</button>
        )}
        <button type="button" onClick={close} disabled={pending} className={BTN_SUB}>やめる</button>
      </div>
      {error && <p className="text-sm font-bold text-red-700">{error}</p>}
    </div>
  );
}

/**
 * 日付の欄＋理由で書く、2つのボタンの共通の形（この世帯は待つ・延長）。
 * 今の値があれば「やめる（空にする）」も出す。clearLabel のボタンは同じ理由の欄を使う。
 */
function DateReasonPanel(props: {
  title: string; note: string; openLabel: string; inputType: 'date' | 'datetime-local'; current: string | null; min?: string;
  confirmLabel: (v: string) => string; clearLabel: string;
  save: (until: string | null, reason: string, name: string) => Promise<{ ok: true } | { ok: false; error: string }>;
}) {
  const { title, note, openLabel, inputType, current, min, confirmLabel, clearLabel, save } = props;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<'set' | 'clear' | null>(null);
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const edit = <T,>(set: (v: T) => void) => (v: T) => { set(v); setConfirming(null); };
  const close = () => { setOpen(false); setConfirming(null); setValue(''); setReason(''); setError(''); };
  const toConfirm = (mode: 'set' | 'clear') => {
    if (mode === 'set' && value === '') { setError('日を入れてください'); return; }
    if (mode === 'set' && min && value <= min) { setError('今日より後の日を入れてください'); return; }
    if (reason.trim() === '') { setError('理由を入れてください'); return; }
    if (!name) { setError('名前を選んでください'); return; }
    setError('');
    setConfirming(mode);
  };
  const go = () => {
    const mode = confirming;
    startTransition(async () => {
      const r = await save(mode === 'clear' ? null : value, reason, name);
      if (!r.ok) { setError(r.error); setConfirming(null); return; }
      close();
      router.refresh();
    });
  };
  if (!open) {
    return (
      <div className="rounded-lg border border-sand-200 bg-white p-3 text-navy-700">
        <button type="button" onClick={() => setOpen(true)} className={BTN_SUB}>{openLabel}</button>
      </div>
    );
  }
  return (
    <div className="space-y-3 rounded-lg border border-sand-200 bg-white p-3 text-navy-700">
      <h3 className="font-bold">{title}</h3>
      <p className="text-xs text-sand-700">{note}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          {inputType === 'date' ? '日' : '日時'}
          <input type={inputType} value={value} onChange={(e) => edit(setValue)(e.target.value)} className={`${RECITAL_INPUT_CLS} mt-1`} />
        </label>
        <label className="block text-sm">
          理由（1行・必須）
          <input type="text" value={reason} onChange={(e) => edit(setReason)(e.target.value)} className={`${RECITAL_INPUT_CLS} mt-1`} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <StaffNamePicker value={name} onChange={edit(setName)} />
        {confirming === 'set' ? (
          <button type="button" onClick={go} disabled={pending} className={BTN_MAIN}>{confirmLabel(value.replace('T', ' '))}</button>
        ) : (
          <button type="button" onClick={() => toConfirm('set')} className={BTN_MAIN}>入れる</button>
        )}
        {current != null && (confirming === 'clear' ? (
          <button type="button" onClick={go} disabled={pending} className={BTN_MAIN}>はい、{clearLabel}</button>
        ) : (
          <button type="button" onClick={() => toConfirm('clear')} className={BTN_SUB}>{clearLabel}</button>
        ))}
        <button type="button" onClick={close} disabled={pending} className={BTN_SUB}>やめる</button>
      </div>
      {error && <p className="text-sm font-bold text-red-700">{error}</p>}
    </div>
  );
}

/** この世帯は待つ（pay_due_override）。日付（今日より後）と理由。催促が止まり、期限もその日にのびる */
export function WaitButton({ householdId, current, today }: { householdId: number; current: string | null; today: string }) {
  return (
    <DateReasonPanel
      title="この世帯は待つ"
      note={`催促が止まり、お支払いの期限もその日にのびます（マイページ・メールの期限もその日）。${current ? `今は ${current} まで待っています。` : ''}その日を過ぎると「見てほしいこと」に出ます。`}
      openLabel="この世帯は待つ"
      inputType="date"
      current={current}
      min={today}
      confirmLabel={(v) => `はい、${v} まで待つ`}
      clearLabel="待つのをやめる"
      save={(until, reason, name) => setWaitAction(householdId, { until, reason }, name)}
    />
  );
}

/** この世帯だけ締切を延ばす（extend_until）。その日時まで、マイページが「受付中」と同じに動く */
export function ExtendButton({ householdId, current }: { householdId: number; current: string | null }) {
  return (
    <DateReasonPanel
      title="この世帯だけ締切を延ばす"
      note={`その日時まで、マイページが「受付中」と同じに動きます。${current ? `今は ${current} まで延ばしています。` : ''}`}
      openLabel="この世帯だけ締切を延ばす"
      inputType="datetime-local"
      current={current}
      confirmLabel={(v) => `はい、${v} まで延ばす`}
      clearLabel="延長をやめる"
      save={(until, reason, name) => setExtendAction(householdId, { until, reason }, name)}
    />
  );
}
