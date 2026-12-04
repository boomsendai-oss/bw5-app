import { NextResponse, type NextRequest } from 'next/server';

/**
 * 認証プロキシ (Next.js 16: middleware → proxy)
 *
 * edge runtime のため DB アクセス不可。
 * cookie の存在チェックのみ行い、実際の認証は API 層 (eventAuth.ts) に委譲。
 * header x-admin-password がある場合も通過させ、API 層で bcrypt 検証する。
 */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // BF6用エイリアスドメイン(boomersfight.vercel.app等)のルートはイベントTOPへ。
  // それ以外のホストの '/' は素通し(認証対象ではない)。
  if (pathname === '/') {
    const host = req.headers.get('host') ?? '';
    if (host.startsWith('boomersfight')) {
      const url = req.nextUrl.clone();
      url.pathname = '/bf6';
      return NextResponse.redirect(url);
    }
    // イベント用の恒久ドメイン(event.boom-sendai.com・2026-10-15 TARO決定)のトップは
    // 開催が近いイベントのページを出す。各イベントは event.boom-sendai.com/xmas のように
    // パスで出す。次のイベントに切り替えるときはここの行き先だけ変える。
    if (host.startsWith('event.')) {
      const url = req.nextUrl.clone();
      url.pathname = '/xmas';
      return NextResponse.rewrite(url);
    }
    // 物販ドメイン(shop.boom-sendai.com)のトップは商品ページを出す。
    // ここは redirect ではなく rewrite にして、共有されるURLを
    // 「shop.boom-sendai.com」だけの短い形に保つ。
    if (host.startsWith('shop.')) {
      const url = req.nextUrl.clone();
      url.pathname = '/merch/tshirt';
      return NextResponse.rewrite(url);
    }
    return NextResponse.next();
  }

  if (pathname === '/staff/events/login' || pathname === '/api/staff/events/login') return NextResponse.next();

  // ⚠️ 公開(認証なし)。BF6当日オペ(クルー)画面 /bf6/crew は PIN を外した。
  // 理由: TARO 2026-09-22「当日ここで変な時間を取られるより、なくした方がいい」。
  //   ClaudeはLED操作卓・集金が誰でも触れる危険を伝えたうえで、TAROが完全になくすと決定。
  //   (URL /bf6/crew は推測できる。イベント後に戻すなら、この分岐を元の PIN 判定に戻し、
  //    src/lib/bf6CrewDb.ts の isCrewAuthorized も戻すこと)
  // ⚠️ ここで return しないと、下の /staff 用の判定に落ちて管理ログインへ飛ばされる。
  if (pathname.startsWith('/bf6/crew')) return NextResponse.next();

  // ⚠️ 公開(認証はroute側)。TARO個人のInstagram連携(2026-12-04)。
  // TAROがスマホ(スタッフ未ログイン)で連携リンクを1回押すだけにするため、ここでは通す。
  //   - connect?account=taro … route側で使い捨ての合言葉(期限つき)を照合。無ければ管理ログインを要求
  //   - callback … route側でcookieのstateと完全一致を確認(一致しないcodeは捨てる)。BOOM公式の再連携も同じ道
  if (pathname === '/api/staff/instagram/callback') return NextResponse.next();
  if (pathname === '/api/staff/instagram/connect' && req.nextUrl.searchParams.get('account') === 'taro') {
    return NextResponse.next();
  }

  const cookie = req.cookies.get('staff_events_auth')?.value;
  if (cookie) return NextResponse.next();

  const header = req.headers.get('x-admin-password');
  if (header) return NextResponse.next();

  // クラウド取込(cloud_sync)は x-cron-secret で来る(2026-10-02)。ここは存在チェックだけで、
  // 照合は API 層の isAuthorizedOrCron が行う(それを使っていない route は従来どおり 401)。
  if (pathname.startsWith('/api/') && req.headers.get('x-cron-secret')) return NextResponse.next();

  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = req.nextUrl.clone();
  url.pathname = '/staff/events/login';
  url.searchParams.set('next', pathname);
  return NextResponse.redirect(url);
}

/**
 * 認可が必要な経路。
 *
 * ⚠️ 反転(「原則すべて認証・例外だけ公開」)は採らない。
 * `/api/vote` `/api/photo` `/api/video-preorder` 等の**公開API**が実在し、
 * 反転すると即座に顧客側の障害になるため。代わりに以下の運用で守る:
 *   1. スタッフ専用の非/staff経路はここに列挙する(M24で /admin・/api/admin を追加)
 *   2. 新規 route.ts は `withAuth` で包むか、「公開である理由」をコメントで書く(M27・CLAUDE.md規約)
 */
export const config = {
  matcher: [
    '/',
    '/staff/:path*',
    '/api/staff/:path*',
    '/api/settings',
    '/api/upload',
    // BF6当日オペ。/staff とは別PIN(bf6_crew_auth)で入れる隔離された運用画面
    '/bf6/crew',
    '/bf6/crew/:path*',
    // M24: BW5管理画面。旧実装は sessionStorage フラグだけで実質ノーガードだった
    '/admin',
    '/admin/:path*',
    '/api/admin/:path*',
  ],
};
