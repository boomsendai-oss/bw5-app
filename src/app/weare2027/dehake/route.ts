// ⚠️ 公開ページ(認証なし)。SSM「WE ARE 2027」の出はけ希望ページ。学校の講師の先生方がログインなしで開く(TARO 2026-12-11)。
// 答えの保存は /api/public/weare-dehake。検索よけに noindex を付けている。
import { HTML } from './html';

export const dynamic = 'force-static';

export function GET() {
  return new Response(HTML, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex, nofollow' },
  });
}
