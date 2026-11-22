// ⚠️ 公開ページ(認証なし)。理由: 公式LINE の『発表会』ボタン・申込フォームの画面0から開く「マイページのURLの再送」。
// 出すのはメールの欄とボタンだけ。答えはいつも同じ文で、申込があるかは出さない（resendUrlAction）。個人の情報を URL に載せない。
import Link from 'next/link';
import { getRecitalPublicContext } from '../context';
import { ResendForm } from './ResendForm';
import { BW6_BTN_SECONDARY, Bw6Band, Bw6Card, Bw6Page } from '@/components/recital/Bw6Look';

export const dynamic = 'force-dynamic';
// 送り直しのボタン（resendUrlAction）がメールを送る。Server Action はこの画面の時間を使うので、ふつうの時間で切れないように
export const maxDuration = 60;

export default async function Bw6ResendPage({ searchParams }: { searchParams: Promise<{ ev?: string; pv?: string }> }) {
  const ctx = await getRecitalPublicContext(await searchParams);
  if (!ctx.event) {
    return <p className="py-10 text-center text-navy-700">準備中です</p>;
  }
  const lineUrl = ctx.settings.line_url;
  return (
    <Bw6Page>
      {ctx.preview && <p className="bg-brand-600 px-3 py-1.5 text-center text-xs font-bold text-white">試し用の表示です</p>}
      <Bw6Band title="マイページのURLの再送">
        <Link href={`/bw6${ctx.qs}`} className="font-bold underline">
          ← 発表会のページ
        </Link>
      </Bw6Band>
      <main className="space-y-5 px-4 pt-5 text-navy-700">
        <p className="text-sm leading-relaxed text-navy-700/80">お申し込み時のメールアドレスを入力してください。マイページのURLをメールでお送りします。</p>
        <Bw6Card>
          <ResendForm eventKey={ctx.eventKey} pv={ctx.pv} />
        </Bw6Card>
        <Bw6Card className="space-y-3">
          <p className="text-sm leading-relaxed">メールが届かない場合は、公式LINEでお知らせください。</p>
          {lineUrl && (
            <a href={lineUrl} target="_blank" rel="noreferrer noopener" className={BW6_BTN_SECONDARY}>
              公式LINE
            </a>
          )}
        </Bw6Card>
      </main>
    </Bw6Page>
  );
}
