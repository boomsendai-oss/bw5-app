// ⚠️ 公開ページ(認証なし)。理由: SSM学生無料枠の専用エントリー(コードの照合・枠数・部門・金額はサーバー側の SsmForm → order-actions で強制)。
// ?code=XXXX 付きのURLで開くと、コードが入った状態で始まる(SSMの先生から学生へURLを配るだけで済むように)。
import type { Metadata } from 'next';
import Bf7SsmForm from './SsmForm';

export const metadata: Metadata = {
  title: "SSM学生 無料エントリー | BOOMER'S FIGHT!!! vol.7",
  robots: { index: false, follow: false },
};

export default async function Bf7SsmPage({ searchParams }: { searchParams: Promise<{ code?: string | string[] }> }) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.code) ? sp.code[0] : sp.code;
  return <Bf7SsmForm initialCode={(raw ?? '').slice(0, 40)} />;
}
