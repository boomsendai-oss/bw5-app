'use server';

// ⚠️ 公開Server Actions(認証なし)。理由: vol.7オンライン配信の購入ページ・視聴ページ(購入者向け)が叩くため。
// 認可は「視聴キーの完全一致」(12文字・高エントロピー)+IPレート制限+回(event='bf7')の一致。
// キーを家族に渡す運用を想定しメール照合は課さない(vol.6と同じ・TARO 2026-08-06)。
// 名簿・キー一覧を返す公開経路は作らない。
import { headers } from 'next/headers';
import { checkRateLimit } from '@/lib/eventAuth';
import { isPastDeadlineJst } from '@/lib/bf6';
import { normalizeStreamKey } from '@/lib/bf6Stream';
import { streamHeartbeat, streamLogin, type StreamHeartbeatResult, type StreamLoginResult } from '@/lib/bf6StreamDb';
import { getBf7StreamSettings } from '@/lib/bf7StreamDb';
import { getBf7Settings } from '@/lib/bf7EntryDb';

async function clientIp(): Promise<string> {
  const h = await headers();
  const xff = h.get('x-forwarded-for') || '';
  return xff.split(',')[0].trim() || 'unknown';
}

export interface Bf7StreamContext {
  open: boolean;
  price: number;
  archiveUntil: string;
}

// 公開: 配信の販売状態と価格(公開情報のみ)。
export async function getBf7StreamContext(): Promise<Bf7StreamContext> {
  const [st, settings] = await Promise.all([getBf7StreamSettings(), getBf7Settings()]);
  return { open: st.open, price: settings.pricing.stream, archiveUntil: st.archiveUntil };
}

export async function loginBf7Stream(key: string, sessionId: string): Promise<StreamLoginResult> {
  const ip = await clientIp();
  if (!(await checkRateLimit(`bf7stream:${ip}`, 30, 3600))) {
    return { ok: false, reason: 'invalid' };
  }
  const st = await getBf7StreamSettings();
  if (st.archiveUntil && isPastDeadlineJst(st.archiveUntil)) {
    return { ok: false, reason: 'closed' };
  }
  const h = await headers();
  const ua = h.get('user-agent') ?? '';
  return streamLogin(normalizeStreamKey(key), sessionId, ua, 'bf7', st.liveInputUid);
}

export async function heartbeatBf7Stream(key: string, sessionId: string): Promise<StreamHeartbeatResult> {
  const ip = await clientIp();
  // 20秒間隔×1端末で1時間180回。多端末の張り付きだけ弾く緩い制限
  if (!(await checkRateLimit(`bf7hb:${ip}`, 400, 3600))) {
    return { ok: false, reason: 'invalid' };
  }
  return streamHeartbeat(normalizeStreamKey(key), sessionId, 'bf7');
}
