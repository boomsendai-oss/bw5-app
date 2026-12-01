import { NextRequest, NextResponse } from 'next/server';
import { isAuthorized, unauthorized } from '@/lib/eventAuth';
import { notifyTaro, pushoverTarget } from '@/lib/notify';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// 事務所Mac(M1)のログイン見張り役(boom-events-hub/scripts/login_watch)からの通知の受け口。
// M1のChromeで HACOMONO・Lステップ・LINE公式 のログインが切れた/戻った時に、
// TAROのスマホへ notifyTaro(Pushover→だめならLINE→メール)で知らせる。2026-11-02
// 通知を出す回数の抑止(切れた時1回・6時間ごと・戻った時1回)は見張り役の側で行う。
// POST body: { title: string, message: string }
export async function POST(req: NextRequest) {
  if (!(await isAuthorized(req))) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const title = typeof body.title === 'string' ? body.title.slice(0, 200) : '';
  const message = typeof body.message === 'string' ? body.message.slice(0, 1500) : '';
  if (!title) return NextResponse.json({ error: 'title is required' }, { status: 400 });
  try {
    // via: 'pushover' | 'line' | 'mail'。'mail' はスマホに届いていない(2026-12-01 メロジョイの知らせがメールだけだった)
    const via = await notifyTaro({ subjectPrefix: '[BOOM ログイン見張り]', subject: title, body: message });
    return NextResponse.json({ ok: true, via });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: msg }, { status: 502 });
  }
}

// 通知の経路の点検(2026-12-01)。鍵の中身は返さない。
// Pushover: 鍵が正しいか・TAROの端末が登録されているか(devices)・買い切りの登録(licenses)・今月の残り回数。
// LINE: 鍵が入っているかだけ。
export async function GET(req: NextRequest) {
  if (!(await isAuthorized(req))) return unauthorized();
  const env = process.env;
  const po = pushoverTarget(env);
  const out: Record<string, unknown> = {
    pushover: { configured: Boolean(po) },
    line: { configured: Boolean(env.LINE_CHANNEL_ACCESS_TOKEN && env.TARO_LINE_USER_ID) },
  };
  if (po) {
    try {
      const r = await fetch('https://api.pushover.net/1/users/validate.json', {
        method: 'POST',
        body: new URLSearchParams({ token: po.appToken, user: po.userKey }),
        signal: AbortSignal.timeout(10_000),
      });
      const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
      const l = await fetch(`https://api.pushover.net/1/apps/limits.json?token=${encodeURIComponent(po.appToken)}`, {
        signal: AbortSignal.timeout(10_000),
      });
      const lj = (await l.json().catch(() => ({}))) as Record<string, unknown>;
      out.pushover = {
        configured: true,
        status: j.status,
        devices: j.devices,
        licenses: j.licenses,
        errors: j.errors,
        limit: lj.limit,
        remaining: lj.remaining,
        reset: lj.reset,
      };
    } catch (e) {
      out.pushover = { configured: true, error: e instanceof Error ? e.message : String(e) };
    }
  }
  return NextResponse.json(out);
}
