'use client';

// ⚠️ 公開ページ(認証なし)。理由: SSM学生無料枠の専用エントリーフォーム。
// ただし招待コードをサーバー側で照合するまでフォームは表示されず、
// 期間(1/15まで・2026-12-09 TARO)・枠数(5名)・部門(OPEN固定)・金額(無料)もすべてサーバー側で強制される(vol.6 の /bf7/ssm と同じ作り)。
// ?code=XXXX 付きのURLで開くとコードが入った状態で始まる(SSMの先生から学生へURLを配るだけで済むように)。
// 埋まった人数・残り人数は出さない(2026-12-05 TARO「人数だけの数字を出さない」)。
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getBf7SsmStatus, submitBf7SsmEntry } from '../order-actions';
import { isValidBf6Email, isValidBf6Phone, isKatakanaText } from '@/lib/bf6';
import { Bf7CallTimeNotice, Bf7Card, Bf7Field, Bf7Hero, Bf7SectionTitle, Bf7Shell, btnPrimaryCls, inputCls, inputClsWith } from '../ui';

export default function Bf7SsmForm({ initialCode }: { initialCode: string }) {
  const router = useRouter();
  const [step, setStep] = useState<'code' | 'input' | 'confirm'>('code');
  const [code, setCode] = useState(initialCode);

  const [buyerName, setBuyerName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [dancerName, setDancerName] = useState('');
  const [dancerKana, setDancerKana] = useState('');
  const [performerName, setPerformerName] = useState('');
  const [genre, setGenre] = useState('');
  const [rep, setRep] = useState('');
  const [instagram, setInstagram] = useState('');
  // SSMの学生かどうかの本人確認(2026-12-09 TARO「SSM学生で間違いないか、一回チェックを入れる」)
  const [isSsmStudent, setIsSsmStudent] = useState(false);

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [blurred, setBlurred] = useState<Record<string, boolean>>({});
  const markBlurred = (k: string) => setBlurred((p) => ({ ...p, [k]: true }));
  const emailError = blurred.email && email.trim() && !isValidBf6Email(email) ? 'メールアドレスの形式が正しくありません' : '';
  const phoneError = blurred.phone && phone.trim() && !isValidBf6Phone(phone) ? '電話番号は数字10〜11桁で入力してください' : '';
  const kanaError = blurred.kana && dancerKana.trim() && !isKatakanaText(dancerKana) ? 'カタカナで入力してください' : '';
  const nameError = blurred.pname && performerName.trim() && !isKatakanaText(performerName) ? 'カタカナで入力してください' : '';

  async function handleCode() {
    setBusy(true);
    setError('');
    const res = await getBf7SsmStatus(code);
    setBusy(false);
    if (!res.ok) {
      setError(
        res.reason === 'code'
          ? '招待コードが正しくありません'
          : res.reason === 'full'
            ? 'SSM学生無料枠(5名)は埋まりました。通常のエントリーをご利用ください'
            : res.reason === 'busy'
              ? 'アクセスが集中しています。しばらくしてからもう一度お試しください'
              : '現在SSM学生枠の受付期間外です(締切: 1/15)'
      );
      return;
    }
    setStep('input');
    window.scrollTo({ top: 0 });
  }

  async function handleSubmit() {
    setBusy(true);
    setError('');
    const res = await submitBf7SsmEntry(code, {
      buyerName, email, phone, dancerName, dancerKana, performerName, genre, rep, instagram, isFirstBattle: false,
    }, isSsmStudent);
    if (!res.ok) {
      setBusy(false);
      setError(res.error);
      setStep('input');
      return;
    }
    router.push(`/bf7/complete?t=${res.token}`);
  }

  if (step === 'code') {
    return (
      <Bf7Shell>
        <div>
          <Bf7Hero title="SSM ENTRY" subtitle="SSM学生 無料エントリー(5名限定)" />
          <div className="space-y-4 px-4 py-6">
            <Bf7Card label="SSM(仙台スクールオブミュージック&ダンス専門学校)の学生専用">
              <ul className="space-y-1.5 text-sm text-neutral-300">
                <li>・SSMの学生は<span className="font-bold text-white">5名まで無料</span>でOPEN部門にエントリーできます</li>
                <li>・受付締切: <span className="font-bold text-white">1/15(金)</span>まで・先着順</li>
                <li>・学校から共有された<span className="font-bold text-white">招待コード</span>を入力してください</li>
              </ul>
            </Bf7Card>
            <Bf7Card>
              <div className="space-y-4">
                <Bf7Field label="招待コード" required>
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="学校から共有されたコード"
                    className={`${inputCls} font-mono uppercase`}
                  />
                </Bf7Field>
                {error && <p className="rounded-xl bg-red-950/40 p-3 text-sm font-bold text-red-400">{error}</p>}
                <button
                  onClick={handleCode}
                  disabled={busy || !code.trim()}
                  className={`w-full rounded-2xl py-4 text-lg font-black active:scale-[0.99] disabled:opacity-50 ${btnPrimaryCls}`}
                >
                  {busy ? '確認中…' : 'コードを確認する'}
                </button>
              </div>
            </Bf7Card>
            <Bf7Card label="イベント概要">
              <ul className="space-y-1.5 text-sm text-neutral-300">
                <li>・2027年1月30日(土) エントリー受付 12:00 / 開場 13:00 / 開演 13:30</li>
                <li>・SSM 9階ホール(仙台駅東口 徒歩5分)</li>
                <li>・OPEN部門(年齢制限なし) 1on1トーナメント</li>
                <li>・JUDGE: HIRO / Friday / YUKA</li>
                <li>・MC: TARO / BATTLE DJ: DJ 太郎MAC / FLOOR DJ: DJ ayumi</li>
              </ul>
              <div className="mt-3 space-y-2">
                <a
                  href="/bf7"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-12 w-full items-center justify-center rounded-xl border-2 border-neutral-700 bg-neutral-900 text-sm font-bold text-neutral-300"
                >
                  イベント詳細を見る(別タブ) ↗
                </a>
                <a
                  href="/bf7/entries"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-12 w-full items-center justify-center rounded-xl border-2 border-neutral-700 bg-neutral-900 text-sm font-bold text-neutral-300"
                >
                  エントリーリストを見る(別タブ) ↗
                </a>
              </div>
              <p className="mt-2 text-center text-[11px] text-neutral-500">
                ※ このページは開いたまま残ります。詳細を見たあとこのタブに戻ってエントリーしてください
              </p>
            </Bf7Card>
            <p className="text-center text-xs text-neutral-400">
              SSMの学生でない方は <Link href="/bf7/entry" className="font-bold text-sky-400 underline">通常のエントリー</Link> をご利用ください
            </p>
          </div>
        </div>
      </Bf7Shell>
    );
  }

  if (step === 'confirm') {
    return (
      <Bf7Shell>
        <div>
          <Bf7Hero title="CONFIRM" subtitle="入力内容の確認" />
          <div className="space-y-4 px-4 py-6">
            <Bf7Card label="学生情報">
              <p className="font-bold text-white">{buyerName}</p>
              <p className="text-sm text-neutral-400">{email} / {phone}</p>
            </Bf7Card>
            <Bf7Card label="エントリー内容">
              <p className="font-bold text-white">{dancerName}({dancerKana})</p>
              <p className="text-sm text-neutral-400">{performerName} / {genre} / REP: {rep}</p>
              <p className="mt-1 text-sm font-bold text-sky-400">OPEN部門(SSM学生無料枠)</p>
            </Bf7Card>
            <div className="rounded-2xl bg-black p-5 ring-1 ring-neutral-800 text-center">
              <p className="text-xs font-bold tracking-widest text-neutral-400">エントリー料</p>
              <p className="mt-1 text-4xl font-black text-white">無料</p>
              <p className="mt-1 text-xs text-neutral-400">SSM学生枠のためお支払いはありません</p>
            </div>
            {error && <p className="rounded-xl bg-red-950/40 p-3 text-sm font-bold text-red-400">{error}</p>}
            <div className="space-y-3 pt-2">
              <button
                onClick={handleSubmit}
                disabled={busy}
                className={`w-full rounded-2xl py-4 text-lg font-black disabled:opacity-50 ${btnPrimaryCls}`}
              >
                {busy ? '送信中…' : 'この内容でエントリーする'}
              </button>
              <button onClick={() => setStep('input')} disabled={busy} className="w-full rounded-2xl border-2 border-neutral-700 bg-neutral-900 py-3.5 font-bold text-neutral-400">
                入力に戻る
              </button>
            </div>
          </div>
        </div>
      </Bf7Shell>
    );
  }

  return (
    <Bf7Shell>
      <div>
        <Bf7Hero title="SSM ENTRY" subtitle="SSM学生 無料エントリー / OPEN部門" />
        <Bf7CallTimeNotice />
        <div className="px-4 py-6">
          <section>
            <Bf7SectionTitle no="1" title="学生情報" />
            <Bf7Card>
              <div className="space-y-4">
                <Bf7Field label="お名前" required>
                  <input value={buyerName} onChange={(e) => setBuyerName(e.target.value)} className={inputCls} />
                </Bf7Field>
                <Bf7Field label="メールアドレス" required hint="エントリー確定のご連絡が届きます" error={emailError}>
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} onBlur={() => markBlurred('email')} className={inputClsWith(emailError)} />
                </Bf7Field>
                <Bf7Field label="電話番号" required hint="必ず当日連絡が取れる番号" error={phoneError}>
                  <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={() => markBlurred('phone')} className={inputClsWith(phoneError)} />
                </Bf7Field>
              </div>
            </Bf7Card>
          </section>

          <section className="mt-6">
            <Bf7SectionTitle no="2" title="エントリー情報" note="部門はOPEN部門(固定)です" />
            <Bf7Card>
              <div className="space-y-4">
                <Bf7Field label="ダンサーネーム(エントリーネーム)" required hint="エントリーリスト・トーナメント表に載る名前">
                  <input value={dancerName} onChange={(e) => setDancerName(e.target.value)} placeholder="例: TARO" className={inputCls} />
                </Bf7Field>
                <Bf7Field label="ダンサーネームのフリガナ" required hint="当日MCがお呼びする読み方" error={kanaError}>
                  <input value={dancerKana} onChange={(e) => setDancerKana(e.target.value)} onBlur={() => markBlurred('kana')} placeholder="例: タロー" className={inputClsWith(kanaError)} />
                </Bf7Field>
                <Bf7Field label="本名(カタカナ)" required hint="受付での本人確認用。公開されません" error={nameError}>
                  <input value={performerName} onChange={(e) => setPerformerName(e.target.value)} onBlur={() => markBlurred('pname')} placeholder="例: ヤマダタロウ" className={inputClsWith(nameError)} />
                </Bf7Field>
                <Bf7Field label="エントリージャンル" required hint="DJがこのジャンルに合わせて選曲します">
                  <input value={genre} onChange={(e) => setGenre(e.target.value)} placeholder="例: HIPHOP" className={inputCls} />
                </Bf7Field>
                <Bf7Field label="レペゼン" required hint="エントリーリストに載ります">
                  <input value={rep} onChange={(e) => setRep(e.target.value)} placeholder="例: 仙台(地域名・チーム名など)" className={inputCls} />
                </Bf7Field>
                <Bf7Field label="Instagram" hint="任意。タグ付けに使用します">
                  <input value={instagram} onChange={(e) => setInstagram(e.target.value)} placeholder="@your_account" className={inputCls} />
                </Bf7Field>
              </div>
            </Bf7Card>
          </section>

          <section className="mt-6">
            <Bf7SectionTitle no="3" title="SSM学生の確認" />
            <Bf7Card>
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={isSsmStudent}
                  onChange={(e) => setIsSsmStudent(e.target.checked)}
                  className="mt-0.5 h-6 w-6 shrink-0 accent-sky-400"
                />
                <span className="text-sm font-bold leading-relaxed text-neutral-100">
                  私は SSM(仙台スクールオブミュージック&ダンス専門学校)の学生です
                  <span className="mt-1 block text-xs font-normal text-neutral-400">
                    SSMの学生でない方の無料エントリーは取り消しになります。
                  </span>
                </span>
              </label>
            </Bf7Card>
          </section>

          {error && <p className="mt-4 rounded-xl bg-red-950/40 p-3 text-sm font-bold text-red-400">{error}</p>}

          <div className="mt-6 grid gap-2 sm:grid-cols-2">
            <a
              href="/bf7"
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-12 w-full items-center justify-center rounded-xl border-2 border-neutral-700 bg-neutral-900 text-sm font-bold text-neutral-300"
            >
              イベント詳細 ↗
            </a>
            <a
              href="/bf7/entries"
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-12 w-full items-center justify-center rounded-xl border-2 border-neutral-700 bg-neutral-900 text-sm font-bold text-neutral-300"
            >
              エントリーリスト ↗
            </a>
          </div>

          <button
            onClick={() => {
              if (!buyerName.trim() || !email.trim() || !phone.trim() || !dancerName.trim() || !dancerKana.trim() || !performerName.trim() || !genre.trim() || !rep.trim()) {
                setError('未入力の必須項目があります');
                return;
              }
              if (!isSsmStudent) {
                setError('「SSMの学生です」にチェックを入れてください');
                return;
              }
              setError('');
              setStep('confirm');
              window.scrollTo({ top: 0 });
            }}
            className={`mt-6 w-full rounded-2xl py-4 text-lg font-black active:scale-[0.99] ${btnPrimaryCls}`}
          >
            入力内容を確認する
          </button>
        </div>
      </div>
    </Bf7Shell>
  );
}
