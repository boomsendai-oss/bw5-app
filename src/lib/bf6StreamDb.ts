// BF6オンライン配信のDB層。src/lib/db.ts 経由のみ。
// 視聴キー発行(Webhook起点)・ログイン(同時1端末)・ハートビートを担当する。
import { execute, getAll, getOne } from '@/lib/db';
import {
  buildStreamKeyEmail,
  decideSessionTakeover,
  generateStreamKey,
  signStreamPlaybackToken,
  streamKeyDigest,
} from '@/lib/bf6Stream';
import { sendEmail } from '@/lib/email';
import { formatReceiptNo } from '@/lib/bf6';
import type { OwnBf6Order } from '@/lib/bf6Db';

const SESSION_TTL_SEC = 60;
// 早めにログインした視聴者がイベント中に切れないよう12時間(OPEN前〜CLOSE後を余裕で覆う)
const PLAYBACK_TOKEN_TTL_SEC = 12 * 60 * 60;

/**
 * 視聴キーがどの回のものか。Cloudflareのライブ入力は回をまたいで使い回すので、
 * vol.6のキーでvol.7が見られないよう、ログインは必ず回を指定して照合する(2026-12-10)。
 */
export type StreamEvent = 'bf6' | 'bf7';

function nowIso(): string {
  return new Date().toISOString();
}

export interface Bf6StreamConfig {
  open: boolean;
  archiveUntil: string;
  customerCode: string;
  liveInputUid: string;
  signingKeyId: string;
  signingKeyPem: string;
}

/** bf_settings の stream_* / cf_* キーから配信設定を読む。 */
export async function getBf6StreamConfig(): Promise<Bf6StreamConfig> {
  const rows = await getAll(
    "SELECT key, value FROM bf_settings WHERE key IN ('stream_open','stream_archive_until','cf_customer_code','cf_live_input_uid','cf_signing_key_id','cf_signing_key_pem')"
  );
  const map = new Map<string, string>(rows.map((r) => [String(r.key), String(r.value)]));
  return {
    open: map.get('stream_open') === '1',
    archiveUntil: map.get('stream_archive_until') ?? '',
    customerCode: map.get('cf_customer_code') ?? '',
    liveInputUid: map.get('cf_live_input_uid') ?? '',
    signingKeyId: map.get('cf_signing_key_id') ?? '',
    signingKeyPem: map.get('cf_signing_key_pem') ?? '',
  };
}

/**
 * 注文に対する視聴キーを発行する(冪等: 既に必要枚数あれば再発行しない)。
 * Webhookの再送で呼ばれても増殖しない。
 */
export async function issueBf6StreamKeys(
  orderId: number,
  email: string,
  qty: number,
  event: StreamEvent = 'bf6'
): Promise<string[]> {
  // order_id は回ごとの注文番号(bf6_orders / bf7_orders)なので、event とセットで見る
  const existing = await getAll('SELECT stream_key FROM bf_stream_keys WHERE order_id = ? AND event = ? ORDER BY id', [
    orderId,
    event,
  ]);
  const keys = existing.map((r) => String(r.stream_key));
  const now = nowIso();
  while (keys.length < qty) {
    const key = generateStreamKey(event === 'bf7' ? 'BF7' : 'BF6');
    try {
      await execute(
        'INSERT INTO bf_stream_keys (order_id, stream_key, email, status, event, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [orderId, key, email, 'active', event, now, now]
      );
      keys.push(key);
    } catch {
      // UNIQUE衝突(天文学的確率)は再生成
    }
  }
  return keys;
}

/** 決済確定した注文に配信チケットが含まれていればキーを発行しメール送付する。 */
export async function handleBf6StreamPurchase(order: OwnBf6Order): Promise<void> {
  const stream = order.items.find((i) => i.itemType === 'stream');
  if (!stream) return;
  try {
    const keys = await issueBf6StreamKeys(order.orderId, order.email, stream.qty);
    for (const key of keys) {
      const mail = buildStreamKeyEmail({
        buyerName: order.buyerName,
        streamKey: key,
        receiptNo: formatReceiptNo(order.orderId),
      });
      await sendEmail({ to: order.email, subject: mail.subject, text: mail.text });
    }
  } catch (e) {
    // キー発行失敗はWebhook自体を落とさない(ログを残しスタッフ対応)
    console.error('[bf6] stream key issue failed. order:', order.orderId, e instanceof Error ? e.message : e);
  }
}

export type StreamLoginResult =
  | { ok: true; iframeSrc: string }
  | { ok: false; reason: 'invalid' | 'busy' | 'not_ready' | 'closed' };

/**
 * 視聴ログイン。キー照合→同時1端末チェック→セッション確保→再生URL発行。
 * キーは高エントロピー(12文字・紛らわしい文字なし)なのでキー単体で認可する。
 * メール照合を課すと「購入者がキーを家族に渡す」際に購入者のメールも要求してしまうため廃止(TARO 2026-08-06)。
 * 生存TTL内の別セッションがいる場合は 'busy'。
 */
export async function streamLogin(
  normalizedKey: string,
  sessionId: string,
  userAgent: string,
  event: StreamEvent = 'bf6',
  /** 回ごとのライブ入力(空なら bf_settings の cf_live_input_uid)。前の回の録画が見えないよう回で分ける */
  liveInputUidOverride = ''
): Promise<StreamLoginResult> {
  const base = await getBf6StreamConfig();
  const cfg = liveInputUidOverride ? { ...base, liveInputUid: liveInputUidOverride } : base;
  if (!cfg.liveInputUid || !cfg.customerCode) return { ok: false, reason: 'not_ready' };

  const row = await getOne("SELECT * FROM bf_stream_keys WHERE stream_key = ? AND status = 'active' AND event = ?", [
    normalizedKey,
    event,
  ]);
  if (!row) {
    console.warn('[bf6] stream login failed. key digest:', streamKeyDigest(normalizedKey));
    return { ok: false, reason: 'invalid' };
  }

  const keyId = Number(row.id);
  const nowMs = Date.now();
  const session = await getOne('SELECT * FROM bf_stream_sessions WHERE key_id = ?', [keyId]);
  const decision = decideSessionTakeover(
    session ? { sessionId: String(session.session_id), lastSeenAt: Number(session.last_seen_at) } : null,
    sessionId,
    nowMs,
    SESSION_TTL_SEC
  );
  if (!decision.allow) return { ok: false, reason: 'busy' };

  await execute(
    'INSERT INTO bf_stream_sessions (key_id, session_id, last_seen_at, user_agent, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(key_id) DO UPDATE SET session_id = excluded.session_id, last_seen_at = excluded.last_seen_at, user_agent = excluded.user_agent, updated_at = excluded.updated_at',
    [keyId, sessionId, nowMs, userAgent.slice(0, 200), nowIso()]
  );

  // 署名付き再生トークン(設定があれば)。なければ素のUID(署名必須OFFのテスト用入力)
  const target =
    cfg.signingKeyId && cfg.signingKeyPem
      ? signStreamPlaybackToken(
          { signingKeyId: cfg.signingKeyId, signingKeyPem: cfg.signingKeyPem },
          cfg.liveInputUid,
          Math.floor(nowMs / 1000) + PLAYBACK_TOKEN_TTL_SEC
        )
      : cfg.liveInputUid;
  return {
    ok: true,
    iframeSrc: `https://customer-${cfg.customerCode}.cloudflarestream.com/${target}/iframe?autoplay=true`,
  };
}

/**
 * 会場LED用の再生URL。視聴キーも同時視聴の枠も使わない。
 *
 * ⚠️ これは「配信できているか」を会場で確かめるためだけのもの(TARO 2026-09-25)。
 *    LEDの画面(/bf6/screen)は公開ページなので、配信モードのあいだだけ
 *    /api/bf6/screen がこのURLを返す。URLを知っている人は配信チケット無しでも
 *    見られる状態になる。**LEDを配信モードのままにしないこと。**
 *    TARO判断:「この画面にアクセスできる人が実際にいないので問題ない」。
 */
export async function getBf6ScreenStreamSrc(): Promise<string | null> {
  const cfg = await getBf6StreamConfig();
  if (!cfg.liveInputUid || !cfg.customerCode) return null;
  const target =
    cfg.signingKeyId && cfg.signingKeyPem
      ? signStreamPlaybackToken(
          { signingKeyId: cfg.signingKeyId, signingKeyPem: cfg.signingKeyPem },
          cfg.liveInputUid,
          Math.floor(Date.now() / 1000) + PLAYBACK_TOKEN_TTL_SEC
        )
      : cfg.liveInputUid;
  // LEDは音を出さない(会場の音響と二重になる)。muted で自動再生する
  return `https://customer-${cfg.customerCode}.cloudflarestream.com/${target}/iframe?autoplay=true&muted=true&controls=false`;
}

export type StreamHeartbeatResult = { ok: true } | { ok: false; reason: 'taken' | 'invalid' };

/** 視聴中の生存通知(20秒ごと)。別端末に乗っ取られていたら taken を返す。 */
export async function streamHeartbeat(
  normalizedKey: string,
  sessionId: string,
  event: StreamEvent = 'bf6'
): Promise<StreamHeartbeatResult> {
  const row = await getOne("SELECT id FROM bf_stream_keys WHERE stream_key = ? AND status = 'active' AND event = ?", [
    normalizedKey,
    event,
  ]);
  if (!row) return { ok: false, reason: 'invalid' };
  const session = await getOne('SELECT session_id FROM bf_stream_sessions WHERE key_id = ?', [Number(row.id)]);
  if (!session || String(session.session_id) !== sessionId) return { ok: false, reason: 'taken' };
  await execute('UPDATE bf_stream_sessions SET last_seen_at = ?, updated_at = ? WHERE key_id = ?', [
    Date.now(),
    nowIso(),
    Number(row.id),
  ]);
  return { ok: true };
}

export type StreamViewer = {
  keyId: number;
  /** 購入者名。TARO用のテストキーなど、申込に紐づかないものは空 */
  buyerName: string;
  email: string;
  /** 視聴中(最後の生存通知から60秒以内) */
  watching: boolean;
  /** 端末の種類。iPhone / iPad / Android / Mac / Windows / その他 */
  device: string;
  /** 最後に生存通知が来た時刻(ISO)。一度も見ていなければ null */
  lastSeenAt: string | null;
};

/** user-agent から端末の種類だけを取り出す(当日の画面に長い文字列を出さないため) */
export function deviceLabel(ua: string): string {
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows';
  if (!ua) return '—';
  return 'その他';
}

/**
 * いま配信を見ている人。スタッフ画面の「配信 接続中」に出す(TARO 2026-09-26)。
 *
 * 判定は視聴ページが20秒ごとに送る生存通知(bf_stream_sessions.last_seen_at)。
 * ⚠️ 数えるのは「端末」であって人数ではない。1つのキーで同時1端末なので、
 *    家族が同じ画面を4人で見ていても1と数える。
 */
export async function listBf6StreamViewers(
  now: number = Date.now(),
  event: StreamEvent = 'bf6'
): Promise<StreamViewer[]> {
  // 購入者名は回ごとの注文表から引く(vol.6=bf_orders / vol.7=bf7_orders)
  const ordersTable = event === 'bf7' ? 'bf7_orders' : 'bf_orders';
  const rows = await getAll(
    `SELECT k.id, k.email, o.buyer_name, s.last_seen_at, s.user_agent
       FROM bf_stream_keys k
       LEFT JOIN ${ordersTable} o ON o.id = k.order_id
       LEFT JOIN bf_stream_sessions s ON s.key_id = k.id
      WHERE k.status = 'active' AND k.event = ?
      ORDER BY k.id`,
    [event]
  ).catch(() => []);
  return rows.map((r) => {
    const seen = r.last_seen_at === null || r.last_seen_at === undefined ? null : Number(r.last_seen_at);
    return {
      keyId: Number(r.id),
      buyerName: String(r.buyer_name ?? ''),
      email: String(r.email ?? ''),
      watching: seen !== null && now - seen <= SESSION_TTL_SEC * 1000,
      device: deviceLabel(String(r.user_agent ?? '')),
      lastSeenAt: seen === null ? null : new Date(seen).toISOString(),
    };
  });
}
