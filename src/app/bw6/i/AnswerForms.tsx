'use client';

// BW6 イントラのページで入れる3つ（11/22 TARO の答え）：使う曲（作品ごと）・Tシャツのサイズ・リハに出られる日。
// どれも何度でも直せる。使う曲は空にして入れると「まだ」に戻る。リハの日（設定 rehearsal_dates）が空のあいだは欄を出さない。
// 鍵の確かめは Server Action の中でする（saveAnswerAction）。入力欄は文字色と下地色を両方決める（CLAUDE.md 11）。
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { RECITAL_INPUT_CLS } from '@/components/recital/inputCls';
import { weekdayJst } from '@/lib/dateJst';
import {
  REHEARSAL_CAN_LABEL, REHEARSAL_STAY_LABEL, REHEARSAL_TIME_MAX, SONG_MAX, type RehearsalCan, type RehearsalDay, type RehearsalStay,
} from '@/lib/recitalInstructorAnswers';
import type { InstructorForms } from '@/lib/recitalInstructorAnswersDb';
import { saveAnswerAction } from './actions';

const boxCls = 'space-y-3 rounded-xl border border-sand-200 bg-white p-4 text-navy-700';
const btnCls = 'rounded-xl bg-navy-700 px-4 py-2 text-base font-bold text-white disabled:opacity-40';
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];

function dayLabel(d: string): string {
  const [, m, day] = d.split('-').map(Number);
  return `${m}/${day}（${WEEK[weekdayJst(d)]}）`;
}

/** 入れるボタンの動き（送る・結果の文・ページの「すんだ」を新しくする） */
function useSave(token: string) {
  const router = useRouter();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const save = (input: Parameters<typeof saveAnswerAction>[1], okText: string) => {
    startTransition(async () => {
      try {
        const r = await saveAnswerAction(token, input);
        setMessage(r.ok ? { ok: true, text: okText } : { ok: false, text: r.message });
        // 入らなかった時も読み直す（リハの日が変わった時に、今の日の欄を出すため）
        router.refresh();
      } catch {
        setMessage({ ok: false, text: 'しばらくしてから、もう一度入れてください。' });
      }
    });
  };
  return { save, pending, message, setMessage };
}

function Message({ m }: { m: { ok: boolean; text: string } | null }) {
  if (!m) return null;
  return <p className={`text-sm font-bold ${m.ok ? 'text-navy-700' : 'text-red-700'}`}>{m.text}</p>;
}

export function AnswerForms({ token, forms }: { token: string; forms: InstructorForms }) {
  if (!forms.songs && !forms.tshirt && !forms.rehearsal) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">ここで入れるもの</h2>
      <p className="text-sm leading-relaxed">あとから何度でも直せます。</p>
      {forms.songs && forms.songs.length > 0 && <SongBox token={token} songs={forms.songs} />}
      {forms.tshirt && <TshirtBox token={token} tshirt={forms.tshirt} />}
      {forms.rehearsal && <RehearsalBox token={token} rehearsal={forms.rehearsal} />}
    </section>
  );
}

function SongBox({ token, songs }: { token: string; songs: NonNullable<InstructorForms['songs']> }) {
  return (
    <div className={boxCls}>
      <h3 className="font-bold">使う曲（決まっている人だけ）</h3>
      <p className="text-sm leading-relaxed">イントラ同士で曲がかぶらないかを見るためです。パンフには載せません。曲名とアーティストを書いてください。</p>
      {songs.map((s) => <SongLine key={s.workId} token={token} song={s} />)}
    </div>
  );
}

function SongLine({ token, song }: { token: string; song: NonNullable<InstructorForms['songs']>[number] }) {
  const [text, setText] = useState(song.song);
  const { save, pending, message } = useSave(token);
  return (
    <div className="space-y-2 border-t border-sand-200 pt-3">
      <label className="block space-y-1">
        <span className="text-sm font-bold">{song.title}（{song.workCode}）</span>
        <input type="text" className={RECITAL_INPUT_CLS} value={text} maxLength={SONG_MAX} placeholder="例：曲名 / アーティスト"
          onChange={(e) => setText(e.target.value)} disabled={pending} />
      </label>
      <button type="button" className={btnCls} disabled={pending || text.trim() === song.song}
        onClick={() => save({ kind: 'song', workId: song.workId, text }, text.trim() === '' ? '空にしました。' : '入れました。')}>
        入れる
      </button>
      <Message m={message} />
    </div>
  );
}

function TshirtBox({ token, tshirt }: { token: string; tshirt: NonNullable<InstructorForms['tshirt']> }) {
  const [size, setSize] = useState(tshirt.size);
  const { save, pending, message } = useSave(token);
  return (
    <div className={boxCls}>
      <h3 className="font-bold">自分のTシャツのサイズ</h3>
      <label className="block space-y-1">
        <span className="text-sm font-bold">サイズ</span>
        <select className={RECITAL_INPUT_CLS} value={size} onChange={(e) => setSize(e.target.value)} disabled={pending}>
          <option value="">選んでください</option>
          {tshirt.sizes.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
      <button type="button" className={btnCls} disabled={pending || size === '' || size === tshirt.size}
        onClick={() => save({ kind: 'tshirt', size }, '入れました。')}>
        入れる
      </button>
      <Message m={message} />
    </div>
  );
}

type DayState = { can: RehearsalCan | ''; stay: RehearsalStay | ''; time: string };
const EMPTY_DAY: DayState = { can: '', stay: '', time: '' };
const CANS: RehearsalCan[] = ['yes', 'maybe', 'no'];
const STAYS: RehearsalStay[] = ['all', 'mine', 'time'];

function RehearsalBox({ token, rehearsal }: { token: string; rehearsal: NonNullable<InstructorForms['rehearsal']> }) {
  // 入れてある答え。読み直しで日が足された時も、ここから引く（state は最初の1回しか作らないため）
  const fromProps = (d: string): DayState => {
    const a = rehearsal.days.find((x) => x.date === d);
    return a ? { can: a.can, stay: a.stay ?? '', time: a.time ?? '' } : EMPTY_DAY;
  };
  const [state, setState] = useState<Record<string, DayState>>({});
  const { save, pending, message, setMessage } = useSave(token);
  const dayOf = (d: string): DayState => state[d] ?? fromProps(d);
  const set = (d: string, patch: Partial<DayState>) => setState((s) => ({ ...s, [d]: { ...(s[d] ?? fromProps(d)), ...patch } }));

  if (rehearsal.dates.length === 0) {
    return (
      <div className={boxCls}>
        <h3 className="font-bold">リハに出られる日</h3>
        <p className="text-sm leading-relaxed">リハの日が決まったら、ここで聞きます。</p>
      </div>
    );
  }

  const send = () => {
    if (rehearsal.dates.some((d) => dayOf(d).can === '')) { setMessage({ ok: false, text: 'まだ選んでいない日があります。' }); return; }
    const days: RehearsalDay[] = rehearsal.dates.map((d) => {
      const x = dayOf(d);
      const day: RehearsalDay = { date: d, can: x.can as RehearsalCan };
      if (x.can !== 'no' && x.stay !== '') day.stay = x.stay;
      if (x.stay === 'time') day.time = x.time;
      return day;
    });
    save({ kind: 'rehearsal', days }, '入れました。');
  };

  return (
    <div className={boxCls}>
      <h3 className="font-bold">リハに出られる日</h3>
      <p className="text-sm leading-relaxed">リハの時間割を組むために聞いています。日ごとに選んでください。</p>
      {rehearsal.dates.map((d) => {
        const x = dayOf(d);
        return (
          <fieldset key={d} className="space-y-2 border-t border-sand-200 pt-3" disabled={pending}>
            <legend className="font-bold">{dayLabel(d)}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {CANS.map((c) => (
                <label key={c} className="flex items-center gap-1.5">
                  <input type="radio" name={`can-${d}`} checked={x.can === c} onChange={() => set(d, { can: c })} />
                  {REHEARSAL_CAN_LABEL[c]}
                </label>
              ))}
            </div>
            {(x.can === 'yes' || x.can === 'maybe') && (
              <div className="space-y-2 rounded-lg bg-sand-100 p-2">
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {STAYS.map((st) => (
                    <label key={st} className="flex items-center gap-1.5">
                      <input type="radio" name={`stay-${d}`} checked={x.stay === st} onChange={() => set(d, { stay: st })} />
                      {REHEARSAL_STAY_LABEL[st]}
                    </label>
                  ))}
                </div>
                {x.stay === 'time' && (
                  <input type="text" className={RECITAL_INPUT_CLS} value={x.time} maxLength={REHEARSAL_TIME_MAX} placeholder="例：13時から"
                    aria-label={`${dayLabel(d)}の時間`} onChange={(e) => set(d, { time: e.target.value })} />
                )}
              </div>
            )}
          </fieldset>
        );
      })}
      <button type="button" className={btnCls} disabled={pending} onClick={send}>入れる</button>
      <Message m={message} />
    </div>
  );
}
