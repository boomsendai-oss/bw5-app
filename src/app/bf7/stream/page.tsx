// ⚠️ 公開ページ(認証なし)。理由: vol.7オンライン配信チケットの販売ページ(一般向け)。
//
// 販売していないときは案内を出さず、黙ってイベントページへ戻す(vol.6と同じ・TARO 2026-09-17)。
// ただしスタッフのログイン中は、売り始める前の確認のために開ける。
// 受付の開閉は bf7_settings の stream_open('1'で販売)。
import { redirect } from 'next/navigation';
import { getBf7StreamSettings } from '@/lib/bf7StreamDb';
import { isAuthorizedServer } from '@/lib/eventAuth';
import StreamClient from './StreamClient';

export const dynamic = 'force-dynamic';

export default async function Bf7StreamPage() {
  const st = await getBf7StreamSettings();
  const preview = !st.open && (await isAuthorizedServer());
  if (!st.open && !preview) redirect('/bf7');
  return <StreamClient preview={preview} />;
}
