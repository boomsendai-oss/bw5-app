'use client';

// BW6 発表会のマイページの「出演作品の変更について」（12/7 TARO）。スクールの都合の取りやめ・合同で金額が変わり、まだ選んでいない世帯にだけ出す（page.tsx が決める）。
// 選び方は2つ：「ほかの作品に出演する」（下の「お申し込み内容」で作品を足す＝saveWorkEditsAction の中で選んだことになる）と、
// 返す分がある世帯は「ご返金を受ける」、無い世帯は「このまま続ける」（chooseSchoolAction）。2段階（押す前の文→決定）。confirm() は使わない。
// お振込みのご案内は、選んだあとに出る（サーバの決まり）。通すかの確かめは全部サーバ。
import { BW6_GLOSS_TEAL } from '@/components/recital/Bw6Look';
import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { chooseSchoolAction } from './actions';

const bigBtnCls = `block w-full rounded-2xl px-4 py-4 text-center text-lg font-black ${BW6_GLOSS_TEAL}`;
const subBtnCls = 'block w-full rounded-2xl border-2 border-navy-700 bg-white px-4 py-3 text-center text-base font-bold text-navy-700 disabled:opacity-40';
const msgCls = 'rounded-xl border border-sand-300 bg-sand-100 px-4 py-3 text-base font-bold leading-relaxed text-navy-700';
const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;

export function SchoolChoice(props: { token: string; refundAmount: number; totalAfter: number; canMove: boolean }) {
  const { token, refundAmount, totalAfter, canMove } = props;
  const router = useRouter();
  const choice: 'refund' | 'keep' = refundAmount > 0 ? 'refund' : 'keep';
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const saving = useRef(false);

  const label = choice === 'refund' ? `差額 ${yen(refundAmount)}のご返金を受ける` : `このまま続ける（${yen(totalAfter)}）`;
  const confirmText = choice === 'refund'
    ? `差額の ${yen(refundAmount)}のご返金をお受けになります。ご返金の方法は、公式LINEでご連絡いたします。よろしいですか？`
    : `このまま、新しい金額（${yen(totalAfter)}）でお申し込みを続けます。よろしいですか？`;

  const save = () => {
    if (saving.current) return;
    saving.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const r = await chooseSchoolAction(token, choice);
        if (!r.ok) { setError(r.message); setAsking(false); return; }
        setAsking(false);
        router.refresh();
      } catch {
        setError('処理できませんでした。もう一度お試しください。');
      } finally {
        saving.current = false;
      }
    });
  };

  return (
    <section className="space-y-4 rounded-2xl border-2 border-navy-700 bg-white p-5 text-navy-700">
      <p className="text-lg font-black">出演作品の変更について</p>
      <p className="text-base leading-relaxed">
        スクールの都合により、出演作品に変更がございました。詳しくは、お送りしたメールをご確認ください。
        次のどちらかをお選びください。
      </p>
      {error && <p className={msgCls}>{error}</p>}
      {canMove ? (
        <div className="space-y-1">
          <a href="#works" className={subBtnCls}>
            ほかの作品に出演する
          </a>
          <p className="text-sm leading-relaxed">
            下の「お申し込み内容」から作品を追加し、「決定する」を押してください。
            {refundAmount > 0 && '差額は、追加する作品の分に充てます。'}
          </p>
        </div>
      ) : (
        <p className="text-sm leading-relaxed">ほかの作品への出演をご希望の場合は、公式LINEでお知らせください。</p>
      )}
      {!asking ? (
        <button type="button" className={subBtnCls} disabled={busy} onClick={() => { setError(null); setAsking(true); }}>
          {label}
        </button>
      ) : (
        <div className="space-y-3 rounded-xl border border-sand-300 bg-sand-100 p-4">
          <p className="text-base font-bold leading-relaxed text-navy-700">{confirmText}</p>
          <button type="button" className={bigBtnCls} disabled={busy} onClick={save}>
            決定する
          </button>
          <button type="button" className={subBtnCls} disabled={busy} onClick={() => setAsking(false)}>
            キャンセル
          </button>
        </div>
      )}
    </section>
  );
}
