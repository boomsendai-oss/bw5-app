'use server';

// ⚠️ 公開Server Actions(認証なし)。理由: BOOMER'S FIGHT!!! vol.7 は外部参加者も対象の
// 公開イベントで、/bf7/entry・/bf7/ticket の公開フォームが叩くため(vol.6の actions.ts と同じ)。
// PII対策(M22): 名簿は getPublicBf7Entries(公開列=ダンサーネーム/ジャンル/REP/部門のみ)に限定。
// 本名・電話・メール・IGを返す公開経路は作らない。個別閲覧は edit_token 完全一致の1件のみ。
// 送信はIP単位のレート制限。金額は必ずサーバ側で再計算する。
// 確認用モード: 受付前でも、スタッフとしてログイン中(isAuthorizedServer=サーバ側で署名検証)なら
// 申込画面を表示し、当日現金に限ってテスト申込を通す。カードは本物の請求になるので通さない。
// テスト申込には印を付け、定員と公開エントリーリストに数えない(bf7EntryDb の BF7_STAFF_TEST_NOTE)。
import { headers } from 'next/headers';
import { checkRateLimit, isAuthorizedServer } from '@/lib/eventAuth';
import { validateBf6Order, validateBf6SsmEntry, type Bf6SsmEntryInput, type Bf6OrderInput, type Bf6Pricing, type Bf6Division } from '@/lib/bf6';
import { bf7SalesGateError, isBf7EntryAccepting, isBf7TicketAccepting, jstStamp, toBf7DivisionWording } from '@/lib/bf7Entry';
import {
  calcBf7Remaining,
  createBf7Order,
  getBf7Settings,
  getBf7Usage,
  getPublicBf7Entries,
  loadBf7OrderByToken,
  markBf7StaffTestOrder,
  saveBf7StripeSession,
  BF7_STAFF_TEST_NOTE,
  countBf7SsmFreeOrders,
  createBf7SsmFreeOrder,
  getBf7SsmConfig,
  type PublicBf7Entry,
} from '@/lib/bf7EntryDb';
import { buildBf7CheckoutFormParams, buildBf7LineItems, createBf7CheckoutSession } from '@/lib/bf7Stripe';
import { sendBf7OrderEmail } from '@/lib/bf7Email';
import { retrieveCheckoutSession } from '@/lib/partyStripe';
import { todayJst } from '@/lib/dateJst';
import { FALLBACK_HOST } from '@/lib/appOrigin';

async function clientIp(): Promise<string> {
  const h = await headers();
  const xff = h.get('x-forwarded-for') || '';
  return xff.split(',')[0].trim() || 'unknown';
}

export interface Bf7PublicContext {
  entryOpen: boolean;
  ticketOpen: boolean;
  pricing: Bf6Pricing;
  capacity: Record<Bf6Division, number>;
  remaining: { divisions: Record<Bf6Division, number>; tickets: number };
  entryStart: string;
  entryDeadline: string;
  ticketStart: string;
  ticketDeadline: string;
  /** サーバ基準の今日(JST)。端末の時計ズレで表示と請求が食い違わないように使う */
  today: string;
  /** サーバ基準の今(JST 'YYYY-MM-DDTHH:MM')。受付開始の時刻(例 19:00)の判定に使う */
  now: string;
  /** 受付前だがスタッフのログイン中なので、確認のために画面を開いている */
  preview: boolean;
}

// 公開: 料金・残枠・受付状態(いずれも公開情報)を返す。名簿・PIIは含まない。
export async function getBf7Context(): Promise<Bf7PublicContext> {
  const settings = await getBf7Settings();
  const usage = await getBf7Usage();
  const today = todayJst();
  const now = jstStamp();
  const entryAccepting = isBf7EntryAccepting(settings, now);
  const ticketAccepting = isBf7TicketAccepting(settings, now);
  const staff = !(entryAccepting && ticketAccepting) && (await isAuthorizedServer());
  return {
    entryOpen: entryAccepting || staff,
    ticketOpen: ticketAccepting || staff,
    pricing: settings.pricing,
    capacity: settings.capacity,
    remaining: calcBf7Remaining(settings, usage),
    entryStart: settings.entryStart,
    entryDeadline: settings.entryDeadline,
    ticketStart: settings.ticketStart,
    ticketDeadline: settings.ticketDeadline,
    today,
    now,
    preview: staff,
  };
}

export type Bf7SubmitResult =
  | { ok: true; token: string; payMethod: 'prepaid' | 'onsite'; amountTotal: number }
  | { ok: false; error: string };

export async function submitBf7Order(payload: Bf6OrderInput): Promise<Bf7SubmitResult> {
  const ip = await clientIp();
  if (!(await checkRateLimit(`bf7order:${ip}`, 20, 3600))) {
    return { ok: false, error: '送信が多すぎます。しばらくしてからお試しください' };
  }
  const settings = await getBf7Settings();
  const validated = validateBf6Order(payload);
  if (typeof validated === 'string') return { ok: false, error: toBf7DivisionWording(validated) };
  const gateError = bf7SalesGateError(validated, settings);
  // 受付前・締切後でも、スタッフの確認用テスト(当日現金のみ)は通す
  const staffTest = Boolean(gateError) && (await isAuthorizedServer());
  if (gateError && !staffTest) return { ok: false, error: gateError };
  if (staffTest && validated.payMethod !== 'onsite') {
    return { ok: false, error: '確認用モードではカード決済は選べません(本物の請求になるため)。「当日会場でお支払い」で試してください' };
  }
  // テスト申込の印(備考欄)はスタッフだけが付ける。お客さんが同じ文字を送ってきたら消す
  // (付いたままだと定員とエントリーリストから外れてしまう・2026-12-04 点検で発見)
  if (typeof validated.note === 'string' && validated.note.includes(BF7_STAFF_TEST_NOTE)) {
    validated.note = validated.note.split(BF7_STAFF_TEST_NOTE).join('').trim();
  }
  const created = await createBf7Order(validated);
  if (!created.ok) return { ok: false, error: created.error };
  if (staffTest) await markBf7StaffTestOrder(created.editToken);
  if (validated.payMethod === 'onsite') {
    // 当日現金は申込した時点で確定=このタイミングで受付メールを送る(カードはWebhookで決済確定時)
    const order = await loadBf7OrderByToken(created.editToken);
    if (order) await sendBf7OrderEmail(order, created.editToken);
  }
  return { ok: true, token: created.editToken, payMethod: validated.payMethod, amountTotal: created.amountTotal };
}

// 公開: エントリーリスト(ダンサーネーム/ジャンル/REP/部門のみ)。
export async function getBf7EntryList(): Promise<PublicBf7Entry[]> {
  return getPublicBf7Entries();
}

export type Bf7CheckoutResult = { ok: true; url: string } | { ok: false; error: string };

/**
 * Stripe Checkoutへの遷移。金額・明細はDBに保存済みの注文からサーバ側で組み立てる
 * (クライアント申告額は一切使わない)。決済確定はWebhook側が正本。
 */
export async function startBf7Checkout(token: string): Promise<Bf7CheckoutResult> {
  const ip = await clientIp();
  if (!(await checkRateLimit(`bf7pay:${ip}`, 30, 3600))) {
    return { ok: false, error: '操作が多すぎます。しばらくしてからお試しください' };
  }
  if (!token) return { ok: false, error: '申込が見つかりません' };
  const order = await loadBf7OrderByToken(token);
  if (!order) return { ok: false, error: '申込が見つかりません' };
  if (order.paymentStatus === 'paid') return { ok: false, error: 'この申込はお支払い済みです' };
  if (order.paymentStatus === 'expired') {
    return { ok: false, error: '30分以内に決済が完了しなかったため、この申込は無効になりました。お手数ですがもう一度お申し込みください' };
  }
  if (order.payMethod !== 'prepaid' || order.paymentStatus !== 'pending') {
    return { ok: false, error: 'この申込はカード決済の対象ではありません' };
  }

  // 決済から戻った直後は、Stripeからの知らせ(Webhook)が届くまで数秒「決済待ち」のままになる。
  // その間に支払いボタンを押されても二重に請求しないよう、作った決済ページの状態を先に確かめる(2026-12-05 点検)
  if (order.stripeSessionId) {
    const prev = await retrieveCheckoutSession(order.stripeSessionId);
    if (prev.status === 'complete') {
      return { ok: false, error: 'お支払いは完了しています。反映まで数秒かかることがあるので、少し待ってから画面を再読み込みしてください' };
    }
    if (prev.status === 'open' && prev.url) return { ok: true, url: prev.url };
  }

  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? FALLBACK_HOST;
  const proto = h.get('x-forwarded-proto') ?? 'https';
  const completeUrl = `${proto}://${host}/bf7/complete?t=${token}`;

  try {
    const params = buildBf7CheckoutFormParams({
      lineItems: buildBf7LineItems(order),
      successUrl: completeUrl,
      cancelUrl: completeUrl,
      customerEmail: order.email,
      orderId: order.orderId,
      expiresAtEpochSec: Math.floor(Date.now() / 1000) + 30 * 60,
    });
    const session = await createBf7CheckoutSession(params);
    await saveBf7StripeSession(order.orderId, session.id);
    return { ok: true, url: session.url };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : '決済ページの作成に失敗しました' };
  }
}

// ───────────────────────── SSM学生無料枠(2026-12-09 TARO決定・OPEN部門に5名) ─────────────────────────
// ⚠️ 公開(認証なし)。理由: SSMの学生が /bf7/ssm から申し込むため。招待コードはサーバー側でのみ照合し、
// コードが合わなければ残枠も申込も返さない。人数・期間・部門(OPEN固定)・金額(0円)はすべてサーバー側で決める。

export type Bf7SsmStatus = { ok: true; remaining: number } | { ok: false; reason: 'code' | 'closed' | 'full' | 'busy' };

async function checkBf7SsmGate(code: string): Promise<Bf7SsmStatus & { limit?: number }> {
  const cfg = await getBf7SsmConfig();
  if (!cfg.code || (code ?? '').trim().toUpperCase() !== cfg.code.toUpperCase()) return { ok: false, reason: 'code' };
  const today = todayJst();
  if ((cfg.start && today < cfg.start) || (cfg.deadline && today > cfg.deadline)) return { ok: false, reason: 'closed' };
  const used = await countBf7SsmFreeOrders();
  if (used >= cfg.limit) return { ok: false, reason: 'full' };
  return { ok: true, remaining: cfg.limit - used, limit: cfg.limit };
}

/** コードが正しい場合だけ残枠を返す。 */
export async function getBf7SsmStatus(code: string): Promise<Bf7SsmStatus> {
  const ip = await clientIp();
  // 学校のWi-Fiからは全員が同じIPに見えるので、1クラスが一斉に開いても止まらない回数にする
  if (!(await checkRateLimit(`bf7ssm:${ip}`, 300, 3600))) return { ok: false, reason: 'busy' };
  const gate = await checkBf7SsmGate(code);
  return gate.ok ? { ok: true, remaining: gate.remaining } : gate;
}

export async function submitBf7SsmEntry(
  code: string,
  payload: Bf6SsmEntryInput,
  isSsmStudent: boolean
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  // SSMの学生であることの本人確認(画面のチェック)。サーバーでも必ず確かめる(2026-12-09 TARO)
  if (isSsmStudent !== true) return { ok: false, error: '「SSMの学生です」にチェックを入れてください' };
  const ip = await clientIp();
  if (!(await checkRateLimit(`bf7ssm-submit:${ip}`, 60, 3600))) {
    return { ok: false, error: '送信が多すぎます。しばらくしてからお試しください' };
  }
  const gate = await checkBf7SsmGate(code);
  if (!gate.ok) {
    return {
      ok: false,
      error: gate.reason === 'code' ? '招待コードが正しくありません' : gate.reason === 'full' ? 'SSM学生無料枠は埋まりました' : '現在SSM学生枠の受付期間外です',
    };
  }
  const validated = validateBf6SsmEntry(payload);
  if (typeof validated === 'string') return { ok: false, error: toBf7DivisionWording(validated) };
  const created = await createBf7SsmFreeOrder(validated, gate.limit ?? 5);
  if (!created.ok) return { ok: false, error: created.error };
  // 無料=即確定なので、ここで確定メールを送る
  const order = await loadBf7OrderByToken(created.editToken);
  if (order) await sendBf7OrderEmail(order, created.editToken);
  return { ok: true, token: created.editToken };
}
