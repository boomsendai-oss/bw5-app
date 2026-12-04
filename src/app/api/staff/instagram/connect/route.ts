import { NextRequest, NextResponse } from 'next/server';
import { isAuthorized, unauthorized } from '@/lib/eventAuth';
import { buildConsentUrl, encodeOAuthState, parseIgAccount, verifyTaroConnectTicket } from '@/lib/instagram';
import { OAUTH_STATE_COOKIE } from '@/lib/googleCalendar';
import { randomUUID } from 'crypto';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// GET /api/staff/instagram/connect
// Instagram(Facebook Login for Business)連携の同意画面へリダイレクトする。
// 認証: 管理パスワード
//
// ?account=taro … TARO個人のInstagram(@taro_bsb)をつなぐ(2026-12-04)。トークンは
//   settings の taro_instagram_* に保存し、BOOM公式(instagram_*)には触らない。
//   TARO個人の分に限り、スタッフのログインが無くても使い捨ての合言葉 ?t=... で開ける
//   (TAROがスマホで1回押すだけにするため。合言葉は期限つきで、連携が済んだら消える)。
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const account = parseIgAccount(url.searchParams.get('account'));
  const ticketOk = account === 'taro' && (await verifyTaroConnectTicket(url.searchParams.get('t')));
  if (!ticketOk && !(await isAuthorized(req))) return unauthorized();
  const origin = url.origin;
  try {
    // M20(横展開): CSRF対策のstateを発行してcookieとURL両方に載せる
    const state = encodeOAuthState(account, randomUUID());
    const url = buildConsentUrl(origin, state);
    const res = NextResponse.redirect(url);
    res.cookies.set(OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 600,
    });
    return res;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
