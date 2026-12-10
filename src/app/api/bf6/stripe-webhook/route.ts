// ⚠️ 公開API(認証なし)。理由: Stripe Webhook受信用エンドポイント(Stripeのサーバが叩く)。
// 認可は Stripe-Signature ヘッダの署名検証(STRIPE_WEBHOOK_SECRET)で行い、
// 署名のない/不正な要求は400で弾く。決済確定はこのWebhookが正本(設計書v2)。
import { NextRequest, NextResponse } from 'next/server';
import { parseBf6WebhookEvent, verifyStripeSignature } from '@/lib/bf6Stripe';
import { parseKioskWebhookEvent } from '@/lib/kioskStripe';
import { parseTshirtWebhookEvent } from '@/lib/tshirtStripe';
import { applyTshirtPaidWebhook } from '@/lib/tshirtOrderDb';
import { sendTshirtOrderEmail } from '@/lib/tshirtEmail';
import { applyBf6WebhookEvent } from '@/lib/bf6Db';
import { sendBf6OrderEmail } from '@/lib/bf6Email';
import { handleBf6StreamPurchase } from '@/lib/bf6StreamDb';
import { parsePartyWebhookEvent } from '@/lib/partyStripe';
import { applyPartyWebhookEvent, getPartySettings } from '@/lib/partyDb';
import { sendPartyOrderEmail } from '@/lib/partyEmail';
import { parseBf7WebhookEvent } from '@/lib/bf7Stripe';
import { applyBf7WebhookEvent } from '@/lib/bf7EntryDb';
import { sendBf7OrderEmail } from '@/lib/bf7Email';
import { handleBf7StreamPurchase } from '@/lib/bf7StreamDb';
import { parseBf7WsWebhookEvent } from '@/lib/bf7WorkshopStripe';
import { applyBf7WsWebhookEvent } from '@/lib/bf7WorkshopDb';
import { buildBf7WsEmail } from '@/lib/bf7Workshop';
import { sendEmail } from '@/lib/email';
import { buildMocchinCardPaidEmail } from '@/lib/mocchinEntry';
import { applyMocchinWebhookEvent } from '@/lib/mocchinEntryDb';
import { markMocchinPlanInvited } from '@/lib/mocchinPlanInvite';
import { parseMocchinWebhookEvent } from '@/lib/mocchinStripe';
import { handleRecitalWebhook } from '@/lib/recitalPayDb';
import { parseBattleWebhookEvent } from '@/lib/battleStripe';
import { applyBattleWebhookEvent, getBattleEvent } from '@/lib/battleDb';
import { sendBattleConfirmEmail } from '@/lib/battleEmail';
import { parseSpWsWebhookEvent } from '@/lib/spWsStripe';
import { applySpWsWebhookEvent, getSpWsEvent } from '@/lib/spWsDb';
import { sendSpWsConfirmEmail } from '@/lib/spWsEmail';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    console.error('[bf6] STRIPE_WEBHOOK_SECRET not set');
    return NextResponse.json({ error: 'not configured' }, { status: 500 });
  }

  const payload = await req.text();
  const sig = req.headers.get('stripe-signature');
  if (!verifyStripeSignature(payload, sig, secret)) {
    return NextResponse.json({ error: 'invalid signature' }, { status: 400 });
  }

  let event: unknown;
  try {
    event = JSON.parse(payload);
  } catch {
    return NextResponse.json({ error: 'invalid payload' }, { status: 400 });
  }
  // BW6 発表会(metadata.recital_event_key＋recital_household_id)。印だけで見分け、ほかの催しより先に振り分ける。
  const recital = await handleRecitalWebhook(event);
  if (recital.handled) return NextResponse.json(recital.httpStatus === 200 ? { received: true, result: recital.result } : { error: 'apply failed' }, { status: recital.httpStatus });
  // BW6 MOCCHINナンバー(metadata.mocchin_entry_id)も同じ相乗り方式。
  const mocchinEv = parseMocchinWebhookEvent(event);
  if (mocchinEv) {
    let r;
    try {
      r = await applyMocchinWebhookEvent(mocchinEv);
    } catch (e) {
      // 500でStripeが自動リトライ(入金の記録は冪等なので再適用は安全)
      console.error('[mocchin] webhook apply failed', e instanceof Error ? e.message : e);
      return NextResponse.json({ error: 'apply failed' }, { status: 500 });
    }
    if (r.status === 'paid') {
      if (r.amountMismatch) console.error('[mocchin] amount mismatch on entry', mocchinEv.entryId, 'stripe:', mocchinEv.amountTotal);
      try {
        const mail = buildMocchinCardPaidEmail({ id: r.entry.id, name: r.entry.name, payToken: r.entry.payToken, step: r.step, remaining: r.remaining, paymentPlan: r.entry.paymentPlan });
        await sendEmail({ to: r.entry.email, subject: mail.subject, text: mail.text });
        // 参加費だけの申込は、この完了メールにレッスン代の払い方の案内を入れたので、案内済みの印を付ける
        if (r.entry.paymentPlan === 'pending' && r.step.step === 0) await markMocchinPlanInvited(r.entry);
      } catch (e) {
        // 入金は反映済み。メールだけ失敗してもリトライさせない
        console.error('[mocchin] mail failed. entry:', mocchinEv.entryId, e instanceof Error ? e.message : e);
      }
    } else if (r.status === 'already_paid') {
      console.error('[mocchin] card payment for already-paid step (refund check). entry:', mocchinEv.entryId, 'step:', mocchinEv.step);
    } else if (r.status === 'entry_not_found' || r.status === 'step_not_found') {
      console.error('[mocchin] webhook target not found.', r.status, 'entry:', mocchinEv.entryId, 'step:', mocchinEv.step);
    }
    return NextResponse.json({ received: true, result: `mocchin_${r.status}` });
  }

  // BF7 HIRO ワークショップ(metadata.bf7_ws_order_id)も同じ相乗り方式。
  const bf7WsEv = parseBf7WsWebhookEvent(event);
  if (bf7WsEv) {
    let r;
    try {
      r = await applyBf7WsWebhookEvent(bf7WsEv);
    } catch (e) {
      // 500でStripeが自動リトライ(冪等なので再適用は安全)
      console.error('[bf7ws] webhook apply failed', e instanceof Error ? e.message : e);
      return NextResponse.json({ error: 'apply failed' }, { status: 500 });
    }
    if (r.status === 'paid') {
      if (r.amountMismatch) console.error('[bf7ws] amount mismatch on order', bf7WsEv.orderId, 'stripe:', bf7WsEv.amountTotal);
      try {
        const o = r.order;
        const mail = buildBf7WsEmail({ id: o.id, name: o.name, first: o.first, second: o.second, amountTotal: o.amountTotal, payMethod: o.payMethod, isMember: o.isMember, paid: true, appliedOn: o.appliedOn });
        await sendEmail({ to: o.email, subject: mail.subject, text: mail.text });
      } catch (e) {
        // 決済は反映済み。メールだけ失敗してもリトライさせない(リトライしても重複扱いで送られない)
        console.error('[bf7ws] mail failed. order:', bf7WsEv.orderId, e instanceof Error ? e.message : e);
      }
    } else if (r.status === 'order_not_found') {
      console.error('[bf7ws] webhook order not found. order:', bf7WsEv.orderId);
    }
    return NextResponse.json({ received: true, result: `bf7ws_${r.status}` });
  }

  // PaymentIntent の通知は、WSの銀行振込のため(2026-11-06)に受け取っている。
  // カード決済の PaymentIntent には印(metadata)が無く、ほかの注文の処理(BF6など)に流すと誤って記録されるので、ここで受領だけ返す
  if (typeof (event as { type?: unknown })?.type === 'string' && String((event as { type: string }).type).startsWith('payment_intent.')) {
    return NextResponse.json({ received: true, result: 'payment_intent_ignored' });
  }

  // 特設ワークショップ(/ws/[slug]・metadata.sp_ws_entry_id)も同じ相乗り方式。バトルと同じ形。
  const spWsEv = parseSpWsWebhookEvent(event);
  if (spWsEv) {
    try {
      const r = await applySpWsWebhookEvent(spWsEv, payload);
      if (r.status === 'paid') {
        if (r.amountMismatch) console.error('[spws] amount mismatch on entry', spWsEv.entryId, 'stripe:', spWsEv.amountTotal);
        const ev = await getSpWsEvent(r.entry.slug);
        if (ev) await sendSpWsConfirmEmail(r.entry, r.editToken, ev);
      } else if (r.status === 'entry_not_found') {
        console.error('[spws] webhook entry not found. entry:', spWsEv.entryId);
      } else if (r.status === 'not_updated' && spWsEv.type === 'checkout.session.completed') {
        console.error('[spws] payment completed for non-pending entry (refund check). entry:', spWsEv.entryId);
      }
      return NextResponse.json({ received: true, result: `spws_${r.status}` });
    } catch (e) {
      // 500でStripeが自動リトライ(冪等なので再適用は安全)
      console.error('[spws] webhook apply failed', e instanceof Error ? e.message : e);
      return NextResponse.json({ error: 'apply failed' }, { status: 500 });
    }
  }

  // 月1回の校内プチバトル(metadata.battle_entry_id)も同じ相乗り方式。
  const battleEv = parseBattleWebhookEvent(event);
  if (battleEv) {
    try {
      const r = await applyBattleWebhookEvent(battleEv, payload);
      if (r.status === 'paid') {
        if (r.amountMismatch) console.error('[battle] amount mismatch on entry', battleEv.entryId, 'stripe:', battleEv.amountTotal);
        const ev = await getBattleEvent(r.entry.eventKey);
        if (ev) await sendBattleConfirmEmail(r.entry, r.editToken, ev);
      } else if (r.status === 'entry_not_found') {
        console.error('[battle] webhook entry not found. entry:', battleEv.entryId);
      } else if (r.status === 'not_updated' && battleEv.type === 'checkout.session.completed') {
        console.error('[battle] payment completed for non-pending entry (refund check). entry:', battleEv.entryId);
      }
      return NextResponse.json({ received: true, result: `battle_${r.status}` });
    } catch (e) {
      // 500でStripeが自動リトライ(冪等なので再適用は安全)
      console.error('[battle] webhook apply failed', e instanceof Error ? e.message : e);
      return NextResponse.json({ error: 'apply failed' }, { status: 500 });
    }
  }

  // BOOMER'S FIGHT!!! vol.7(metadata.bf7_order_id)も同じ相乗り方式。
  // vol.6の判定(metadata.order_id)より前に振り分け、vol.6側で order_not_found を出させない。
  const bf7Ev = parseBf7WebhookEvent(event);
  if (bf7Ev) {
    try {
      const r = await applyBf7WebhookEvent(bf7Ev, payload);
      if (r.status === 'paid') {
        if (r.amountMismatch) console.error('[bf7] amount mismatch on order', bf7Ev.orderId, 'stripe:', bf7Ev.amountTotal);
        await sendBf7OrderEmail(r.order, r.editToken);
        // 配信チケットを含む注文なら視聴キーを発行して送る(冪等: 再送でも増えない)
        await handleBf7StreamPurchase(r.order);
      } else if (r.status === 'order_not_found') {
        console.error('[bf7] webhook order not found. order:', bf7Ev.orderId);
      }
      return NextResponse.json({ received: true, result: `bf7_${r.status}` });
    } catch (e) {
      // 500でStripeが自動リトライ(冪等なので再適用は安全)
      console.error('[bf7] webhook apply failed', e instanceof Error ? e.message : e);
      return NextResponse.json({ error: 'apply failed' }, { status: 500 });
    }
  }

  // パーティー申込(クリパ2026〜・metadata.party_order_id)も同じ相乗り方式。
  // BF6の判定(metadata.order_id)より前に振り分け、BF6側で order_not_found を出させない。
  const partyEv = parsePartyWebhookEvent(event);
  if (partyEv) {
    try {
      const r = await applyPartyWebhookEvent(partyEv, payload);
      if (r.status === 'paid') {
        if (r.amountMismatch) {
          console.error('[party] amount mismatch on order', partyEv.orderId, 'stripe:', partyEv.amountTotal);
        }
        if (r.overCap) console.error('[party] paid after hold expired and team cap reached. order:', partyEv.orderId);
        await sendPartyOrderEmail(r.order, r.token, await getPartySettings(r.order.eventKey));
      } else if (r.status === 'order_not_found') {
        console.error('[party] webhook order not found. order:', partyEv.orderId);
      } else if (r.status === 'not_updated' && partyEv.type === 'checkout.session.completed') {
        console.error('[party] payment completed for non-pending order (refund check). order:', partyEv.orderId);
      }
      return NextResponse.json({ received: true, result: `party_${r.status}` });
    } catch (e) {
      // 500でStripeが自動リトライ(冪等なので再適用は安全)
      console.error('[party] webhook apply failed', e instanceof Error ? e.message : e);
      return NextResponse.json({ error: 'apply failed' }, { status: 500 });
    }
  }

  // Tシャツ物販(metadata.tshirt_order_id)のイベントは同一Stripeアカウントのためここに届く。
  // kioskと同じ相乗り方式(専用エンドポイントの追加登録を不要にする)。
  const tshirtEv = parseTshirtWebhookEvent(event);
  if (tshirtEv) {
    if (tshirtEv.type !== 'checkout.session.completed') {
      return NextResponse.json({ received: true, result: 'tshirt_ignored' });
    }
    try {
      const r = await applyTshirtPaidWebhook(tshirtEv);
      if (r.status === 'paid') {
        await sendTshirtOrderEmail(r.order, r.editToken, 'paid');
      }
      if (r.status === 'paid' && r.amountMismatch) {
        console.error('[tshirt] amount mismatch on order', tshirtEv.orderId, 'stripe:', tshirtEv.amountTotal);
      }
      if (r.status === 'order_not_found') {
        console.error('[tshirt] webhook order not found. session:', tshirtEv.sessionId);
      }
      return NextResponse.json({ received: true, result: `tshirt_${r.status}` });
    } catch (e) {
      // 500でStripeが自動リトライ(冪等なので再適用は安全)
      console.error('[tshirt] webhook apply failed', e instanceof Error ? e.message : e);
      return NextResponse.json({ error: 'apply failed' }, { status: 500 });
    }
  }

  const ev = parseBf6WebhookEvent(event);
  if (!ev) return NextResponse.json({ error: 'invalid event' }, { status: 400 });

  // 無人物販kiosk(/api/kiosk/stripe-webhook)宛のイベントは同一Stripeアカウントのため
  // ここにも届く。BF6の注文ではないので order_not_found のログを出さず受領だけ返す。
  if (parseKioskWebhookEvent(event)?.orderId != null) {
    return NextResponse.json({ received: true, result: 'not_bf6' });
  }

  try {
    const result = await applyBf6WebhookEvent(ev, payload);
    if (result.status === 'paid') {
      if (result.amountMismatch) {
        // 金額ズレはスタッフ突合ビューで検知するが、ログにも残す(PIIなし)
        console.error('[bf6] amount mismatch on order', result.order.orderId, 'stripe:', ev.amountTotal);
      }
      await sendBf6OrderEmail(result.order, result.editToken);
      // 配信チケットを含む注文なら視聴キーを発行して別メールで送付(冪等)
      await handleBf6StreamPurchase(result.order);
    } else if (result.status === 'order_not_found') {
      console.error('[bf6] webhook order not found. session:', ev.sessionId);
    }
    return NextResponse.json({ received: true, result: result.status });
  } catch (e) {
    // 500を返すとStripeが自動リトライする(冪等なので再適用は安全)
    console.error('[bf6] webhook apply failed', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'apply failed' }, { status: 500 });
  }
}
