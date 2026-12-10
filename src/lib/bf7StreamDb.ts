// BOOMER'S FIGHT!!! vol.7 オンライン配信。2026-12-10
// 視聴キー・同時1端末・署名付き再生URLは vol.6 の仕組み(bf6StreamDb)をそのまま使い、
// キーに event='bf7' を付けて vol.6 のキーと混ざらないようにする。
// Cloudflareの設定(cf_*)は vol.6 と同じ bf_settings のものを使う(配信アカウント・ライブ入力は共通)。
// 販売の開閉と公開期限は vol.7 の bf7_settings に持つ(stream_open / stream_archive_until)。
import { getAll } from '@/lib/db';
import { sendEmail } from '@/lib/email';
import { issueBf6StreamKeys } from '@/lib/bf6StreamDb';
import { buildBf7StreamKeyEmail } from '@/lib/bf7Email';
import { formatBf7ReceiptNo } from '@/lib/bf7Entry';
import type { OwnBf7Order } from '@/lib/bf7EntryDb';

/** アーカイブの公開期限の既定。開催日(1/30)から1週間 */
export const BF7_STREAM_ARCHIVE_UNTIL_DEFAULT = '2027-02-06';

export interface Bf7StreamSettings {
  open: boolean;
  archiveUntil: string;
  /**
   * vol.7で使うCloudflareのライブ入力。空ならvol.6と同じ入力を使う。
   * ⚠️ vol.6の入力のままだと、配信が始まるまで視聴ページにvol.6の録画が出る(2026-12-10 確認)。
   *    vol.7用の入力を bf7_settings の cf_live_input_uid に入れておくこと。
   */
  liveInputUid: string;
}

export async function getBf7StreamSettings(): Promise<Bf7StreamSettings> {
  const rows = await getAll(
    "SELECT key, value FROM bf7_settings WHERE key IN ('stream_open','stream_archive_until','cf_live_input_uid')"
  ).catch(() => []);
  const map = new Map<string, string>(rows.map((r) => [String(r.key), String(r.value)]));
  return {
    open: map.get('stream_open') === '1',
    archiveUntil: map.get('stream_archive_until') || BF7_STREAM_ARCHIVE_UNTIL_DEFAULT,
    liveInputUid: map.get('cf_live_input_uid') || '',
  };
}

/** 決済確定した注文に配信チケットが含まれていれば、vol.7の視聴キーを発行してメールで送る。 */
export async function handleBf7StreamPurchase(order: OwnBf7Order): Promise<void> {
  const stream = order.items.find((i) => i.itemType === 'stream');
  if (!stream) return;
  try {
    const { archiveUntil } = await getBf7StreamSettings();
    const keys = await issueBf6StreamKeys(order.orderId, order.email, stream.qty, 'bf7');
    for (const key of keys) {
      const mail = buildBf7StreamKeyEmail({
        buyerName: order.buyerName,
        streamKey: key,
        receiptNo: formatBf7ReceiptNo(order.orderId),
        archiveUntil,
      });
      await sendEmail({ to: order.email, subject: mail.subject, text: mail.text });
    }
  } catch (e) {
    // キー発行失敗はWebhook自体を落とさない(ログを残しスタッフ対応)
    console.error('[bf7] stream key issue failed. order:', order.orderId, e instanceof Error ? e.message : e);
  }
}
