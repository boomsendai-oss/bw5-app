'use client';

// BW6 発表会のスタッフの「代わりに申し込む」の入力（段階2 Task 20）。欄の並びは申込フォーム（/bw6/entry）のまま：
// 連絡する人 → 出る人（連絡する人と同じ・名前・生年月日・Instagram・作品・Tシャツ）→ 確認と同意 → 理由・家庭から聞いた日時・名前。
// メールは空でもよい（空なら控えのメールは出ない。できた世帯の画面の「マイページのURLを写す」で渡す）。
// 金額・確かめは全部サーバ（submitStaffEntryAction → submitEntryByStaff）。画面では計算しない。
// 2段階ボタン＋名前を選ぶ（confirm() のダイアログは使わない）。入力欄は文字色と下地色を両方決める（CLAUDE.md 11）。
// 合い鍵（submitKey）は画面を開いた時に1つ作り、同じ画面の押し直しは1回目の結果になる（二重の世帯を作らない）。
import { useState, useTransition } from 'react';
import Link from 'next/link';
import StaffNamePicker from '@/components/recital/StaffNamePicker';
import { RECITAL_INPUT_CLS } from '@/components/recital/inputCls';
import { toKatakana } from '@/lib/recitalEntryForm';
import { submitStaffEntryAction, type StaffEntryInput, type StaffEntryResult } from './actions';

export type StaffEntryWork = { id: number; workCode: string; title: string; staffOnly: boolean };
type Settings = { tshirtSizes: string[]; maxWorks: number; minSelfApplyAge: number; privacyText: string; consentItems: string };

type PersonDraft = {
  tempId: string; sameAsContact: boolean; lastName: string; firstName: string; lastKana: string; firstKana: string;
  birthday: string; instaHandle: string; tshirtSize: string; works: Record<number, 'in' | 'maybe'>;
};

const BTN_MAIN = 'rounded-lg bg-brand-600 px-4 py-2 font-bold text-white disabled:opacity-50';
const BTN_SUB = 'rounded-lg border border-sand-300 bg-white px-4 py-2 text-navy-700 disabled:opacity-50';
const BOX = 'space-y-3 rounded-xl border border-sand-200 bg-white p-4 text-navy-700';
const ERR = 'text-sm font-bold text-red-700';

function newKey(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

let tempSeq = 0;
const emptyPerson = (): PersonDraft => ({
  tempId: `p${++tempSeq}`, sameAsContact: false, lastName: '', firstName: '', lastKana: '', firstKana: '',
  birthday: '', instaHandle: '', tshirtSize: '', works: {},
});

/** サーバの欄の名前 → スタッフに見せる言葉 */
function fieldLabel(key: string): string {
  const m = /^people\.(\d+)\.(.+)$/.exec(key);
  const names: Record<string, string> = {
    lastName: '姓', firstName: '名', lastKana: 'セイ', firstKana: 'メイ', email: 'メールアドレス', phone: '電話番号', birthday: '生年月日',
    isContact: '「連絡する人と同じ」', tshirtSize: 'Tシャツのサイズ', works: '作品', category: '区分', people: '出る人',
    consentChecked: '同意', reason: '理由', receivedAt: '家庭から聞いた日時', staffName: '名前',
  };
  if (m) return `${Number(m[1]) + 1}人目の${names[m[2]] ?? m[2]}`;
  const k = key.replace(/^contact\./, '');
  return key.startsWith('contact.') ? `連絡する人の${names[k] ?? k}` : names[k] ?? k;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-sm font-bold text-navy-700">{label}</span>
      {hint && <span className="block text-xs text-sand-800">{hint}</span>}
      <span className="mt-1 block">{children}</span>
    </label>
  );
}

/** afterClose＝締切のあと（「まだ迷っている」は出さない。次の朝の見送りで黙って passed になるため。サーバも断る） */
export default function StaffEntryForm({ ev, works, settings, afterClose }: { ev: string; works: StaffEntryWork[]; settings: Settings; afterClose: boolean }) {
  const [submitKey] = useState(newKey);
  const [contact, setContact] = useState({ lastName: '', firstName: '', lastKana: '', firstKana: '', email: '', phone: '' });
  const [people, setPeople] = useState<PersonDraft[]>([emptyPerson()]);
  const [consentChecked, setConsentChecked] = useState(false);
  const [confirmNotFamily, setConfirmNotFamily] = useState(false);
  const [confirmSamePerson, setConfirmSamePerson] = useState(false);
  const [askNotFamily, setAskNotFamily] = useState(false);
  const [askSamePerson, setAskSamePerson] = useState(false);
  const [reason, setReason] = useState('');
  const [receivedAtJst, setReceivedAtJst] = useState('');
  const [staffName, setStaffName] = useState('');
  const [armed, setArmed] = useState(false);
  const [result, setResult] = useState<StaffEntryResult | null>(null);
  const [pending, start] = useTransition();

  const consentItems = settings.consentItems.split('\n').map((s) => s.trim()).filter((s) => s !== '');
  const setC = (k: keyof typeof contact, v: string) => { setContact((c) => ({ ...c, [k]: v })); setArmed(false); };
  const updatePerson = (i: number, f: (p: PersonDraft) => PersonDraft) => { setPeople((ps) => ps.map((p, j) => (j === i ? f(p) : p))); setArmed(false); };

  function toInput(): StaffEntryInput {
    const c = {
      lastName: contact.lastName.trim(), firstName: contact.firstName.trim(),
      lastKana: toKatakana(contact.lastKana).trim(), firstKana: toKatakana(contact.firstKana).trim(),
      email: contact.email.trim(), phone: contact.phone,
    };
    return {
      submitKey,
      contact: c,
      people: people.map((p) => ({
        tempId: p.tempId,
        lastName: p.sameAsContact ? c.lastName : p.lastName.trim(),
        firstName: p.sameAsContact ? c.firstName : p.firstName.trim(),
        lastKana: p.sameAsContact ? c.lastKana : toKatakana(p.lastKana).trim(),
        firstKana: p.sameAsContact ? c.firstKana : toKatakana(p.firstKana).trim(),
        birthday: p.birthday,
        isContact: p.sameAsContact,
        category: 'student' as const,
        tshirtSize: p.tshirtSize === '' ? null : p.tshirtSize,
        instaHandle: p.instaHandle.trim() === '' ? null : p.instaHandle.trim(),
        works: Object.entries(p.works).map(([id, status]) => ({ workId: Number(id), status })),
      })),
      confirmNotFamily, confirmSamePerson, consentChecked, reason, receivedAtJst, staffName,
    };
  }

  function send() {
    start(async () => {
      try {
        const r = await submitStaffEntryAction(ev, toInput());
        setResult(r);
        if (!r.ok && r.code === 'same_phone') setAskNotFamily(true);
        if (!r.ok && r.code === 'same_person') setAskSamePerson(true);
      } catch {
        setResult({ ok: false, code: 'error', message: '送れませんでした。もう一度押してください（二重にはなりません）' });
      } finally {
        setArmed(false);
      }
    });
  }

  if (result?.ok) {
    return (
      <section className={BOX}>
        <h2 className="text-lg font-bold">{result.replay ? 'もう申し込んであります' : '申し込みました'}</h2>
        <p>整理番号 <span className="font-mono text-xl font-bold text-brand-700">{result.refCode}</span></p>
        <p>合計 <span className="font-bold">{result.total.toLocaleString('ja-JP')}円</span>（家庭がマイページの「払う」で払います）</p>
        <p className="text-sm">世帯の画面の「マイページのURLを写す」で、紙か LINE で家庭に渡してください。</p>
        <Link href={`/staff/bw6/entries/${result.householdId}`} className={`inline-block ${BTN_MAIN}`}>世帯の画面へ</Link>
      </section>
    );
  }

  const fail = result && !result.ok ? result : null;
  const ready = consentChecked && reason.trim() !== '' && staffName !== '' && (!askNotFamily || confirmNotFamily) && (!askSamePerson || confirmSamePerson);

  return (
    <div className="space-y-4">
      <section className={BOX}>
        <h2 className="text-lg font-bold">連絡する人</h2>
        <div className="grid grid-cols-2 gap-3">
          <Field label="姓"><input type="text" className={RECITAL_INPUT_CLS} value={contact.lastName} onChange={(e) => setC('lastName', e.target.value)} /></Field>
          <Field label="名"><input type="text" className={RECITAL_INPUT_CLS} value={contact.firstName} onChange={(e) => setC('firstName', e.target.value)} /></Field>
          <Field label="セイ"><input type="text" className={RECITAL_INPUT_CLS} value={contact.lastKana} placeholder="ヤマダ" onChange={(e) => setC('lastKana', e.target.value)} /></Field>
          <Field label="メイ"><input type="text" className={RECITAL_INPUT_CLS} value={contact.firstKana} placeholder="ハナコ" onChange={(e) => setC('firstKana', e.target.value)} /></Field>
        </div>
        <Field label="メールアドレス（空でもよい）" hint="空なら控えのメールは出ません。できたあと、マイページのURLを紙か LINE で渡します">
          <input type="email" autoCapitalize="none" className={RECITAL_INPUT_CLS} value={contact.email} onChange={(e) => setC('email', e.target.value)} />
        </Field>
        <Field label="電話番号" hint="本番の日につながる番号">
          <input type="tel" className={RECITAL_INPUT_CLS} value={contact.phone} placeholder="090-1234-5678" onChange={(e) => setC('phone', e.target.value)} />
        </Field>
      </section>

      {people.map((p, i) => {
        const someoneElseIsContact = people.some((x, j) => j !== i && x.sameAsContact);
        const chosen = Object.keys(p.works).length;
        return (
          <section key={p.tempId} className={BOX}>
            <h2 className="text-lg font-bold">出る人{people.length > 1 ? `（${i + 1}人目）` : ''}</h2>
            {!someoneElseIsContact && (
              <label className="flex items-center gap-2 text-sm font-bold">
                <input type="checkbox" className="h-5 w-5 accent-brand-600" checked={p.sameAsContact} onChange={(e) => updatePerson(i, (x) => ({ ...x, sameAsContact: e.target.checked }))} />
                連絡する人と同じ（{settings.minSelfApplyAge}歳以上の時だけ）
              </label>
            )}
            {!p.sameAsContact && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="姓"><input type="text" className={RECITAL_INPUT_CLS} value={p.lastName} onChange={(e) => updatePerson(i, (x) => ({ ...x, lastName: e.target.value }))} /></Field>
                <Field label="名"><input type="text" className={RECITAL_INPUT_CLS} value={p.firstName} onChange={(e) => updatePerson(i, (x) => ({ ...x, firstName: e.target.value }))} /></Field>
                <Field label="セイ"><input type="text" className={RECITAL_INPUT_CLS} value={p.lastKana} onChange={(e) => updatePerson(i, (x) => ({ ...x, lastKana: e.target.value }))} /></Field>
                <Field label="メイ"><input type="text" className={RECITAL_INPUT_CLS} value={p.firstKana} onChange={(e) => updatePerson(i, (x) => ({ ...x, firstKana: e.target.value }))} /></Field>
              </div>
            )}
            <Field label="生年月日">
              <input type="date" className={RECITAL_INPUT_CLS} value={p.birthday} onChange={(e) => updatePerson(i, (x) => ({ ...x, birthday: e.target.value }))} />
            </Field>
            <Field label="Instagram（任意）">
              <input type="text" autoCapitalize="none" className={RECITAL_INPUT_CLS} value={p.instaHandle} placeholder="@boom_sendai（母）" onChange={(e) => updatePerson(i, (x) => ({ ...x, instaHandle: e.target.value }))} />
            </Field>
            <div>
              <p className="text-sm font-bold">作品（{chosen}／{settings.maxWorks}）</p>
              <ul className="mt-1 divide-y divide-sand-100">
                {works.map((w) => {
                  const v = p.works[w.id] ?? '';
                  return (
                    <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
                      <span className="min-w-0 break-words">
                        <span className="font-mono text-brand-700">{w.workCode}</span> {w.title}
                        {w.staffOnly && <span className="ml-1 rounded bg-sand-100 px-1 text-xs">スタッフだけ</span>}
                      </span>
                      <select
                        aria-label={`${w.title}の出る・迷っている`}
                        className="rounded-md border border-sand-300 bg-white px-2 py-1 text-base text-navy-900"
                        value={v}
                        onChange={(e) => updatePerson(i, (x) => {
                          const next = { ...x.works };
                          if (e.target.value === 'in' || e.target.value === 'maybe') next[w.id] = e.target.value;
                          else delete next[w.id];
                          return { ...x, works: next };
                        })}
                      >
                        <option value="">出ない</option>
                        <option value="in">出る</option>
                        {!afterClose && <option value="maybe">まだ迷っている</option>}
                      </select>
                    </li>
                  );
                })}
              </ul>
            </div>
            <Field label="Tシャツのサイズ">
              <select className={RECITAL_INPUT_CLS} value={p.tshirtSize} onChange={(e) => updatePerson(i, (x) => ({ ...x, tshirtSize: e.target.value }))}>
                <option value="">あとで決める</option>
                {settings.tshirtSizes.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
            {people.length > 1 && (
              <button type="button" className="text-sm font-bold text-navy-700 underline" onClick={() => { setPeople((ps) => ps.filter((_, j) => j !== i)); setArmed(false); }}>
                この人を消す
              </button>
            )}
          </section>
        );
      })}
      {people.length < 10 && (
        <button type="button" className={BTN_SUB} onClick={() => { setPeople((ps) => [...ps, emptyPerson()]); setArmed(false); }}>
          出る人を足す
        </button>
      )}

      <section className={BOX}>
        <h2 className="text-lg font-bold">確認と同意</h2>
        <p className="text-sm">家庭の人に、この文を見せて（読んで）、口で確かめてください。</p>
        {settings.privacyText.trim() !== '' && (
          <div>
            <p className="text-sm font-bold">お名前・連絡先などの使い道</p>
            <p className="mt-1 whitespace-pre-line text-sm leading-relaxed">{settings.privacyText}</p>
          </div>
        )}
        {consentItems.length > 0 && (
          <div>
            <p className="text-sm font-bold">同意のお願い</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm leading-relaxed">
              {consentItems.map((s, i) => <li key={i}>{s}</li>)}
            </ol>
          </div>
        )}
        <label className="flex items-start gap-3 text-sm font-bold">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-brand-600" checked={consentChecked} onChange={(e) => { setConsentChecked(e.target.checked); setArmed(false); }} />
          家庭の人に同意の文を見せて、口で確かめました（お支払いのあとはお返しできないことも）
        </label>
        {askNotFamily && (
          <label className="flex items-start gap-3 text-sm font-bold">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-brand-600" checked={confirmNotFamily} onChange={(e) => { setConfirmNotFamily(e.target.checked); setArmed(false); }} />
            同じ電話番号の世帯は、この家族ではないと確かめました
          </label>
        )}
        {askSamePerson && (
          <label className="flex items-start gap-3 text-sm font-bold">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-brand-600" checked={confirmSamePerson} onChange={(e) => { setConfirmSamePerson(e.target.checked); setArmed(false); }} />
            同じ名前・同じ生年月日の人は、別の人だと確かめました（進むと「同じ人かも」に出ます）
          </label>
        )}
      </section>

      <section className={BOX}>
        <Field label="理由（必ず）" hint="例：公式LINEで相談・教室で受けた">
          <input type="text" className={RECITAL_INPUT_CLS} value={reason} onChange={(e) => { setReason(e.target.value); setArmed(false); }} />
        </Field>
        <Field label="家庭から聞いた日時（任意）">
          <input type="datetime-local" className={RECITAL_INPUT_CLS} value={receivedAtJst} onChange={(e) => { setReceivedAtJst(e.target.value); setArmed(false); }} />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <StaffNamePicker value={staffName} onChange={(n) => { setStaffName(n); setArmed(false); }} />
          {!armed ? (
            <button type="button" className={BTN_MAIN} disabled={!ready || pending} onClick={() => setArmed(true)}>申し込む</button>
          ) : (
            <>
              <button type="button" className={BTN_MAIN} disabled={!ready || pending} onClick={send}>{pending ? '送っています…' : '本当に申し込む'}</button>
              <button type="button" className={BTN_SUB} disabled={pending} onClick={() => setArmed(false)}>やめる</button>
            </>
          )}
        </div>
        {fail && (
          <div className="space-y-1">
            <p className={ERR}>{fail.message}</p>
            {fail.fieldErrors && (
              <ul className="list-disc pl-5 text-sm text-red-700">
                {Object.entries(fail.fieldErrors).map(([k, v]) => <li key={k}>{fieldLabel(k)}：{v}</li>)}
              </ul>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
