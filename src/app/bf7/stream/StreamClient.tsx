'use client';

// ⚠️ 公開ページ(認証なし)。理由: vol.7オンライン配信チケットの販売ページ(一般向け)。
// vol.6の /bf6/stream を複製してvol.7(青・ニュージャックスイング)に差し替えたもの。
// 購入は vol.7 の注文(submitBf7Order)に配信チケットだけを入れて、事前カード決済で受ける。
// 視聴キーは決済確定のWebhookで発行してメールで送る(src/lib/bf7StreamDb.ts)。
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { submitBf7Order, startBf7Checkout } from '../order-actions';
import { getBf7StreamContext, type Bf7StreamContext } from './actions';
import { isValidBf6Email, isValidBf6Phone } from '@/lib/bf6';
import { Bf7Card, Bf7Field, Bf7Hero, Bf7SectionTitle, Bf7Shell, btnDarkCls, btnPrimaryCls, inputCls, inputClsWith } from '../ui';

const TOKEN_KEY = 'bf7_order_token';
const yen = (n: number) => `¥${n.toLocaleString()}`;

function archiveLabel(d: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}まで` : '1週間';
}

export default function StreamClient({ preview = false }: { preview?: boolean }) {
  const [ctx, setCtx] = useState<Bf7StreamContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState<'input' | 'confirm' | 'pay'>('input');

  const [buyerName, setBuyerName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [qty, setQty] = useState(1);
  // 配信の注意事項への同意(vol.6と同じ)。サーバ側 validateBf6Order でも必須にしている
  const [ack, setAck] = useState(false);

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [doneToken, setDoneToken] = useState('');
  const [amountTotal, setAmountTotal] = useState(0);

  const [blurred, setBlurred] = useState<Record<string, boolean>>({});
  const markBlurred = (key: string) => setBlurred((p) => ({ ...p, [key]: true }));
  const emailError =
    blurred.email && email.trim() && !isValidBf6Email(email) ? 'メールアドレスの形式が正しくありません' : '';
  const phoneError =
    blurred.phone && phone.trim() && !isValidBf6Phone(phone)
      ? '電話番号は数字10〜11桁で入力してください(例: 090-1234-5678)'
      : '';

  useEffect(() => {
    (async () => {
      setCtx(await getBf7StreamContext());
      setLoading(false);
    })();
  }, []);

  const total = useMemo(() => (ctx ? ctx.price * qty : 0), [ctx, qty]);

  async function handleSubmit() {
    setSubmitting(true);
    setError('');
    const res = await submitBf7Order({
      buyerName, email, phone,
      payMethod: 'prepaid',
      entries: [],
      adultTickets: 0,
      childTickets: 0,
      streamTickets: qty,
      streamAck: ack,
    });
    if (!res.ok) {
      setSubmitting(false);
      setError(res.error);
      setStep('input');
      return;
    }
    try { localStorage.setItem(TOKEN_KEY, res.token); } catch { /* private mode */ }
    setDoneToken(res.token);
    setAmountTotal(res.amountTotal);
    // 確認画面の1タップでそのまま決済へ。接続失敗時のみ決済確認ステップに退避
    const co = await startBf7Checkout(res.token);
    if (co.ok) { window.location.href = co.url; return; }
    setSubmitting(false);
    setError(co.error);
    setStep('pay');
    window.scrollTo({ top: 0 });
  }

  async function handleGoCheckout() {
    setSubmitting(true);
    setError('');
    const res = await startBf7Checkout(doneToken);
    setSubmitting(false);
    if (res.ok) window.location.href = res.url;
    else setError(res.error);
  }

  if (loading) return <Shell preview={preview}><p className="py-16 text-center text-neutral-400">読み込み中…</p></Shell>;
  // 販売していないときは案内を出さず、黙ってイベントページへ戻す。通常はサーバ側の
  // page.tsx で先に弾いているので、ここへは来ない。設定が途中で変わったときの保険(スタッフの確認中は除く)。
  if (!ctx || (!ctx.open && !preview)) {
    if (typeof window !== 'undefined') window.location.replace('/bf7');
    return <Shell><p className="py-16 text-center text-neutral-400">読み込み中…</p></Shell>;
  }

  if (step === 'confirm' || step === 'pay') {
    return (
      <Shell preview={preview}>
        <Bf7Hero
          title={step === 'confirm' ? 'CONFIRM' : 'ONE MORE STEP'}
          subtitle={step === 'confirm' ? '入力内容の確認' : '申込を受け付けました'}
        />
        <div className="space-y-4 px-4 py-6">
          {step === 'pay' && (
            <>
              <p className="rounded-xl border-2 border-sky-500 bg-sky-950/40 p-4 text-sm font-bold text-sky-200">
                決済が完了すると、視聴キーがメールで届きます。
              </p>
              {error && <p className="rounded-xl bg-red-950/40 p-3 text-sm font-bold text-red-400">{error}</p>}
              <div className="space-y-3 pt-2">
                <p className="text-center text-lg font-black text-white">決済に進みますか?</p>
                <button
                  onClick={handleGoCheckout}
                  disabled={submitting}
                  className={`w-full py-4 text-lg font-black disabled:opacity-50 ${btnPrimaryCls}`}
                >
                  {submitting ? '接続中…' : `はい、決済に進む(${yen(amountTotal)})`}
                </button>
                <p className="text-center text-xs text-neutral-400">※ 30分以内に決済が完了しない場合、この申込は無効になります</p>
              </div>
            </>
          )}
          <Bf7Card label="お客様情報">
            <p className="font-bold text-white">{buyerName}</p>
            <p className="text-sm text-neutral-400">{email} / {phone}</p>
          </Bf7Card>
          <Bf7Card label="オンライン配信視聴チケット">
            <p className="font-bold text-white">{qty}枚 × {yen(ctx.price)}</p>
            <p className="mt-1 text-xs text-neutral-400">1枚につき同時視聴1端末。ご家族で別々に観る場合は枚数分ご購入ください</p>
          </Bf7Card>
          <div className="rounded-2xl bg-black p-5 text-center ring-1 ring-neutral-800">
            <p className="text-xs font-bold tracking-widest text-neutral-400">合計(事前カード決済)</p>
            <p className="mt-1 text-4xl font-black text-white">{yen(step === 'pay' ? amountTotal : total)}</p>
          </div>
          {step === 'confirm' && (
            <>
              {error && <p className="rounded-xl bg-red-950/40 p-3 text-sm font-bold text-red-400">{error}</p>}
              <div className="space-y-3 pt-2">
                <button
                  onClick={handleSubmit}
                  disabled={submitting}
                  className={`w-full py-4 text-lg font-black disabled:opacity-50 ${btnPrimaryCls}`}
                >
                  {submitting ? '決済画面に接続中…' : `この内容で申し込んで決済に進む(${yen(total)})`}
                </button>
                <p className="text-center text-xs text-neutral-400">※ このあとカード決済画面(Stripe)に移動します。30分以内の決済完了で確定です</p>
                <button onClick={() => setStep('input')} disabled={submitting} className={`w-full py-3.5 font-bold opacity-90 ${btnDarkCls}`}>
                  入力に戻る
                </button>
              </div>
            </>
          )}
        </div>
      </Shell>
    );
  }

  return (
    <Shell preview={preview}>
      <Bf7Hero title="STREAMING" subtitle="オンライン配信チケット / 2027.1.30 SAT LIVE" />
      <div className="px-4 py-6">
        <Bf7Card label="オンライン配信について">
          <ul className="space-y-1.5 text-sm text-neutral-300">
            <li>・当日のバトルをスマホ/PCからライブ視聴できます</li>
            <li>・購入すると<span className="font-bold text-white">視聴キーがメールで届きます</span></li>
            <li>・配信終了後も<span className="font-bold text-white">アーカイブ視聴OK({archiveLabel(ctx.archiveUntil)})</span></li>
            <li>・1キーにつき同時視聴は1端末まで</li>
            <li className="text-xs text-neutral-400">※ 視聴者様の通信環境による視聴不良は返金対象外です</li>
          </ul>
        </Bf7Card>

        <section className="mt-6">
          <Bf7SectionTitle no="1" title="お客様情報" />
          <Bf7Card>
            <div className="space-y-4">
              <Bf7Field label="お名前" required>
                <input value={buyerName} onChange={(e) => setBuyerName(e.target.value)} className={inputCls} />
              </Bf7Field>
              <Bf7Field label="メールアドレス" required hint="視聴キーがこのアドレスに届きます" error={emailError}>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} onBlur={() => markBlurred('email')} className={inputClsWith(emailError)} />
              </Bf7Field>
              <Bf7Field label="電話番号" required error={phoneError}>
                <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={() => markBlurred('phone')} className={inputClsWith(phoneError)} />
              </Bf7Field>
            </div>
          </Bf7Card>
        </section>

        <section className="mt-6">
          <Bf7SectionTitle no="2" title="枚数" note={`1枚 ${yen(ctx.price)}(事前カード決済のみ)`} />
          <Bf7Card>
            <select value={qty} onChange={(e) => setQty(Number(e.target.value))} className={inputCls}>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>{n}枚</option>
              ))}
            </select>
          </Bf7Card>
        </section>

        <div className="mt-6 rounded-2xl bg-black p-5 text-center ring-1 ring-neutral-800">
          <p className="text-xs font-bold tracking-widest text-neutral-400">合計金額</p>
          <p className="mt-1 text-5xl font-black text-white">{yen(total)}</p>
        </div>

        <section className="mt-6">
          <Bf7SectionTitle no="3" title="ご購入前にご確認ください" />
          <Bf7Card>
            <ul className="space-y-1.5 text-sm text-neutral-300">
              <li>・オンライン配信は、当日の会場の臨場感を<span className="font-bold text-white">リアルタイムで</span>楽しんでいただくためのものです</li>
              <li>・バトルの映像は、後日BOOMの<span className="font-bold text-white">YouTube・Instagramで公開することがあります</span></li>
            </ul>
            <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border-2 border-neutral-700 bg-neutral-950 p-3">
              <input
                type="checkbox"
                checked={ack}
                onChange={(e) => setAck(e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-sky-500"
              />
              <span className="text-sm font-bold text-white">上記を理解したうえで購入します</span>
            </label>
          </Bf7Card>
        </section>

        {error && <p className="mt-4 rounded-xl bg-red-950/40 p-3 text-sm font-bold text-red-400">{error}</p>}

        <button
          onClick={() => {
            if (!buyerName.trim() || !email.trim() || !phone.trim()) { setError('お名前・メールアドレス・電話番号を入力してください'); return; }
            if (!ack) { setError('「ご購入前にご確認ください」を読んで、チェックを入れてください'); return; }
            setError('');
            setStep('confirm');
            window.scrollTo({ top: 0 });
          }}
          className={`mt-5 w-full py-4 text-lg font-black ${btnPrimaryCls}`}
        >
          入力内容を確認する
        </button>

        <p className="mt-5 text-center text-xs text-neutral-400">
          すでに視聴キーをお持ちの方は <Link href="/bf7/stream/watch" className="font-bold text-sky-400 underline">視聴ページへ</Link>
        </p>
      </div>
    </Shell>
  );
}

function Shell({ children, preview }: { children: React.ReactNode; preview?: boolean }) {
  return (
    <Bf7Shell>
      {/* 配信はカード決済のみで、確認用モードでは本物の請求になるため申し込めない。見た目の確認だけ */}
      {preview && (
        <div className="bg-amber-400 px-4 py-2 text-center text-xs font-bold text-neutral-900">
          確認用モード(スタッフのログイン中だけ表示)。配信チケットはまだ販売していません。
          <br />
          カード決済のみのため、ここからは申し込めません(見た目の確認用)
        </div>
      )}
      {children}
    </Bf7Shell>
  );
}
