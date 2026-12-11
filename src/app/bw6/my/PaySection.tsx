'use client';

// BW6 発表会のマイページの「払う」（Task 21。04 4-2・5-6、決まりの紙 2-20 の表）。
// payState が show の時だけ、MoneyBox の children に入る。ほかの状態の文は 14 の payAreaText（ここでは書かない）。
// 決済の画面から戻った時の受付の文は page.tsx が出す（残りが無い・確認中の時だけ）。
// 選べるのはカードと銀行振込だけ（現金は出さない。決まり 16）。銀行振込を選ぶと「お振込みのご案内」（BankGuide・Task 23）。
// pay_method=bank の世帯は、開いた時から BankGuide を出す。bank_text が空（bank=null）の間は「銀行振込は準備中です」で押せない（K210）。
// 設定 pay_methods=bank（銀行振込だけ。12/11）の時は cardOn=false：「お支払いへ進む」でそのまま銀行振込を選び、カードのボタン・文を出さない
// （カードを始める Server Action もサーバで断る）。
// 金額は家庭から送らない（サーバでその時の今の残りから出す）。受け取るのは鍵・残り・振込の印の金額・ご案内の文・進みの文だけ（R-66）。
import { BW6_GLOSS_TEAL } from '@/components/recital/Bw6Look';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { yenJa } from '@/lib/recitalPublic';
import { chooseBankAction, payByCardAction } from './actions';
import { BankGuide, BankToldForm, toldDoneLines, type BankGuideData } from './BankGuide';

type Step = 'idle' | 'choose' | 'ask_bank' | 'told_open' | 'bank' | 'told_form';

const bigBtnCls = `block w-full rounded-2xl px-4 py-4 text-center text-lg font-black ${BW6_GLOSS_TEAL}`;
const subBtnCls = 'block w-full rounded-2xl border-2 border-navy-700 bg-white px-4 py-3 text-center text-base font-bold text-navy-700 disabled:opacity-40';
const smallLinkCls = 'block w-full bg-transparent px-2 py-1 text-center text-sm text-navy-700 underline disabled:opacity-40';
const msgCls = 'rounded-xl border border-sand-300 bg-sand-100 px-4 py-3 text-base font-bold leading-relaxed text-navy-700';

export function PaySection(props: {
  token: string; remaining: number; toldAmount: number | null;
  /** 「お振込みのご案内」の中身。bank_text が空なら null（銀行振込は選べない） */
  bank: BankGuideData | null;
  payMethod: string | null;
  /** 振込の進みの文（2-20「家庭の画面の状態」。サーバで作る） */
  progress: string[];
  today: string;
  /** カードで払えるか（設定 pay_methods。無い時は今のまま＝払える） */
  cardOn?: boolean;
}) {
  const { token, remaining, toldAmount, bank, payMethod, progress, today } = props;
  const cardOn = props.cardOn !== false;
  const router = useRouter();
  const [step, setStep] = useState<Step>(payMethod === 'bank' && bank ? 'bank' : 'idle');
  const [openForm, setOpenForm] = useState(false);
  const [toldDone, setToldDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [goUrl, setGoUrl] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const chooseBank = () => {
    setError(null);
    startTransition(async () => {
      let r: Awaited<ReturnType<typeof chooseBankAction>>;
      try {
        r = await chooseBankAction(token);
      } catch {
        setError('処理できませんでした。もう一度お試しください。');
        return;
      }
      if ('error' in r) { setError(r.error); return; }
      if ('ok' in r) { setStep('bank'); router.refresh(); return; }
      router.refresh();   // 選べない状態に変わった（準備中・残り0）。今の画面を出し直す
    });
  };

  const payCard = (opts: { confirmNotBank?: boolean; confirmTold?: boolean }) => {
    setError(null);
    startTransition(async () => {
      let r: Awaited<ReturnType<typeof payByCardAction>>;
      try {
        r = await payByCardAction(token, opts);
      } catch {
        setError('処理できませんでした。もう一度お試しください。');
        return;
      }
      if ('url' in r) {
        setGoUrl(r.url);
        window.location.assign(r.url);
        return;
      }
      if ('error' in r) {
        setError(r.error);
        return;
      }
      if (r.blocked === 'ask_bank') setStep('ask_bank');
      else if (r.blocked === 'told_open') {
        if (toldAmount == null) router.refresh();   // 開いたあとに印が付いた。印の金額を読み直す
        setStep('told_open');
      }
      else router.refresh();   // 払えない状態に変わった（準備中・残り0・お預かり）。今の画面を出し直す
    });
  };

  const toldMore = toldAmount != null && remaining > toldAmount;
  // もどる先：振込を選んだ世帯はご案内、ほかは「払う」
  const home: Step = payMethod === 'bank' && bank ? 'bank' : 'idle';

  return (
    <div className="space-y-3">
      {progress.length > 0 && (
        <div className={msgCls}>
          {progress.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
      )}

      {step === 'bank' && bank && (
        <BankGuide
          token={token}
          guide={bank}
          today={today}
          remaining={remaining}
          toldAmount={toldAmount}
          openForm={openForm}
          onOpenForm={setOpenForm}
          onCard={() => payCard({})}
          pending={pending}
          cardOn={cardOn}
        />
      )}

      {(step === 'idle' || (step === 'bank' && !bank)) && (
        <button
          type="button"
          className={bigBtnCls}
          disabled={!cardOn && pending}
          // 銀行振込だけの時は、選ぶ段を飛ばしてそのまま銀行振込を選ぶ（振込先の文が空の間は選ぶ段で「準備中」を出す）
          onClick={() => (!cardOn && bank ? chooseBank() : setStep('choose'))}
        >
          お支払いへ進む
        </button>
      )}

      {step === 'choose' && (
        <div className="space-y-2">
          {cardOn && (
            <button type="button" className={bigBtnCls} disabled={pending} onClick={() => payCard({})}>
              クレジットカードで支払う
            </button>
          )}
          <button type="button" className={subBtnCls} disabled={pending || !bank} onClick={chooseBank}>
            銀行振込
          </button>
          {!bank && <p className="text-center text-sm">銀行振込は準備中です</p>}
        </div>
      )}

      {step === 'ask_bank' && (
        <div className="space-y-2">
          <p className={msgCls}>お振込みはお済みですか</p>
          <button type="button" className={bigBtnCls} disabled={pending} onClick={() => payCard({ confirmNotBank: true })}>
            まだ振り込んでいない
          </button>
          {/* 「もう振り込みました」→「振り込みました」の3つの欄（ご案内が出せる時はご案内の下の欄を開く） */}
          <button
            type="button"
            className={subBtnCls}
            disabled={pending}
            onClick={() => {
              setToldDone(false);
              if (bank) { setOpenForm(true); setStep('bank'); } else setStep('told_form');
            }}
          >
            振り込みました
          </button>
          <button type="button" className={smallLinkCls} disabled={pending} onClick={() => setStep(home)}>
            戻る
          </button>
        </div>
      )}

      {step === 'told_form' && !toldDone && (
        <BankToldForm token={token} today={today} initialAmount={toldAmount ?? remaining} onDone={() => setToldDone(true)} onCancel={() => setStep(home)} />
      )}
      {step === 'told_form' && toldDone && (
        <div className={msgCls}>
          {toldDoneLines(cardOn).map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
      )}

      {step === 'told_open' && toldAmount != null && !toldMore && (
        <div className="space-y-2">
          <p className={msgCls}>お振込みを確認中です。クレジットカードでお支払いいただくと二重のお支払いになります</p>
          <button type="button" className={bigBtnCls} disabled={pending} onClick={() => setStep(home)}>
            戻る
          </button>
          <button type="button" className={smallLinkCls} disabled={pending} onClick={() => payCard({ confirmNotBank: true, confirmTold: true })}>
            クレジットカードで支払う
          </button>
        </div>
      )}

      {step === 'told_open' && toldAmount != null && toldMore && (
        <div className="space-y-2">
          <p className={msgCls}>
            お振込みの {yenJa(toldAmount)}は確認中です。残りの {yenJa(remaining - toldAmount)}のみを、クレジットカードでお支払いいただきます
          </p>
          <button type="button" className={bigBtnCls} disabled={pending} onClick={() => payCard({ confirmNotBank: true, confirmTold: true })}>
            クレジットカードで支払う
          </button>
          <button type="button" className={subBtnCls} disabled={pending} onClick={() => setStep(home)}>
            戻る
          </button>
        </div>
      )}

      {goUrl && (
        <a href={goUrl} rel="noreferrer" className={subBtnCls}>
          決済画面を開く
        </a>
      )}
      {error && <p className={msgCls}>{error}</p>}
      <p className="text-center text-sm">画面が進まない場合は、Safari や Chrome などのブラウザで開いてください</p>
    </div>
  );
}
