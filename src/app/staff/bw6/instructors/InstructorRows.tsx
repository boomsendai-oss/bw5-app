'use client';

// BW6 発表会のイントラの鍵の画面の行（段階2 Task 13）。担当ごとに1枚のカード（スマホの幅でも使える）。
// 鍵を作る／作り直す・止めるは、名前を選ぶ＋2段階（confirm() のダイアログは使わない）。貼る文は出して写すだけ（送らない）。
// 頼みごとの「すんだ」（作品ごとは作品ごとに）。イントラがページで入れる物（使う曲・Tシャツ・リハ）は、ここに渡さない（画面の下の「入った答え」で見る）。
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import StaffNamePicker from '@/components/recital/StaffNamePicker';
import { askAnswerKey } from '@/lib/recitalInstructor';
import { issueLinkAction, pasteTextAction, revokeLinkAction, setAskAction, setTshirtSizeAction } from './actions';

const BTN_MAIN = 'rounded-lg bg-brand-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50';
const BTN_SUB = 'rounded-lg border border-sand-300 bg-white px-3 py-2 text-sm text-navy-700 disabled:opacity-50';
const SELECT_CLS = 'rounded-md border border-sand-300 bg-white px-2 py-1 text-base text-slate-900';

export type AskView = {
  id: number; askNo: number; askKey: string; target: 'work' | 'instructor'; title: string; dueLabel: string; tentativeOk: boolean;
  dueOn: string; dueNote: string; byInstructor: boolean;
};
export type RowView = {
  linkId: number | null; instructorId: number | null; displayName: string; kindLabel: string;
  works: { workId: number; workCode: string; title: string }[]; hasLink: boolean; openedLabel: string | null;
  /** 今のTシャツのサイズ（イントラかスタッフが入れた a08 の答え。まだは null） */
  tshirtSize: string | null;
};
type Answers = Record<string, { status: string }>;

export default function InstructorRows(props: { ev: string; rows: RowView[]; asks: AskView[]; answers: Answers; sizes: string[] | null }) {
  const [name, setName] = useState('');
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-sand-200 bg-white p-3 text-sm text-navy-700">
        <span>押す人</span>
        <StaffNamePicker value={name} onChange={setName} />
      </div>
      {props.rows.map((r) => (
        <Row key={`${r.instructorId ?? 'n'}:${r.displayName}`} {...props} row={r} name={name} />
      ))}
    </div>
  );
}

function Row(props: { ev: string; row: RowView; asks: AskView[]; answers: Answers; sizes: string[] | null; name: string }) {
  const { ev, row, asks, answers, sizes, name } = props;
  const router = useRouter();
  const [confirm, setConfirm] = useState<'issue' | 'revoke' | null>(null);
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  const ask = (step: 'issue' | 'revoke') => {
    if (!name) { setError('名前を選んでください'); return; }
    setError('');
    setConfirm(step);
  };
  const run = (fn: () => Promise<{ ok: true; text?: string } | { ok: false; error: string }>) => {
    startTransition(async () => {
      const r = await fn();
      setConfirm(null);
      if (!r.ok) { setError(r.error); return; }
      setError('');
      if ('text' in r && typeof r.text === 'string') { setText(r.text); setCopied(false); }
      router.refresh();
    });
  };
  const issue = () => run(async () => issueLinkAction(ev, { instructorId: row.instructorId, displayName: row.displayName }, name));
  const revoke = () => run(async () => {
    const r = await revokeLinkAction(ev, row.linkId ?? 0, name);
    if (r.ok) setText('');
    return r;
  });
  const showText = () => run(async () => pasteTextAction(ev, row.linkId ?? 0));
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setError('写せませんでした。文を長押しして写してください'); }
  };

  return (
    <section className="rounded-xl border border-sand-200 bg-white p-4 text-navy-700">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-lg font-bold text-navy-800">{row.displayName}</h2>
        <span className="text-xs text-sand-800">{row.kindLabel}</span>
        {row.hasLink ? (
          <span className="rounded bg-brand-50 px-2 text-xs font-bold text-brand-700">鍵あり</span>
        ) : (
          <span className="rounded bg-sand-100 px-2 text-xs text-sand-800">鍵なし</span>
        )}
        {row.hasLink && <span className="text-xs text-sand-800">{row.openedLabel ? `最後に開いた ${row.openedLabel}` : 'まだ開いていません'}</span>}
      </div>
      {row.works.length > 0 && (
        <p className="mt-1 text-sm">
          {row.works.map((w) => `${w.title}（${w.workCode}）`).join('、')}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {confirm === 'issue' ? (
          <>
            <button type="button" onClick={issue} disabled={pending} className={BTN_MAIN}>
              {row.hasLink ? 'はい、作り直す（古いURLは使えなくなります）' : 'はい、鍵を作る'}
            </button>
            <button type="button" onClick={() => setConfirm(null)} disabled={pending} className={BTN_SUB}>やめる</button>
          </>
        ) : confirm === 'revoke' ? (
          <>
            <button type="button" onClick={revoke} disabled={pending} className={BTN_MAIN}>はい、止める（URLは使えなくなります）</button>
            <button type="button" onClick={() => setConfirm(null)} disabled={pending} className={BTN_SUB}>やめる</button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => ask('issue')} disabled={pending} className={BTN_MAIN}>{row.hasLink ? '鍵を作り直す' : '鍵を作る'}</button>
            {row.hasLink && <button type="button" onClick={showText} disabled={pending} className={BTN_SUB}>貼る文を写す</button>}
            {row.hasLink && <button type="button" onClick={() => ask('revoke')} disabled={pending} className={BTN_SUB}>止める</button>}
          </>
        )}
      </div>

      {text && (
        <div className="mt-3 space-y-2">
          <p className="text-xs text-sand-800">イントラごとの連絡用LINEグループの「ノート」に貼ってください（ここからは送りません）。</p>
          <textarea readOnly value={text} rows={9} className="w-full rounded-md border border-sand-300 bg-white p-2 text-sm text-navy-900" />
          <button type="button" onClick={copy} className={BTN_MAIN}>{copied ? '写しました' : '写す'}</button>
        </div>
      )}

      <div className="mt-3 border-t border-sand-100 pt-3">
        <p className="text-xs font-bold text-sand-800">頼みごと</p>
        <ul className="mt-1 space-y-2 text-sm">
          {asks.map((a) =>
            a.target === 'work' ? (
              row.works.map((w) => (
                <AskLine key={`${a.id}:${w.workId}`} ev={ev} ask={a} label={`${a.askNo}. ${a.title}（${w.workCode}）`}
                  workId={w.workId} linkId={null} answer={answers[askAnswerKey(a.id, w.workId, null)]} name={name} onError={setError} />
              ))
            ) : row.linkId == null ? (
              <li key={a.id} className="text-sand-800">{a.askNo}. {a.title}：鍵を作ると入れられます</li>
            ) : (
              <AskLine key={a.id} ev={ev} ask={a} label={`${a.askNo}. ${a.title}`}
                workId={null} linkId={row.linkId} answer={answers[askAnswerKey(a.id, null, row.linkId)]} name={name} onError={setError} />
            ),
          )}
          {sizes && (row.linkId == null ? (
            <li className="text-sand-800">Tシャツのサイズ：鍵を作ると入れられます</li>
          ) : (
            <TshirtLine ev={ev} linkId={row.linkId} current={row.tshirtSize} sizes={sizes} name={name} onError={setError} />
          ))}
        </ul>
      </div>
      {error && <p className="mt-2 text-sm font-bold text-red-700">{error}</p>}
    </section>
  );
}

function AskLine(props: {
  ev: string; ask: AskView; label: string; workId: number | null; linkId: number | null;
  answer: { status: string } | undefined; name: string; onError: (s: string) => void;
}) {
  const { ev, ask, label, workId, linkId, answer, name, onError } = props;
  const router = useRouter();
  const done = answer?.status === 'checked' || answer?.status === 'submitted';
  const [pending, startTransition] = useTransition();

  const set = (nextDone: boolean) => {
    if (!name) { onError('名前を選んでください'); return; }
    startTransition(async () => {
      const r = await setAskAction(ev, { askId: ask.id, workId, instructorLinkId: linkId, done: nextDone }, name);
      if (!r.ok) { onError(r.error); return; }
      onError('');
      router.refresh();
    });
  };

  return (
    <li className="flex flex-wrap items-center gap-2">
      <span className="min-w-0 flex-1 break-words">{label}<span className="ml-1 text-xs text-sand-800">{ask.dueLabel}</span></span>
      {done ? (
        <>
          <span className="rounded bg-brand-50 px-2 text-xs font-bold text-brand-700">すんだ</span>
          <button type="button" onClick={() => set(false)} disabled={pending} className={BTN_SUB}>まだに戻す</button>
        </>
      ) : (
        <button type="button" onClick={() => set(true)} disabled={pending} className={BTN_MAIN}>すんだ</button>
      )}
    </li>
  );
}

/** スタッフがTシャツのサイズを入れる（ページを開かないイントラの分）。イントラがページで入れた値もここに出る */
function TshirtLine(props: { ev: string; linkId: number; current: string | null; sizes: string[]; name: string; onError: (s: string) => void }) {
  const { ev, linkId, current, sizes, name, onError } = props;
  const router = useRouter();
  const [size, setSize] = useState(current ?? '');
  const [pending, startTransition] = useTransition();
  const save = () => {
    if (!name) { onError('名前を選んでください'); return; }
    startTransition(async () => {
      const r = await setTshirtSizeAction(ev, { instructorLinkId: linkId, size }, name);
      if (!r.ok) { onError(r.error); return; }
      onError('');
      router.refresh();
    });
  };
  return (
    <li className="flex flex-wrap items-center gap-2">
      <span className="min-w-0 flex-1 break-words">
        Tシャツのサイズ
        <span className="ml-1 text-xs text-sand-800">{current ? `今は ${current}` : 'まだ'}</span>
      </span>
      <select value={size} onChange={(e) => setSize(e.target.value)} disabled={pending} className={SELECT_CLS} aria-label="Tシャツのサイズ">
        <option value="">サイズ</option>
        {sizes.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      <button type="button" onClick={save} disabled={pending || size === '' || size === (current ?? '')} className={BTN_MAIN}>
        {current ? 'サイズを直す' : 'サイズを入れる'}
      </button>
    </li>
  );
}
