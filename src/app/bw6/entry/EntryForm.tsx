'use client';

// BW6 発表会（段階1）の申込フォーム（画面0〜7）。文の正本は設計書 04 4-2「申込フォームの流れ」。
// 1画面に1つ。下書きはこのスマホの中（localStorage）だけに残し、送れたら消す。合い鍵（submitKey）は下書きに入れない。
// 金額は毎回サーバ（quoteEntryAction）に聞く。画面では計算しない。「送る」の本当の確かめもサーバ（submitEntryAction）。
// サーバのファイルの型は import type で読む（ふつうの import だとサーバのコードがブラウザ用に入る）。
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { RECITAL_EVENT, type PayGate, type HouseholdView } from '@/lib/recital';
import type { ChargeLine } from '@/lib/recitalFee';
import type { PublicWork, QuotePerson } from '@/lib/recitalFamilyDb';
import { RECITAL_MSG, jpDate, slashDate, slashDateTime, yenJa } from '@/lib/recitalPublic';
import {
  doneScreen,
  draftToSubmission,
  EMAIL_MISMATCH_MSG,
  emailsMatch,
  entryStepErrors,
  isBlankPerson,
  laterAddLine,
  prefixErrors,
  toKatakana,
  workCountNotice,
  workWeekdays,
  WEEKDAY_CHARS,
  type DraftPerson,
  type EntryDraft,
} from '@/lib/recitalEntryForm';
import { CoopNet } from '@/components/recital/CoopNet';
import { BW6_BTN_PRIMARY, BW6_BTN_SECONDARY, Bw6Band, Bw6IconRow, Bw6Illust, Bw6Marker, Bw6More, Bw6MoneySteps, Bw6Page, Bw6Progress } from '@/components/recital/Bw6Look';
import { RECITAL_INPUT_CLS } from '@/components/recital/inputCls';
import { TshirtPurpose, TshirtSizeChartButton } from '@/components/recital/TshirtGuide';
import { MarkedText } from '@/components/recital/MarkedText';
import { precheckEntryAction, quoteEntryAction, submitEntryAction } from './actions';

type Settings = {
  tshirtSizes: string[]; maxWorks: number; minSelfApplyAge: number; entryCloseAt: string; changeCloseAt: string; payDue: string;
  payOpenAt: string; privacyText: string; consentItems: string; extraCostsText: string; lineUrl: string;
  /** カードで払えるか（設定 pay_methods。12/11） */
  cardOn: boolean;
};
type Props = {
  eventKey: string; pv: string | null; qs: string; preview: boolean; submitKey: string; todayYmd: string;
  works: PublicWork[]; fiveLines: string[]; settings: Settings;
};
type Step = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
type Quote = { lines: ChargeLine[]; total: number; totalIfAllIn: number };
type Done = { token: string; refCode: string; view: HouseholdView; total: number; gate: PayGate };

const btnPrimary = BW6_BTN_PRIMARY;
const btnSecondary = BW6_BTN_SECONDARY;
const btnSmall = 'min-h-10 rounded-xl border-2 border-navy-700 bg-white px-4 py-1.5 text-sm font-bold text-navy-700';
const boxCls = 'rounded-2xl bg-white p-5 shadow-[0_2px_12px_rgba(16,16,64,0.08)]';
const stopCls = 'rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-sm font-bold leading-relaxed text-navy-700';
const errCls = 'mt-1.5 block text-sm font-bold text-red-700';
const leadCls = 'space-y-1 text-sm leading-relaxed text-navy-700/80';
/** 段の名前（進み具合の表示に出す） */
const STEP_LABEL: Record<Step, string> = { 0: 'はじめに', 1: '保護者の方のご連絡先', 2: '出演者', 3: '出演作品の選択', 4: 'Tシャツ', 5: '金額のご確認', 6: '確認と同意', 7: '受付完了' };
const MAX_PEOPLE = 4;
const SAMPLE_FIRST = [['ひなた', 'ヒナタ'], ['そら', 'ソラ'], ['ゆい', 'ユイ'], ['はると', 'ハルト']];
/** 押して選ぶボタン（料金のページの「金額を調べる」と同じ形） */
const chipCls = (on: boolean) =>
  `min-h-12 min-w-12 flex-1 whitespace-nowrap rounded-xl border-2 px-2 text-lg font-black tabular-nums ${
    on ? 'border-brand-600 bg-brand-600 text-white' : 'border-sand-300 bg-white text-navy-700'
  }`;
const STOP_SAME_EMAIL = 'すでにお申し込みがあります。マイページのURLをメールでお送りしました。';
const SAME_PHONE_LINE = 'ご家族のお申し込みが、すでにあります。マイページをご確認ください。';
const SAME_PERSON_LINE = '同じお名前・生年月日のお申し込みがすでにあります。ご家族がお申し込み済みでないか、ご確認ください。';
const FAMILY_BEST_LINE = 'ご家族の中で、最もお得になる組み合わせで計算しています。';
const QUOTE_FAILED = '金額を計算できませんでした。もう一度お試しください。';

let tempSeq = 0;
function newPerson(): DraftPerson {
  tempSeq += 1;
  return {
    tempId: `p${Date.now().toString(36)}${tempSeq}`, sameAsContact: false, lastName: '', firstName: '', lastKana: '', firstKana: '',
    birthday: '', instaHandle: '', tshirtSize: null, works: {},
  };
}

const emptyDraft = (): EntryDraft => ({
  contact: { lastName: '', firstName: '', lastKana: '', firstKana: '', email: '', emailConfirm: '', phone: '' },
  people: [],
});

const chosen = (p: DraftPerson) => Object.values(p.works).filter((v) => v === 'in').length;

function personName(d: EntryDraft, p: DraftPerson): string {
  const last = p.sameAsContact ? d.contact.lastName : p.lastName;
  const first = p.sameAsContact ? d.contact.firstName : p.firstName;
  return `${last} ${first}`.trim() || '（お名前）';
}

/** サーバの欄の名前 → 家庭に見せる言葉（invalid の fieldErrors を画面6 に並べる時） */
function fieldLabel(key: string, d: EntryDraft): string {
  const map: Record<string, string> = {
    lastName: '姓', firstName: '名', lastKana: 'セイ', firstKana: 'メイ', email: 'メールアドレス', emailConfirm: 'メールアドレス（確認）', phone: '電話番号',
    birthday: '生年月日', isContact: '「連絡先の方と同じ」', tshirtSize: 'Tシャツのサイズ', works: '作品', category: '区分',
  };
  if (key === 'consentAccepted') return '同意';
  if (key === 'people') return '出演者';
  const c = /^contact\.(\w+)$/.exec(key);
  if (c) return `連絡先の方の${map[c[1]] ?? c[1]}`;
  const p = /^people\.(\d+)\.(\w+)$/.exec(key);
  if (p) {
    const person = d.people[Number(p[1])];
    return `${person ? personName(d, person) : `${Number(p[1]) + 1}人目`}さんの${map[p[2]] ?? p[2]}`;
  }
  return key;
}

/** 必須・任意の小さな札 */
function ReqTag({ optional }: { optional?: boolean }) {
  return optional ? (
    <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 align-middle text-[11px] font-bold text-slate-600">任意</span>
  ) : (
    <span className="ml-2 rounded bg-red-600 px-1.5 py-0.5 align-middle text-[11px] font-bold text-white">必須</span>
  );
}

function Field({ label, hint, error, optional, children }: { label: string; hint?: ReactNode; error?: string; optional?: boolean; children: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-base font-bold text-navy-700">
        {label}
        <ReqTag optional={optional} />
      </span>
      {hint && <span className="mt-0.5 block text-sm leading-relaxed text-navy-700/70">{hint}</span>}
      <span className="mt-1.5 block">{children}</span>
      {error && <span className={errCls} data-err>{error}</span>}
    </label>
  );
}

export function EntryForm({ eventKey, pv, qs, preview, submitKey, todayYmd, works, settings: st }: Props) {
  const sampleOk = preview && eventKey !== RECITAL_EVENT.live;
  const storageKey = `bw6-entry-draft:${eventKey}`;
  const hasTshirt = st.tshirtSizes.length > 0;
  const stepCount = hasTshirt ? 7 : 6;
  const ctx = { todayYmd, minSelfApplyAge: st.minSelfApplyAge, maxWorks: st.maxWorks };
  const worksById = useMemo(() => new Map(works.map((w) => [w.id, w])), [works]);

  const [loaded, setLoaded] = useState(false);
  const [step, setStep] = useState<Step>(0);
  const [personIdx, setPersonIdx] = useState(0);
  const [draft, setDraft] = useState<EntryDraft>(emptyDraft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [showFive, setShowFive] = useState(false);
  const [sameEmailStop, setSameEmailStop] = useState(false);
  const [samePhoneNotice, setSamePhoneNotice] = useState(false);
  const [samePersonNotice, setSamePersonNotice] = useState(false);
  const [confirmNotFamily, setConfirmNotFamily] = useState(false);
  const [confirmSamePerson, setConfirmSamePerson] = useState(false);
  const [chkRefund, setChkRefund] = useState(false);
  const [chkOthers, setChkOthers] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteFailed, setQuoteFailed] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [fDay, setFDay] = useState('');
  /** 作品を追加するパネルを開いているか（12/11 TARO：＋→曜日→一覧→追加） */
  const [picking, setPicking] = useState(false);

  // ---------- 下書き（読めなくても動く） ----------
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return; // 戻すのは開いた時の1回だけ
    restored.current = true;
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const v = JSON.parse(raw) as { draft?: EntryDraft; step?: number; personIdx?: number };
        const d = v.draft;
        if (d && d.contact && typeof d.contact === 'object' && Array.isArray(d.people)) {
          const openIds = new Set(works.filter((w) => w.status === 'open').map((w) => w.id));
          const people = d.people.map((p) => ({
            ...newPerson(), ...p,
            // 前の下書きの「検討中」（12/3 にやめた選び方）は戻さない
            works: Object.fromEntries(Object.entries(p.works ?? {}).filter(([k, s]) => openIds.has(Number(k)) && s === 'in')),
          })) as DraftPerson[];
          const contact = { ...emptyDraft().contact, ...d.contact };
          let s = typeof v.step === 'number' && v.step >= 0 && v.step <= 6 ? (v.step as Step) : 0;
          if (s >= 2 && people.length === 0) s = 1;
          const pi = typeof v.personIdx === 'number' ? Math.min(Math.max(0, v.personIdx), Math.max(0, people.length - 1)) : 0;
          setDraft({ contact, people });
          setStep(s);
          setPersonIdx(pi);
        }
      }
    } catch {
      /* 下書きが読めなくても、空から始める */
    }
    setLoaded(true);
  }, [storageKey, works]);

  useEffect(() => {
    if (!loaded || step === 7) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ draft, step, personIdx }));
    } catch {
      /* 書けなくても続ける */
    }
  }, [loaded, storageKey, draft, step, personIdx]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step, personIdx]);

  // ---------- 金額（選ぶたびに 400ms 待って聞き、最後の答えだけを出す） ----------
  const quoteKey = useMemo(() => {
    const people: QuotePerson[] = draft.people.map((p) => ({
      lastName: p.sameAsContact ? draft.contact.lastName : p.lastName,
      firstName: p.sameAsContact ? draft.contact.firstName : p.firstName,
      lastKana: toKatakana(p.sameAsContact ? draft.contact.lastKana : p.lastKana).trim(),
      firstKana: toKatakana(p.sameAsContact ? draft.contact.firstKana : p.firstKana).trim(),
      birthday: p.birthday || null,
      works: Object.entries(p.works)
        .filter(([, v]) => v === 'in')
        .map(([k]) => ({ workId: Number(k), status: 'in' as const }))
        .sort((a, b) => a.workId - b.workId),
    }));
    return JSON.stringify(people);
  }, [draft]);
  const quoteSeq = useRef(0);
  const sendingRef = useRef(false);
  useEffect(() => {
    if (step !== 3 && step !== 5 && step !== 6) return;
    const my = ++quoteSeq.current;
    const t = setTimeout(async () => {
      try {
        const r = await quoteEntryAction(eventKey, pv, JSON.parse(quoteKey) as QuotePerson[]);
        if (my !== quoteSeq.current) return;
        if (r.ok) {
          setQuote({ lines: r.lines, total: r.total, totalIfAllIn: r.totalIfAllIn });
          setQuoteFailed(false);
        } else {
          setQuoteFailed(true);
        }
      } catch {
        if (my === quoteSeq.current) setQuoteFailed(true); // 「…」のままにせず、出せなかったと知らせる
      }
    }, step === 3 ? 400 : 0);
    return () => clearTimeout(t);
  }, [step, quoteKey, eventKey, pv]);

  // ---------- 書きかえ ----------
  const setContact = (k: keyof EntryDraft['contact'], v: string) => setDraft((d) => ({ ...d, contact: { ...d.contact, [k]: v } }));
  /** 確認のメールが合ったら、「一致しません」の文を消す（画面の文・サーバから返った文の両方） */
  const clearConfirmErr = (email: string, confirm: string) => {
    if (!emailsMatch(email, confirm)) return;
    const drop = (x: Record<string, string>) => {
      if (!('contact.emailConfirm' in x)) return x;
      const rest = { ...x };
      delete rest['contact.emailConfirm'];
      return rest;
    };
    setErrors(drop);
    setServerErrors(drop);
  };
  const updatePerson = (idx: number, fn: (p: DraftPerson) => DraftPerson) =>
    setDraft((d) => ({ ...d, people: d.people.map((p, i) => (i === idx ? fn(p) : p)) }));
  const go = (s: Step, pi?: number) => {
    setErrors({});
    setMsg(null);
    setPicking(false);
    setFDay('');
    if (s < 6) {
      // 中身を直しに戻ったら、「もうあります」の知らせと選んだ答えは消す（「送る」の前にもう一度確かめる）
      setSameEmailStop(false);
      setSamePhoneNotice(false);
      setSamePersonNotice(false);
      setConfirmNotFamily(false);
      setConfirmSamePerson(false);
    }
    if (pi !== undefined) setPersonIdx(pi);
    setStep(s);
  };
  // エラーは「contact.姓」「people.0.姓」のように前置きつきで持つ（出演者の画面に全員を並べるため。サーバの答えと同じ形）
  const err = (k: string) => errors[k] ?? serverErrors[k];
  /** 最初のエラーの所までスクロール（描いたあとに） */
  const scrollToFirstError = () =>
    setTimeout(() => document.querySelector('[data-err]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);

  const hasIn = draft.people.some((p) => Object.values(p.works).includes('in'));
  const pos = step <= 4 ? step : hasTshirt ? step : step - 1;

  // ---------- 画面1 → 2 ----------
  async function nextFrom1() {
    const e = prefixErrors(entryStepErrors(1, draft, 0, ctx), 'contact.');
    setErrors(e);
    setMsg(null);
    if (Object.keys(e).length > 0) { scrollToFirstError(); return; }
    setBusy(true);
    try {
      const r = await precheckEntryAction(eventKey, pv, { email: draft.contact.email, phone: '', people: [] });
      if (!r.ok) {
        setMsg(r.message);
        return;
      }
      if (r.sameEmail) {
        setSameEmailStop(true);
        return;
      }
      if (draft.people.length === 0) setDraft((d) => ({ ...d, people: [newPerson()] }));
      go(2, 0);
    } catch {
      setMsg(RECITAL_MSG.rate);
    } finally {
      setBusy(false);
    }
  }

  function otherEmail() {
    setContact('email', '');
    setContact('emailConfirm', '');
    setSameEmailStop(false);
    go(1);
  }

  // ---------- 画面2（出演者を全員）・画面3（人ごとに作品） ----------
  /** 出演者の画面の全員ぶんの確かめ（前置きつき） */
  const step2Errors = () =>
    Object.assign({}, ...draft.people.map((_, i) => prefixErrors(entryStepErrors(2, draft, i, ctx), `people.${i}.`))) as Record<string, string>;
  function nextFrom2() {
    const e = step2Errors();
    setErrors(e);
    if (Object.keys(e).length > 0) { scrollToFirstError(); return; }
    go(3, 0);
  }
  /** ご家族で何人出演するか。減らすときは後ろの人から消す（入力ずみなら一言確かめる） */
  function setPeopleCount(n: number) {
    const cur = draft.people.length;
    if (n === cur) return;
    if (n > cur) {
      setDraft((d) => ({ ...d, people: [...d.people, ...Array.from({ length: n - d.people.length }, newPerson)] }));
      return;
    }
    const removed = draft.people.slice(n);
    if (removed.some((x) => !isBlankPerson(x))) {
      const names = removed.map((x, k) => (isBlankPerson(x) ? `${n + k + 1}人目` : `${personName(draft, x)}さん`)).join('・');
      if (!window.confirm(`${names}の入力内容を消して、${n}人にします。よろしいですか？`)) return;
    }
    setDraft((d) => ({ ...d, people: d.people.slice(0, n) }));
    setErrors({});
    setPersonIdx((i) => Math.min(i, n - 1));
  }
  function nextFrom3() {
    const e = prefixErrors(entryStepErrors(3, draft, personIdx, ctx), `people.${personIdx}.`);
    setErrors(e);
    if (Object.keys(e).length > 0) { scrollToFirstError(); return; }
    if (personIdx < draft.people.length - 1) { go(3, personIdx + 1); return; }
    // 最後の人：上の名前から飛ばした人がいれば、その人へ戻す
    for (let i = 0; i < draft.people.length; i++) {
      const ei = prefixErrors(entryStepErrors(3, draft, i, ctx), `people.${i}.`);
      if (Object.keys(ei).length > 0) { go(3, i); setErrors(ei); return; }
    }
    go(hasTshirt ? 4 : 5);
  }
  function backFrom3() {
    if (personIdx > 0) go(3, personIdx - 1);
    else go(2);
  }
  function setWork(workId: number, v: 'in' | 'out') {
    updatePerson(personIdx, (p) => {
      const w = { ...p.works };
      if (v === 'out') delete w[workId];
      else {
        if (!(workId in w) && chosen(p) >= st.maxWorks) return p;
        w[workId] = v;
      }
      return { ...p, works: w };
    });
  }

  // ---------- 試し用：見本を入れる（試しの発表会の preview の時だけ。本番の発表会は試しの鍵でも出さない＝本番DBに架空の申込を作らない） ----------
  function fillSample() {
    if (!sampleOk) return;
    const rnd = Math.random().toString(36).slice(2, 8);
    if (step === 1) {
      setSameEmailStop(false);
      setDraft((d) => ({
        ...d,
        contact: {
          lastName: '試し', firstName: '花子', lastKana: 'タメシ', firstKana: 'ハナコ',
          email: `sample+${rnd}@example.com`, emailConfirm: `sample+${rnd}@example.com`, phone: `090${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
        },
      }));
    } else if (step === 2) {
      setDraft((d) => ({
        ...d,
        people: d.people.map((x, i) => ({
          ...x, sameAsContact: false, lastName: '試し', firstName: SAMPLE_FIRST[i % SAMPLE_FIRST.length][0],
          lastKana: 'タメシ', firstKana: SAMPLE_FIRST[i % SAMPLE_FIRST.length][1], birthday: `${2015 + i}-04-01`,
        })),
      }));
    } else if (step === 3) {
      const w = works.find((x) => x.status === 'open');
      if (w) setWork(w.id, 'in');
    } else if (step === 4) {
      const size = st.tshirtSizes[0] ?? null;
      setDraft((d) => ({ ...d, people: d.people.map((x) => ({ ...x, tshirtSize: size })) }));
    } else if (step === 6) {
      setChkRefund(true);
      setChkOthers(true);
      setConfirmNotFamily(true);
      setConfirmSamePerson(true);
    }
  }

  // ---------- 送る ----------
  /** 全部の画面の確かめをやり直す（下書きから戻った時など）。止まった画面へ行く */
  function allChecksOk(): boolean {
    const e1 = prefixErrors(entryStepErrors(1, draft, 0, ctx), 'contact.');
    if (Object.keys(e1).length > 0) { go(1); setErrors(e1); return false; }
    if (draft.people.length === 0) { go(1); return false; }
    const e2 = step2Errors();
    if (Object.keys(e2).length > 0) { go(2); setErrors(e2); return false; }
    for (let i = 0; i < draft.people.length; i++) {
      const e3 = prefixErrors(entryStepErrors(3, draft, i, ctx), `people.${i}.`);
      if (Object.keys(e3).length > 0) { go(3, i); setErrors(e3); return false; }
    }
    return true;
  }

  async function send() {
    if (sendingRef.current) return; // 素早い2回押しでも state はまだ古いので、ref で止める
    sendingRef.current = true;
    setBusy(true);
    setMsg(null);
    setServerErrors({});
    let finished = false;
    try {
      if (!allChecksOk()) return;
      const pre = await precheckEntryAction(eventKey, pv, {
        email: draft.contact.email,
        phone: draft.contact.phone,
        people: draft.people.map((p) => ({
          lastKana: toKatakana(p.sameAsContact ? draft.contact.lastKana : p.lastKana).trim(),
          firstKana: toKatakana(p.sameAsContact ? draft.contact.firstKana : p.firstKana).trim(),
          birthday: p.birthday,
        })),
        // 知らせを出した1回目で URL のメールはもう送った。答えたあとの2回目では送り直さない
        noResend: samePhoneNotice || samePersonNotice,
      });
      if (!pre.ok) { setMsg(pre.message); return; }
      let stop = false;
      if (pre.sameEmail) { setSameEmailStop(true); stop = true; }
      if (pre.samePhone && !confirmNotFamily) { setSamePhoneNotice(true); stop = true; }
      if (pre.samePersonIdx.length > 0 && !confirmSamePerson) { setSamePersonNotice(true); stop = true; }
      if (stop) return;

      const sub = draftToSubmission(draft, { eventKey, submitKey, confirmNotFamily, confirmSamePerson, consentAccepted: chkRefund && chkOthers, tshirtOn: hasTshirt });
      const r = await submitEntryAction(sub, pv, draft.contact.emailConfirm);
      if (r.ok) {
        finished = true;
        try { localStorage.removeItem(storageKey); } catch { /* 消せなくても進む */ }
        setDone({ token: r.token, refCode: r.refCode, view: r.view, total: r.total, gate: r.gate });
        go(7);
        return;
      }
      switch (r.code) {
        case 'same_phone': setSamePhoneNotice(true); break;
        case 'same_person': setSamePersonNotice(true); break;
        case 'same_email': setSameEmailStop(true); break;
        case 'invalid': setServerErrors(r.fieldErrors ?? {}); setMsg(r.message); break;
        default: setMsg(r.message); // busy・rate（同じ合い鍵のまま押し直せる）・before・closed・suspended
      }
    } catch {
      setMsg(RECITAL_MSG.busy);
    } finally {
      if (!finished) {
        sendingRef.current = false;
        setBusy(false);
      }
    }
  }

  // ---------- 表示の部品 ----------
  const totalText = quoteFailed ? <span className="text-base text-red-700">{QUOTE_FAILED}</span> : quote ? yenJa(quote.total) : '…';
  const person = draft.people[personIdx];
  const personLines = (i: number) => (quote?.lines ?? []).filter((l) => l.personId === i + 1);
  const householdLines = (quote?.lines ?? []).filter((l) => l.personId == null);
  const coopLine = householdLines.find((l) => l.itemCode === 'coop_ticket');
  const weekdaysOf = useMemo(() => new Map(works.map((w) => [w.id, workWeekdays(w.slotLabel)])), [works]);
  /** 作品がある曜日と、その数（曜日のボタンに出す） */
  const dayCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const w of works) for (const d of weekdaysOf.get(w.id) ?? []) m.set(d, (m.get(d) ?? 0) + 1);
    const rank = (d: string) => (WEEKDAY_CHARS as readonly string[]).indexOf(d);
    return [...m.entries()].sort((a, b) => rank(a[0]) - rank(b[0]));
  }, [works, weekdaysOf]);
  const shownWorks = works.filter((w) => {
    if (fDay && !(weekdaysOf.get(w.id) ?? []).includes(fDay)) return false;
    return true;
  });

  const kanaInput = (value: string, onChange: (v: string) => void, placeholder: string) => (
    <input
      type="text"
      className={RECITAL_INPUT_CLS}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onBlur={(e) => onChange(toKatakana(e.target.value))}
    />
  );

  const lineList = (lines: ChargeLine[]) => (
    <ul className="space-y-1 text-sm">
      {lines.map((l, i) => (
        <li key={i} className="flex justify-between gap-3">
          <span>{l.label}</span>
          <span className="shrink-0 font-bold">{yenJa(l.amount)}</span>
        </li>
      ))}
    </ul>
  );

  const backBtn = (onClick: () => void) => (
    <button type="button" onClick={onClick} className={btnSecondary}>
      戻る
    </button>
  );

  let body: ReactNode = null;

  if (step === 0) {
    body = (
      <section className="space-y-4">
        <div className={`${boxCls} space-y-3`}>
          <p className="text-base font-black">お申し込みの前に</p>
          {/* 12/3 TARO：3つの点を絵つきの行に */}
          <div className="space-y-4">
            <Bw6IconRow name="pay" title={<>お申し込みを<Bw6Marker>先に済ませていただいて大丈夫です</Bw6Marker>。</>}>
              お支払いは、{jpDate(st.payDue)}までにお願いいたします。
            </Bw6IconRow>
            <Bw6IconRow name="family" title={<>ごきょうだい・ご家族は、<Bw6Marker>1回のお申し込みでまとめて</Bw6Marker>ご登録ください。</>}>
              別々にお申し込みいただくと、ご家族の料金が適用されません。
            </Bw6IconRow>
            <Bw6IconRow name="apply" title="途中でやめても、続きから再開できます。">
              金額は、送信前に画面でご確認いただけます。
            </Bw6IconRow>
          </div>
          <Link href={`/bw6/guide${qs}`} className="inline-block text-sm font-bold text-navy-700 underline">
            詳細は「出演のご案内」をご覧ください
          </Link>
        </div>
        <button type="button" onClick={() => setShowFive((v) => !v)} className="text-sm font-bold text-navy-700 underline" aria-expanded={showFive}>
          {showFive ? 'お申し込みの流れを閉じる' : 'お申し込みの流れを見る'}
        </button>
        {showFive && <Bw6MoneySteps changeCloseLabel={slashDate(st.changeCloseAt)} payDueLabel={slashDate(st.payDue)} cardOn={st.cardOn} />}
        <button type="button" className={btnPrimary} onClick={() => go(1)}>
          お申し込みを始める
        </button>
        <Link href={`/bw6/resend${qs}`} className="block text-center text-sm font-bold text-navy-700 underline">
          お申し込み済みの方はこちら（お支払い・出演作品の追加・取り消し）
        </Link>
        <div className="flex justify-center gap-6 text-sm font-bold">
          <Link href={`/bw6/guide${qs}`} className="text-navy-700 underline">出演のご案内</Link>
          <Link href={`/bw6/fee${qs}`} className="text-navy-700 underline">料金表</Link>
        </div>
      </section>
    );
  } else if (step === 1) {
    const c = draft.contact;
    body = (
      <section className="space-y-4">
        {/* 12/3 TARO「保護者のを入れなきゃいけないっていうのが、はっきり分かりづらい」 */}
        <div className="flex items-center gap-3">
          <Bw6Illust name="family" size={48} />
          <div className="min-w-0">
            <h2 className="text-xl font-black leading-snug">保護者の方のお名前とご連絡先</h2>
            <p className="mt-1 text-sm font-bold leading-relaxed">出演するお子さまのお名前は、次の画面で入力します。</p>
          </div>
        </div>
        <div className="space-y-0.5 text-xs leading-relaxed text-navy-700/70">
          <p>成人の方が出演される場合は、ご本人の情報をご入力ください。</p>
          <p>高校生の方は、保護者の方と一緒にご入力ください。</p>
        </div>
        <div className={`${boxCls} space-y-4`}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="姓" error={err('contact.lastName')}>
            <input type="text" autoComplete="family-name" className={RECITAL_INPUT_CLS} value={c.lastName} onChange={(e) => setContact('lastName', e.target.value)} />
          </Field>
          <Field label="名" error={err('contact.firstName')}>
            <input type="text" autoComplete="given-name" className={RECITAL_INPUT_CLS} value={c.firstName} onChange={(e) => setContact('firstName', e.target.value)} />
          </Field>
          <Field label="セイ" error={err('contact.lastKana')}>
            {kanaInput(c.lastKana, (v) => setContact('lastKana', v), 'ヤマダ')}
          </Field>
          <Field label="メイ" error={err('contact.firstKana')}>
            {kanaInput(c.firstKana, (v) => setContact('firstKana', v), 'ハナコ')}
          </Field>
        </div>
        <Field label="メールアドレス" error={err('contact.email')}>
          <input type="email" inputMode="email" autoComplete="email" className={RECITAL_INPUT_CLS} value={c.email} onChange={(e) => { setContact('email', e.target.value); setSameEmailStop(false); clearConfirmErr(e.target.value, c.emailConfirm); }} />
        </Field>
        {/* 12/7 TARO：入力ミスを防ぐため2回入れてもらう。貼り付けは止めない（止めると使いにくい） */}
        <Field label="メールアドレス（確認）" hint="確認のため、もう一度入力してください" error={err('contact.emailConfirm')}>
          <input
            type="email"
            inputMode="email"
            autoComplete="email"
            className={RECITAL_INPUT_CLS}
            value={c.emailConfirm}
            onChange={(e) => { setContact('emailConfirm', e.target.value); setSameEmailStop(false); clearConfirmErr(c.email, e.target.value); }}
            onBlur={(e) => {
              if (e.target.value.trim() !== '' && !emailsMatch(c.email, e.target.value)) setErrors((x) => ({ ...x, 'contact.emailConfirm': EMAIL_MISMATCH_MSG }));
            }}
          />
        </Field>
        <Field label="電話番号" hint="本番当日に連絡のつく番号" error={err('contact.phone')}>
          <input type="tel" inputMode="tel" autoComplete="tel" className={RECITAL_INPUT_CLS} value={c.phone} onChange={(e) => setContact('phone', e.target.value)} />
        </Field>
        </div>
        {sameEmailStop ? (
          <div className="space-y-3">
            <div className={stopCls}>
              <p>{STOP_SAME_EMAIL}</p>
            </div>
            <button type="button" className={btnSecondary} onClick={otherEmail}>
              別のメールアドレスで申し込む
            </button>
          </div>
        ) : (
          <button type="button" className={btnPrimary} disabled={busy} onClick={nextFrom1}>
            次へ
          </button>
        )}
        {backBtn(() => go(0))}
      </section>
    );
  } else if (step === 2 && draft.people.length > 0) {
    const thisYear = Number(todayYmd.slice(0, 4));
    const years = Array.from({ length: 91 }, (_, i) => String(thisYear - i));
    const many = draft.people.length > 1;
    // 12/3 TARO「もう一人追加だと2に戻る感じがやりづらい」→ 出演する人を、この画面で全員入れる
    const card = (p: DraftPerson, i: number) => {
      const pre = `people.${i}.`;
      const [by = '', bm = '', bd = ''] = p.birthday ? p.birthday.split('-') : [];
      const setBirth = (part: 0 | 1 | 2, v: string) => {
        const parts = [by, bm, bd];
        parts[part] = v;
        updatePerson(i, (x) => ({ ...x, birthday: parts.every((s) => s === '') ? '' : parts.join('-') }));
      };
      const someoneElseIsContact = draft.people.some((x, j) => j !== i && x.sameAsContact);
      const contactErr = err(`${pre}sameAsContact`) ?? serverErrors[`${pre}isContact`];
      return (
        <div className="space-y-3">
          {many && <p className="text-lg font-black">{i + 1}人目</p>}
          {!someoneElseIsContact && (
            <button
              type="button"
              className={`min-h-12 w-full rounded-2xl border-2 px-4 py-3 text-base font-bold ${p.sameAsContact ? 'border-brand-600 bg-brand-600 text-white' : 'border-navy-700 bg-white text-navy-700'}`}
              aria-pressed={p.sameAsContact}
              onClick={() => updatePerson(i, (x) => ({ ...x, sameAsContact: !x.sameAsContact }))}
            >
              ご連絡先の方と同じ{p.sameAsContact ? '（選択中）' : ''}
            </button>
          )}
          {contactErr && <p className={errCls} data-err>{contactErr}</p>}
          {p.sameAsContact ? (
            <div className={`${boxCls} text-sm`}>
              <p className="font-bold">{draft.contact.lastName} {draft.contact.firstName}（{toKatakana(draft.contact.lastKana)} {toKatakana(draft.contact.firstKana)}）</p>
              <p className="mt-1 text-sm text-navy-700/70">お名前は、パンフレットとエンドロールに掲載します</p>
            </div>
          ) : (
            <div className={`${boxCls} space-y-3`}>
              <p className="text-sm text-navy-700/70">お名前は、パンフレットとエンドロールに掲載します</p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="姓" error={err(`${pre}lastName`)}>
                  <input type="text" className={RECITAL_INPUT_CLS} value={p.lastName} onChange={(e) => updatePerson(i, (x) => ({ ...x, lastName: e.target.value }))} />
                </Field>
                <Field label="名" error={err(`${pre}firstName`)}>
                  <input type="text" className={RECITAL_INPUT_CLS} value={p.firstName} onChange={(e) => updatePerson(i, (x) => ({ ...x, firstName: e.target.value }))} />
                </Field>
                <Field label="セイ" error={err(`${pre}lastKana`)}>
                  {kanaInput(p.lastKana, (v) => updatePerson(i, (x) => ({ ...x, lastKana: v })), 'ヤマダ')}
                </Field>
                <Field label="メイ" error={err(`${pre}firstKana`)}>
                  {kanaInput(p.firstKana, (v) => updatePerson(i, (x) => ({ ...x, firstKana: v })), 'ハナコ')}
                </Field>
              </div>
            </div>
          )}
          <div className={`${boxCls} space-y-5`}>
            <div>
              <span className="block text-base font-bold">
                生年月日
                <ReqTag />
              </span>
              <div className="mt-1 grid grid-cols-[2fr_1fr_1fr] gap-2">
                <select aria-label="年" className={RECITAL_INPUT_CLS} value={by} onChange={(e) => setBirth(0, e.target.value)}>
                  <option value="">年</option>
                  {years.map((y) => <option key={y} value={y}>{y}年</option>)}
                </select>
                <select aria-label="月" className={RECITAL_INPUT_CLS} value={bm} onChange={(e) => setBirth(1, e.target.value)}>
                  <option value="">月</option>
                  {Array.from({ length: 12 }, (_, k) => String(k + 1).padStart(2, '0')).map((m) => <option key={m} value={m}>{Number(m)}月</option>)}
                </select>
                <select aria-label="日" className={RECITAL_INPUT_CLS} value={bd} onChange={(e) => setBirth(2, e.target.value)}>
                  <option value="">日</option>
                  {Array.from({ length: 31 }, (_, k) => String(k + 1).padStart(2, '0')).map((d) => <option key={d} value={d}>{Number(d)}日</option>)}
                </select>
              </div>
              <p className="mt-1.5 text-sm text-navy-700/70">生年月日は、学年別の名簿、控室の割り当て、会員情報の確認に使用します</p>
              {err(`${pre}birthday`) && <p className={errCls} data-err>{err(`${pre}birthday`)}</p>}
            </div>
            <Field
              label="Instagram"
              optional
              hint={
                <>
                  発表会の投稿でタグ付けさせていただくために使います。
                  <br />
                  保護者の方のアカウントでも構いません（どなたのアカウントかを添えてください）。
                </>
              }
            >
              <input type="text" autoCapitalize="none" autoCorrect="off" className={RECITAL_INPUT_CLS} value={p.instaHandle} placeholder="@boom_sendai（母）" onChange={(e) => updatePerson(i, (x) => ({ ...x, instaHandle: e.target.value }))} />
            </Field>
          </div>
        </div>
      );
    };
    body = (
      <section className="space-y-5">
        <div className={`${boxCls} space-y-2`}>
          <p className="text-base font-black">ご家族で何人出演しますか？</p>
          <div className="flex gap-2" role="radiogroup" aria-label="ご家族で何人出演しますか">
            {Array.from({ length: MAX_PEOPLE }, (_, k) => k + 1).map((n) => (
              <button key={n} type="button" role="radio" aria-checked={draft.people.length === n} className={chipCls(draft.people.length === n)} onClick={() => setPeopleCount(n)}>
                {n}人
              </button>
            ))}
          </div>
        </div>
        {draft.people.map((p, i) => (
          <div key={p.tempId} className={i > 0 ? 'border-t-2 border-sand-200 pt-5' : ''}>
            {card(p, i)}
          </div>
        ))}
        <button type="button" className={btnPrimary} onClick={nextFrom2}>
          次へ
        </button>
        {backBtn(() => go(1))}
      </section>
    );
  } else if (step === 3 && person) {
    const p = person;
    const pre = `people.${personIdx}.`;
    const limit = chosen(p) >= st.maxWorks;
    const notice = workCountNotice(p);
    const many = draft.people.length > 1;
    const isLast = personIdx === draft.people.length - 1;
    const chosenIds = Object.entries(p.works)
      .filter(([, v]) => v === 'in')
      .map(([k]) => Number(k));
    const otherCount = works.filter((w) => (weekdaysOf.get(w.id) ?? []).length === 0).length;
    const OTHER = 'other';
    const dayWorks = fDay === OTHER ? works.filter((w) => (weekdaysOf.get(w.id) ?? []).length === 0) : shownWorks;
    const subOf = (w: PublicWork) =>
      [w.slotLabel, w.instructors.length > 0 ? `担当：${w.instructors.join('・')}` : ''].filter(Boolean).join('　');
    const closePicker = () => { setPicking(false); setFDay(''); };
    const addWork = (id: number) => { setWork(id, 'in'); closePicker(); };
    body = (
      <section className="space-y-4">
        {many && (
          <div className="flex gap-2 overflow-x-auto" role="tablist" aria-label="出演者">
            {draft.people.map((x, i) => (
              <button
                key={x.tempId}
                type="button"
                role="tab"
                aria-selected={i === personIdx}
                onClick={() => i !== personIdx && go(3, i)}
                className={`min-h-11 shrink-0 rounded-xl border-2 px-3 py-1.5 text-sm font-bold ${i === personIdx ? 'border-brand-600 bg-brand-600 text-white' : 'border-sand-300 bg-white text-navy-700'}`}
              >
                {i + 1}人目 {personName(draft, x)}さん
              </button>
            ))}
          </div>
        )}
        <p className="text-lg font-black">{personName(draft, p)}さんの出演作品</p>
        <div className={leadCls}>
          <p>通っているクラスの作品をお選びください（ご不明な場合は担当インストラクターへ）。</p>
          <p>{laterAddLine(st.changeCloseAt)}</p>
          <Bw6More>
            <p>人数の少ないクラスは、他のクラスと合同で作品を制作する場合があります。</p>
          </Bw6More>
        </div>
        {/* 12/11 TARO：＋を押す → 何曜日？ → その曜日の一覧 → 押すと「○作品目」に入る */}
        <div className="space-y-2">
          {chosenIds.map((id, i) => {
            const w = worksById.get(id);
            return (
              <div key={id} className="flex items-center gap-3 rounded-2xl border-2 border-brand-600 bg-brand-50 px-4 py-3 text-navy-700">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-black text-brand-700">{i + 1}作品目</p>
                  <p className="text-base font-black leading-snug">{w?.title ?? '作品'}</p>
                  {w && subOf(w) && <p className="mt-0.5 text-sm leading-snug text-navy-700/80">{subOf(w)}</p>}
                </div>
                <button type="button" className={btnSmall} onClick={() => setWork(id, 'out')}>外す</button>
              </div>
            );
          })}
          {chosenIds.length === 0 && !picking && (
            <p className="rounded-xl bg-sand-50 px-4 py-3 text-sm">まだ作品が選ばれていません。下の「＋」から追加してください。</p>
          )}
        </div>

        {picking ? (
          <div className={`${boxCls} space-y-3 border-2 border-brand-600`}>
            {fDay === '' ? (
              <>
                <p className="text-lg font-black">何曜日のクラスですか？</p>
                <div className="grid grid-cols-4 gap-2">
                  {dayCounts.map(([d]) => (
                    <button key={d} type="button" className={chipCls(false)} onClick={() => setFDay(d)}>
                      {d}
                    </button>
                  ))}
                  {otherCount > 0 && (
                    <button type="button" className={`${chipCls(false)} col-span-2 text-base`} onClick={() => setFDay(OTHER)}>
                      そのほか
                    </button>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-lg font-black">{fDay === OTHER ? 'そのほかの作品' : `${fDay}曜日のクラス`}</p>
                  <button type="button" className="text-sm font-bold text-navy-700 underline" onClick={() => setFDay('')}>
                    ← 曜日を選び直す
                  </button>
                </div>
                <p className="text-sm">出演する作品を押してください。</p>
                <div className="space-y-2">
                  {dayWorks.length === 0 && <p className="text-center text-sm">該当する作品がありません</p>}
                  {dayWorks.map((w) => {
                    const added = p.works[w.id] === 'in';
                    const isDraft = w.status === 'draft';
                    return (
                      <button
                        key={w.id}
                        type="button"
                        disabled={added || isDraft}
                        onClick={() => addWork(w.id)}
                        className={`block w-full rounded-2xl border-2 px-4 py-3 text-left text-navy-700 ${added || isDraft ? 'border-sand-200 bg-sand-50 opacity-50' : 'border-sand-300 bg-white active:bg-brand-50'}`}
                      >
                        <span className="flex items-start justify-between gap-2">
                          <span className="text-base font-black leading-snug">{w.title}</span>
                          {added && <span className="shrink-0 text-xs font-black text-brand-700">追加済み</span>}
                          {!added && w.feeType === 'extra' && w.extraFee != null && (
                            <span className="shrink-0 rounded-md bg-sand-100 px-2 py-0.5 text-xs font-bold">別料金 {yenJa(w.extraFee)}</span>
                          )}
                        </span>
                        {subOf(w) && <span className="mt-0.5 block text-sm leading-snug text-navy-700/80">{subOf(w)}</span>}
                        {w.publicNote && <span className="mt-1 block text-xs leading-snug text-navy-700/80">{w.publicNote}</span>}
                        {isDraft && <span className="mt-1 block text-xs font-bold">準備中（決まり次第、マイページから追加いただけます）</span>}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
            <button type="button" className={btnSecondary} onClick={closePicker}>
              やめる
            </button>
          </div>
        ) : limit ? (
          <p className="rounded-xl bg-sand-50 px-4 py-3 text-center text-sm font-bold">お1人{st.maxWorks}作品までです。</p>
        ) : (
          <button
            type="button"
            onClick={() => setPicking(true)}
            className="flex min-h-16 w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand-600 bg-white px-4 py-4 text-lg font-black text-brand-700"
          >
            <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-2xl leading-none text-white">＋</span>
            {chosenIds.length === 0 ? '出演する作品を追加する' : `${chosenIds.length + 1}作品目を追加する`}
          </button>
        )}
        <p className="text-sm">
          MOCCHINナンバーのお申し込みは、別のページから承ります
          <Link href="/mocchin" className="ml-2 font-bold text-navy-700 underline">こちら</Link>
        </p>
        {notice && <p className={stopCls}>{notice}</p>}
        {err(`${pre}works`) && <p className={errCls} data-err>{err(`${pre}works`)}</p>}
        <div className={`${boxCls} space-y-2`}>
          <p className="text-sm font-bold text-navy-700/70">ご家族の合計（現在）</p>
          <p className="text-4xl font-black text-brand-700">{totalText}</p>
          {quote && coopLine && <CoopNet total={quote.total} coop={coopLine.amount} className="pb-1" />}
          {many && <p className="text-xs">{FAMILY_BEST_LINE}</p>}
          {/* 12/3 TARO：協力チケットが出ていないと合計との差がわからない → ご家族共通の行も出す */}
          {many ? (
            <>
              {draft.people.map((x, i) => (
                <div key={x.tempId} className="border-t border-sand-200 pt-2">
                  <p className="text-sm font-bold">{personName(draft, x)}さん</p>
                  {lineList(personLines(i))}
                </div>
              ))}
              {householdLines.length > 0 && (
                <div className="border-t border-sand-200 pt-2">
                  <p className="text-sm font-bold">ご家族共通</p>
                  {lineList(householdLines)}
                </div>
              )}
            </>
          ) : (
            <>
              <p className="pt-2 text-sm font-bold">内訳</p>
              {lineList([...personLines(0), ...householdLines])}
            </>
          )}
        </div>
        <button type="button" className={btnPrimary} onClick={nextFrom3}>
          次へ
        </button>
        {backBtn(backFrom3)}
        {isLast && (
          <p className="text-center text-sm leading-relaxed">
            ご家族を追加するときは、
            <button type="button" className="font-bold text-navy-700 underline" onClick={() => go(2)}>
              「出演者」の画面
            </button>
            に戻って人数を変えてください。
          </p>
        )}
      </section>
    );
  } else if (step === 4) {
    body = (
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <Bw6Illust name="tshirt" size={56} />
          <TshirtPurpose className="min-w-0" />
        </div>
        <div className={`${boxCls} space-y-4`}>
        <TshirtSizeChartButton />
        {draft.people.map((p, i) => (
          <Field key={p.tempId} label={`${personName(draft, p)}さんのサイズ`} optional error={serverErrors[`people.${i}.tshirtSize`]}>
            <select className={RECITAL_INPUT_CLS} value={p.tshirtSize ?? ''} onChange={(e) => updatePerson(i, (x) => ({ ...x, tshirtSize: e.target.value === '' ? null : e.target.value }))}>
              <option value="">あとで選ぶ</option>
              {st.tshirtSizes.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
        ))}
        </div>
        <button type="button" className={btnPrimary} onClick={() => go(5)}>
          次へ
        </button>
        {backBtn(() => go(3, draft.people.length - 1))}
      </section>
    );
  } else if (step === 5) {
    body = (
      <section className="space-y-4">
        <div className={`${boxCls} space-y-3`}>
          <p className="text-sm font-bold text-navy-700/70">ご家族の合計</p>
          <p className="text-5xl font-black text-brand-700">{totalText}</p>
          {quote && coopLine && <CoopNet total={quote.total} coop={coopLine.amount} className="pb-1" />}
          {draft.people.map((p, i) => (
            <div key={p.tempId} className="border-t border-sand-200 pt-2">
              <p className="text-sm font-bold">{personName(draft, p)}さん</p>
              {lineList(personLines(i))}
            </div>
          ))}
          {householdLines.length > 0 && (
            <div className="border-t border-sand-200 pt-2">
              <p className="text-sm font-bold">ご家族共通</p>
              {lineList(householdLines)}
            </div>
          )}
        </div>
        <div className={`${boxCls} space-y-2 text-sm leading-relaxed`}>
          <p>お申し込みを先に済ませていただいて大丈夫です。お支払いは、<Bw6Marker>{jpDate(st.payDue)}までに</Bw6Marker>お願いいたします。</p>
          <p>お支払いは、お申し込みのあとすぐにマイページからもできます。お早めのお支払いにご協力をお願いいたします。</p>
          <p>お支払いの確認をもって、お申し込み完了となります。</p>
          <p>{FAMILY_BEST_LINE}</p>
        </div>
        {st.extraCostsText.trim() !== '' && (
          <div className={boxCls}>
            <p className="text-sm font-bold">そのほかの費用</p>
            <p className="mt-1 whitespace-pre-line text-sm">{st.extraCostsText}</p>
          </div>
        )}
        <button type="button" className={btnPrimary} onClick={() => go(6)}>
          次へ
        </button>
        {backBtn(() => (hasTshirt ? go(4) : go(3, draft.people.length - 1)))}
      </section>
    );
  } else if (step === 6) {
    const c = draft.contact;
    const consentItems = st.consentItems.split('\n').map((s) => s.trim()).filter((s) => s !== '');
    const zeroWithIn = quote !== null && quote.total === 0 && hasIn;
    const blocked = !chkRefund || !chkOthers || (samePhoneNotice && !confirmNotFamily) || (samePersonNotice && !confirmSamePerson) || sameEmailStop;
    const serverErrList = Object.entries(serverErrors);
    body = (
      <section className="space-y-4">
        <div className={`${boxCls} space-y-2`}>
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold">ご連絡先（保護者の方）</p>
            <button type="button" className={btnSmall} onClick={() => go(1)}>直す</button>
          </div>
          <p className="text-sm">{c.lastName} {c.firstName}（{toKatakana(c.lastKana)} {toKatakana(c.firstKana)}）</p>
          <div className="rounded-xl bg-sand-50 px-3 py-2">
            <p className="break-all text-2xl font-black leading-snug">{c.email}</p>
            <p className="mt-0.5 text-sm font-bold text-navy-700/80">このアドレスに控えが届きます</p>
          </div>
          <p className="text-sm">{c.phone}</p>
        </div>
        {draft.people.map((p, i) => (
          <div key={p.tempId} className={`${boxCls} space-y-1 text-sm`}>
            <div className="flex items-center justify-between">
              <p className="font-bold">{personName(draft, p)}さん</p>
              <button type="button" className={btnSmall} onClick={() => go(2, i)}>直す</button>
            </div>
            <p>生年月日：{p.birthday}</p>
            {p.instaHandle.trim() && <p>Instagram：{p.instaHandle.trim()}</p>}
            {hasTshirt && <p>Tシャツ：{p.tshirtSize ?? 'あとで選ぶ'}</p>}
            <ul className="list-disc pl-5">
              {Object.entries(p.works)
                .filter(([, v]) => v === 'in')
                .map(([k]) => (
                  <li key={k}>{worksById.get(Number(k))?.title ?? '作品'}（出演する）</li>
                ))}
            </ul>
            {/* 「直す」はお名前・生年月日（出演者の画面）、作品はその人の作品の画面へ */}
            <div className="flex justify-end pt-1">
              <button type="button" className={btnSmall} onClick={() => go(3, i)}>作品を直す</button>
            </div>
          </div>
        ))}
        <div className={boxCls}>
          <p className="text-sm font-bold text-navy-700/70">合計</p>
          <p className="text-3xl font-black text-brand-700">{totalText}</p>
        </div>

        {/* 12/11 TARO：見づらい → 字を大きく・1項目ずつ区切り・**大事な所** は太字＋マーカー（MarkedText） */}
        {st.privacyText.trim() !== '' && (
          <div className={`${boxCls} space-y-3`}>
            <p className="text-lg font-black">個人情報の取り扱い</p>
            <ul className="space-y-2.5">
              {st.privacyText.split('\n').map((x) => x.trim().replace(/^・\s*/, '')).filter((x) => x !== '').map((x, i) => (
                <li key={i} className="flex gap-2 text-[15px] leading-relaxed">
                  <span aria-hidden className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-600" />
                  <span><MarkedText text={x} /></span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {consentItems.length > 0 && (
          <div className={`${boxCls} space-y-3`}>
            <p className="text-lg font-black">同意事項</p>
            <ol className="space-y-3">
              {consentItems.map((x, i) => (
                <li key={i} className="flex gap-3 border-t border-sand-200 pt-3 text-[15px] leading-relaxed first:border-t-0 first:pt-0">
                  <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy-700 text-xs font-black text-white">{i + 1}</span>
                  <span><MarkedText text={x} /></span>
                </li>
              ))}
            </ol>
          </div>
        )}
        <div className="space-y-3">
          <label className="flex min-h-12 items-start gap-3 rounded-2xl bg-white p-4 text-base font-bold shadow-[0_2px_12px_rgba(16,16,64,0.08)]">
            <input type="checkbox" className="mt-0.5 h-6 w-6 shrink-0 accent-brand-600" checked={chkRefund} onChange={(e) => setChkRefund(e.target.checked)} />
            お支払い後のご返金はいたしかねることを確認しました
          </label>
          <label className="flex min-h-12 items-start gap-3 rounded-2xl bg-white p-4 text-base font-bold shadow-[0_2px_12px_rgba(16,16,64,0.08)]">
            <input type="checkbox" className="mt-0.5 h-6 w-6 shrink-0 accent-brand-600" checked={chkOthers} onChange={(e) => setChkOthers(e.target.checked)} />
            上記の同意事項をすべて確認しました
          </label>
          {serverErrors.consentAccepted && <p className={errCls}>{serverErrors.consentAccepted}</p>}
        </div>

        {sameEmailStop && (
          <div className="space-y-3">
            <div className={stopCls}>
              <p>{STOP_SAME_EMAIL}</p>
            </div>
            <button type="button" className={btnSecondary} onClick={otherEmail}>
              別のメールアドレスで申し込む
            </button>
          </div>
        )}
        {samePhoneNotice && (
          <div className={stopCls}>
            <p>{SAME_PHONE_LINE}</p>
            <label className="mt-3 flex items-center gap-3">
              <input type="checkbox" className="h-5 w-5 accent-brand-600" checked={confirmNotFamily} onChange={(e) => setConfirmNotFamily(e.target.checked)} />
              家族ではない
            </label>
          </div>
        )}
        {samePersonNotice && (
          <div className={stopCls}>
            <p>{SAME_PERSON_LINE}</p>
            <label className="mt-3 flex items-center gap-3">
              <input type="checkbox" className="h-5 w-5 accent-brand-600" checked={confirmSamePerson} onChange={(e) => setConfirmSamePerson(e.target.checked)} />
              このまま進む
            </label>
          </div>
        )}
        {serverErrList.length > 0 && (
          <ul className="space-y-1 rounded-xl border border-red-300 bg-white p-3 text-sm text-red-700">
            {serverErrList.map(([k, v]) => <li key={k}>{fieldLabel(k, draft)}：{v}</li>)}
          </ul>
        )}

        <p className="text-sm font-bold leading-relaxed">
          {zeroWithIn ? '送信すると、お申し込みが完了します。お支払いはありません。' : '送信すると「仮受付」となります。お支払いは、このあとマイページからお願いいたします。'}
        </p>
        <button type="button" className={btnPrimary} disabled={blocked || busy} onClick={send}>
          {busy ? '送信しています…' : '送信する'}
        </button>
        {backBtn(() => go(5))}
      </section>
    );
  } else if (step === 7 && done) {
    const ds = doneScreen({ view: done.view, total: done.total, gate: done.gate, payOpenAt: st.payOpenAt, payDue: st.payDue });
    body = (
      <section className="space-y-4">
        <p className="text-center text-2xl font-black text-brand-700">お申し込みを受け付けました</p>
        <div className={`${boxCls} space-y-2 text-center`}>
          <p className="text-sm font-bold">整理番号</p>
          <p className="text-5xl font-black tracking-widest">{done.refCode}</p>
          <p className="pt-2 text-sm font-bold text-navy-700/70">現在の金額</p>
          <p className="text-3xl font-black text-brand-700">{yenJa(done.total)}</p>
        </div>
        <div className="space-y-2 text-sm leading-relaxed">
          {ds.lines.map((l, i) => <p key={i}>{l}</p>)}
        </div>
        <Link href={`/bw6/my?t=${encodeURIComponent(done.token)}`} className={btnPrimary}>
          {ds.button}
        </Link>
        <div className={boxCls}>
          <p className="text-sm font-bold">このあとのお手続き</p>
          <ol className="mt-2 list-decimal pl-5 text-sm">
            <li>控えのメールが届いているか、ご確認ください。</li>
          </ol>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-bold">控えのメールが届いていない場合</p>
          {st.lineUrl ? (
            <a href={st.lineUrl} target="_blank" rel="noreferrer noopener" className={btnSecondary}>
              公式LINEへ
            </a>
          ) : (
            <p className="text-sm">公式LINEでお知らせください</p>
          )}
        </div>
      </section>
    );
  }

  if (body === null) {
    // 下書きの形がこわれていた時など。連絡する人の画面から入り直す
    body = (
      <button type="button" className={btnPrimary} onClick={() => go(1)}>
        最初から入力する
      </button>
    );
  }

  return (
    <Bw6Page>
      {preview && <p className="bg-brand-600 px-3 py-1.5 text-center text-xs font-bold text-white">試し用の表示です</p>}
      <Bw6Band title="出演のお申し込み">
        {step !== 7 && (
          <p className="inline-block rounded-lg bg-amber-50 px-3 py-1.5 font-bold text-navy-700">{slashDateTime(st.entryCloseAt)} までに送信してください</p>
        )}
      </Bw6Band>
      <main className="space-y-5 px-4 pt-5 text-navy-700">
        {step >= 1 && step <= 6 && <Bw6Progress pos={pos} count={stepCount} label={STEP_LABEL[step]} />}
        {sampleOk && step >= 1 && step <= 6 && step !== 5 && (
          <button
            type="button"
            onClick={fillSample}
            className="min-h-12 w-full rounded-2xl border-2 border-dashed border-brand-600 bg-brand-50 px-4 py-2 text-base font-bold text-brand-700"
          >
            見本を入れる（試し用）
          </button>
        )}
        {body}
        {msg && <p className="rounded-2xl border-2 border-red-300 bg-white p-4 text-sm font-bold text-red-700">{msg}</p>}
      </main>
    </Bw6Page>
  );
}
