'use client';

// 申込フォーム。送信後は同じ画面で申込番号と振込先を出す(同じ内容をメールでも送る)。
// 会員の先行期間(11/8〜11/14)は「会員以外」を選べないようにする。判定はサーバ側でも必ず行う。
import { useState } from 'react';
import Link from 'next/link';
import {
  MOCCHIN_BANK,
  MOCCHIN_OPEN_START,
  MOCCHIN_PROMISES,
  PAY_METHODS,
  PAY_METHOD_LABEL,
  MOCCHIN_FEE,
  MOCCHIN_LESSON_DUES,
  MOCCHIN_PLAN_CHOOSE_BY,
  formatJpDate,
  isMinor,
  yen,
  type FieldErrors,
} from '@/lib/mocchinEntry';
import { submitMocchinEntry, type MocchinSubmitResult } from './actions';
import CheckoutButton from './CheckoutButton';
import { Field, Notice, Panel, btnCls, errCls, inputCls } from './ui';

type Done = Extract<MocchinSubmitResult, { ok: true }>;

export default function EntryForm({ memberOnly, preview }: { memberOnly: boolean; preview?: string }) {
  const [name, setName] = useState('');
  const [kana, setKana] = useState('');
  const [age, setAge] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [isMember, setIsMember] = useState<boolean | null>(memberOnly ? true : null);
  const memberNo = '';
  const [danceHistory, setDanceHistory] = useState('');
  const classNumber = '';
  const paymentPlan = 'pending';
  const [payMethod, setPayMethod] = useState('');
  const [note, setNote] = useState('');
  const [agreed, setAgreed] = useState<boolean[]>(MOCCHIN_PROMISES.map(() => false));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fe, setFe] = useState<FieldErrors>({});
  const [done, setDone] = useState<Done | null>(null);

  const minor = isMinor(age);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const r = await submitMocchinEntry(
      { name, kana, age, guardianName, phone, email, isMember, memberNo, danceHistory, classNumber, paymentPlan, payMethod, note, agreed },
      preview
    );
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      setFe(r.fieldErrors ?? {});
      return;
    }
    setDone(r);
    // 完了の表示はページ下の方(料金・日程の下)に出るので、そこまで移す
    requestAnimationFrame(() => document.getElementById('mocchin-done')?.scrollIntoView({ block: 'start' }));
  }

  if (done) return <DoneView d={done} />;

  const clear = (k: keyof FieldErrors) => setFe((p) => (p[k] ? { ...p, [k]: undefined } : p));

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Panel title="申込者">
        <Field label="お名前（漢字）" required error={fe.name}>
          <input className={inputCls + errCls(fe.name)} value={name} autoComplete="name" onChange={(e) => (setName(e.target.value), clear('name'))} placeholder="例: 山田 花子" />
        </Field>
        <Field label="フリガナ" required error={fe.kana}>
          <input className={inputCls + errCls(fe.kana)} value={kana} onChange={(e) => (setKana(e.target.value), clear('kana'))} placeholder="例: ヤマダ ハナコ" />
        </Field>
        <Field label="年齢 または 学年" required hint="例：25歳 / 中学2年" error={fe.age}>
          <input className={inputCls + errCls(fe.age)} value={age} onChange={(e) => (setAge(e.target.value), clear('age'))} placeholder="例: 中学2年" />
        </Field>
        {(minor || fe.guardianName) && (
          <Field label="保護者のお名前" required hint="18歳未満の方は、保護者の方のお名前をご入力ください" error={fe.guardianName}>
            <input className={inputCls + errCls(fe.guardianName)} value={guardianName} onChange={(e) => (setGuardianName(e.target.value), clear('guardianName'))} placeholder="例: 山田 太郎" />
          </Field>
        )}
        <Field label="電話番号" required error={fe.phone}>
          <input className={inputCls + errCls(fe.phone)} value={phone} type="tel" inputMode="tel" autoComplete="tel" onChange={(e) => (setPhone(e.target.value), clear('phone'))} placeholder="例: 09012345678" />
        </Field>
        <Field label="メールアドレス" required hint="お申込み後、お支払いのご案内（振込先・金額・期限）をこのアドレスにお送りします。入力ミスがないかご確認ください。boom.sendai@gmail.com からのメールを受け取れるようにしておいてください" error={fe.email}>
          <input className={inputCls + errCls(fe.email)} value={email} type="email" inputMode="email" autoComplete="email" onChange={(e) => (setEmail(e.target.value), clear('email'))} placeholder="例: boom@example.com" />
        </Field>
      </Panel>

      <Panel title="BOOMとの関わり">
        <Field label="BOOM会員ですか？" required error={fe.isMember}>
          <div className="grid grid-cols-2 gap-2">
            <Choice on={isMember === true} onClick={() => (setIsMember(true), clear('isMember'))} label="BOOM会員です" />
            <Choice
              on={isMember === false}
              disabled={memberOnly}
              onClick={() => (setIsMember(false), clear('isMember'))}
              label="会員ではありません"
            />
          </div>
        </Field>
        {isMember === true && (
          <p className="mt-2 text-sm text-navy-700/70">BOOMにご登録のお名前でご入力ください。会員情報と照らし合わせて確認いたします。</p>
        )}
        {memberOnly && (
          <p className="mt-2 text-sm text-navy-700/70">
            会員以外の方は{formatJpDate(MOCCHIN_OPEN_START)}から申し込めます。
            <a href="https://lin.ee/4EYB9zZ" target="_blank" rel="noopener noreferrer" className="font-bold text-brand-700 underline">BOOMの公式LINE</a>
            に友だち登録しておくと、受付開始の日にお知らせが届きます。
          </p>
        )}
        {isMember === false && (
          <Field label="所属・ダンス歴" optional hint="例：○○スタジオ所属 / HIPHOP 3年">
            <textarea className={inputCls} rows={3} value={danceHistory} onChange={(e) => setDanceHistory(e.target.value)} />
          </Field>
        )}
      </Panel>

      <Panel title="参加費のお支払い">
        <div className="rounded-xl bg-amber-50 p-4 text-center ring-1 ring-amber-200">
          <p className="text-sm font-bold">お申し込み時にお支払いいただくのは、参加費のみです</p>
          <p className="mt-1 text-3xl font-black">{yen(MOCCHIN_FEE)}</p>
          <p className="text-sm text-navy-700/80">お申し込みから7日以内にお支払いください</p>
        </div>
        <Field label="参加費のお支払い方法" required hint="クレジットカードの手数料はかかりません。レッスン代のお支払い方法は、あらためてお選びいただけます" error={fe.payMethod}>
          <div className="grid grid-cols-2 gap-2">
            {PAY_METHODS.map((k) => (
              <Choice key={k} on={payMethod === k} onClick={() => (setPayMethod(k), clear('payMethod'))} label={PAY_METHOD_LABEL[k]} />
            ))}
          </div>
        </Field>
      </Panel>

      <Panel title="レッスン代について">
        <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed">
          <li>参加費のお支払いを確認したら、メールでご案内をお送りします</li>
          <li>メールのリンクから、レッスン代の払い方(一括・2回・3回)を選んでいただきます({formatJpDate(MOCCHIN_PLAN_CHOOSE_BY)}まで)</li>
          <li>レッスン代の1回目のお支払い期限は{formatJpDate(MOCCHIN_LESSON_DUES[0])}です</li>
        </ol>
      </Panel>

      <Panel title="ご確認事項">
        <div className="space-y-3">
          {MOCCHIN_PROMISES.map((p, i) => (
            <label key={p} className="flex items-start gap-3 text-sm leading-relaxed">
              <input
                type="checkbox"
                className="mt-0.5 h-6 w-6 shrink-0 accent-brand-600"
                checked={agreed[i]}
                onChange={(e) => {
                  setAgreed((a) => a.map((v, j) => (j === i ? e.target.checked : v)));
                  clear('agreed');
                }}
              />
              <span>{p}</span>
            </label>
          ))}
        </div>
        {fe.agreed && <p className="mt-2 text-sm font-bold text-red-600">{fe.agreed}</p>}
      </Panel>

      <Panel>
        <Field label="備考" optional hint="参加できない日がわかっている場合なども、こちらにご記入ください">
          <textarea className={inputCls} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </Panel>

      <Notice>
        <span className="block font-black">お支払いのご案内は、メールでお送りします。</span>
        申込のあとの画面にも表示します。届いたメールを必ずご確認のうえ、期限までにお支払いください。
        <Link href="/mocchin/legal" target="_blank" className="mt-2 block text-sm font-bold text-brand-700 underline">
          特定商取引法に基づく表記
        </Link>
      </Notice>
      {error && <Notice tone="error">{error}</Notice>}
      <button type="submit" className={btnCls} disabled={busy}>
        {busy ? '送信中…' : '申し込む'}
      </button>
    </form>
  );
}

function Choice({ on, label, onClick, disabled }: { on: boolean; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`min-h-12 rounded-xl border-2 px-2 py-3 text-base font-black ${
        on ? 'border-brand-600 bg-brand-600 text-white' : 'border-sand-300 bg-white text-navy-700'
      } disabled:opacity-35`}
    >
      {label}
    </button>
  );
}

function DoneView({ d }: { d: Done }) {
  return (
    <div id="mocchin-done" className="scroll-mt-4 space-y-5">
      <Panel title="お申し込みを受け付けました">
        <p className="text-sm font-bold">申込番号</p>
        <p className="text-4xl font-black text-brand-600">{d.no}</p>
        {d.overCapacity && (
          <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm font-bold text-amber-900 ring-1 ring-amber-200">
            定員を超えるお申込みをいただいています。オーディション形式になる場合は、あらためてご連絡します。
          </p>
        )}
      </Panel>
      {d.payMethod === 'card' && (
        <Panel title="クレジットカードでのお支払い">
          <p className="text-sm font-bold">最初のお支払い：{d.steps[0].label} {yen(d.steps[0].amount)}</p>
          <CheckoutButton token={d.payToken} label={`カードで ${yen(d.steps[0].amount)} を支払う`} />
        </Panel>
      )}
      <Panel title="お支払い">
        <dl className="space-y-2 text-base">
          {d.steps.map((s) => (
            <div key={s.step}>
              {s.label}：{yen(s.amount)}
              <span className="block text-sm text-navy-700/70">{formatJpDate(s.due)} まで</span>
            </div>
          ))}
          <div className="pt-1 text-sm text-navy-700/70">
            参加費のお支払いを確認したら、レッスン代の払い方を選んでいただくご案内をメールでお送りします。
          </div>
          <div className="pt-2 text-sm font-bold text-brand-700">銀行振込の振込先</div>
          <div>
            {MOCCHIN_BANK.bank} {MOCCHIN_BANK.branch}
            <br />
            {MOCCHIN_BANK.type} {MOCCHIN_BANK.number}
            <br />
            口座名義：{MOCCHIN_BANK.holder}
          </div>
        </dl>
        <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm font-black ring-1 ring-amber-200">
          振込名義の前に、申込番号「{d.transferPrefix}」を付けてください
          <span className="block font-bold">例：{d.transferPrefix} ヤマダハナコ</span>
        </p>
        <p className="mt-2 text-sm text-navy-700/70">振込手数料はご負担をお願いいたします。</p>
      </Panel>
      <Notice>
        {d.mailed
          ? '同じ内容をメールでお送りしました。届かない場合は、この画面をスクリーンショットで保存してください。'
          : 'メールの送信に失敗しました。この画面をスクリーンショットで保存してください。'}
      </Notice>
    </div>
  );
}
