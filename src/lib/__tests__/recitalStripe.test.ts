// BW6 発表会（段階1）の recitalStripe.ts（カードの決済の画面の作る・聞く・切る・鍵の選び方）の試験（純。Task 21）。
// 本物の Stripe は呼ばない（fetch は vi.stubGlobal で差しかえる）。鍵は試しの文字だけ。
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  buildRecitalCheckoutParams,
  createRecitalCheckout,
  expireRecitalCheckout,
  parseRecitalChargeEvent,
  parseRecitalWebhookEvent,
  retrieveRecitalCheckout,
  stripeKeyFor,
  stripeModeForSession,
} from '../recitalStripe';

const base = { eventKey: 't-pay', householdId: 12, checkoutId: 34, amount: 26500, email: 'family@example.invalid', refCode: '1007', successUrl: 'https://event.boom-sendai.com/bw6/my?t=aa&paid=1', cancelUrl: 'https://event.boom-sendai.com/bw6/my?t=aa', expiresAt: 1765800000 };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function jsonRes(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

describe('buildRecitalCheckoutParams', () => {
  it('params：金額はサーバの額・カードだけ・30分・印は session と payment_intent_data の両方', () => {
    const p = buildRecitalCheckoutParams(base);
    expect(p.get('mode')).toBe('payment');
    expect(p.get('payment_method_types[0]')).toBe('card');
    expect(p.get('payment_method_types[1]')).toBeNull();
    expect(p.get('line_items[0][price_data][currency]')).toBe('jpy');
    expect(p.get('line_items[0][price_data][unit_amount]')).toBe('26500');
    expect(p.get('line_items[0][quantity]')).toBe('1');
    expect(p.get('line_items[0][price_data][product_data][name]')).toBe('BW6 出演料（整理番号 1007）');
    expect(p.get('expires_at')).toBe('1765800000');
    for (const pre of ['metadata', 'payment_intent_data[metadata]']) {
      expect(p.get(`${pre}[recital_event_key]`)).toBe('t-pay');
      expect(p.get(`${pre}[recital_household_id]`)).toBe('12');
      expect(p.get(`${pre}[recital_checkout_id]`)).toBe('34');
    }
    expect(p.get('client_reference_id')).toBe('recital-12-34');
    expect(p.get('customer_email')).toBe('family@example.invalid');
    expect(p.get('success_url')).toBe(base.successUrl);
    expect(p.get('cancel_url')).toBe(base.cancelUrl);
  });
  it('顧客を作らない', () => {
    const p = buildRecitalCheckoutParams(base);
    expect(p.has('customer')).toBe(false);
    expect(p.has('customer_creation')).toBe(false);
  });
  it('メールが無い世帯は customer_email を付けない', () => {
    expect(buildRecitalCheckoutParams({ ...base, email: null }).has('customer_email')).toBe(false);
  });
});

describe('stripeKeyFor', () => {
  it('stripeKeyFor：test は試しの鍵だけ・本番の鍵へ落ちない', () => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_x'); vi.stubEnv('STRIPE_TEST_SECRET_KEY', 'sk_test_y');
    expect(stripeKeyFor('test')).toBe('sk_test_y');
    expect(stripeKeyFor('live')).toBe('sk_live_x');
    vi.stubEnv('STRIPE_TEST_SECRET_KEY', '');
    expect(() => stripeKeyFor('test')).toThrow();
    vi.stubEnv('STRIPE_TEST_SECRET_KEY', 'sk_live_wrong');
    expect(() => stripeKeyFor('test')).toThrow();   // 試しの欄に本番の鍵が入っていたら使わない
  });
  it('live の鍵が空なら throw（文：カード決済は、準備中です）', () => {
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    expect(() => stripeKeyFor('live')).toThrow('カード決済は、準備中です');
  });
});

describe('stripeModeForSession', () => {
  it('番号の頭で試しか本番かを決める。分からなければ null', () => {
    expect(stripeModeForSession('cs_test_a1')).toBe('test');
    expect(stripeModeForSession('cs_live_a1')).toBe('live');
    expect(stripeModeForSession('cs_x')).toBeNull();
    expect(stripeModeForSession('')).toBeNull();
  });
});

describe('Stripe に聞く・切る・作る', () => {
  it('retrieve：聞けなかったら throw・開いていれば url を返す', async () => {
    vi.stubEnv('STRIPE_TEST_SECRET_KEY', 'sk_test_y');
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes(500, { error: { code: 'api_error' } })));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(retrieveRecitalCheckout('test', 'cs_1')).rejects.toThrow();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network'); }));
    await expect(retrieveRecitalCheckout('test', 'cs_1')).rejects.toThrow();
    const f = vi.fn(async () => jsonRes(200, { status: 'open', payment_status: 'unpaid', url: 'https://checkout.stripe.com/c/pay/cs_1', payment_intent: null, amount_total: 26500 }));
    vi.stubGlobal('fetch', f);
    expect(await retrieveRecitalCheckout('test', 'cs_1')).toEqual({
      status: 'open', payment_status: 'unpaid', payment_intent: null, amount_total: 26500, url: 'https://checkout.stripe.com/c/pay/cs_1',
    });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.stripe.com/v1/checkout/sessions/cs_1');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk_test_y');
    expect(init.signal).toBeInstanceOf(AbortSignal);   // 時間切れ（段階2 Task 5）
  });
  it('expire：失敗しても throw せず false', async () => {
    vi.stubEnv('STRIPE_TEST_SECRET_KEY', 'sk_test_y');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network'); }));
    expect(await expireRecitalCheckout('test', 'cs_1')).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes(400, {})));
    expect(await expireRecitalCheckout('test', 'cs_1')).toBe(false);
    const f = vi.fn(async () => jsonRes(200, {}));
    vi.stubGlobal('fetch', f);
    expect(await expireRecitalCheckout('test', 'cs_1')).toBe(true);
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe('https://api.stripe.com/v1/checkout/sessions/cs_1/expire');
    vi.stubEnv('STRIPE_TEST_SECRET_KEY', '');
    expect(await expireRecitalCheckout('test', 'cs_1')).toBe(false);   // 鍵が無くても throw しない
  });
  it('create：鍵は mode で選ぶ', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_x'); vi.stubEnv('STRIPE_TEST_SECRET_KEY', 'sk_test_y');
    const f = vi.fn(async () => jsonRes(200, { id: 'cs_new', url: 'https://checkout.stripe.com/c/pay/cs_new' }));
    vi.stubGlobal('fetch', f);
    const params = buildRecitalCheckoutParams(base);
    expect(await createRecitalCheckout('test', params)).toEqual({ id: 'cs_new', url: 'https://checkout.stripe.com/c/pay/cs_new' });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.stripe.com/v1/checkout/sessions');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk_test_y');
    expect(init.body).toBe(params.toString());
    await createRecitalCheckout('live', params);
    expect(((f.mock.calls[1] as unknown as [string, RequestInit])[1].headers as Record<string, string>).Authorization).toBe('Bearer sk_live_x');
  });
  it('create：作れなかったら throw（Stripe のエラーはログだけ）', async () => {
    vi.stubEnv('STRIPE_TEST_SECRET_KEY', 'sk_test_y');
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes(400, { error: { code: 'parameter_invalid', message: 'x', param: 'customer_email', type: 'invalid_request_error' } })));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(createRecitalCheckout('test', buildRecitalCheckoutParams(base))).rejects.toThrow('決済ページの作成に失敗しました。時間をおいてお試しください');
    expect(err).toHaveBeenCalled();
    // Stripe の message（メールが入ることがある）はログに出さない
    expect(JSON.stringify(err.mock.calls)).not.toContain('"x"');
    expect(err.mock.calls[0]).toContain('parameter_invalid');
  });
});

// ---------- Task 22：Stripe の知らせを読む ----------

describe('parseRecitalWebhookEvent', () => {
  const session = (meta: Record<string, string>, over = {}) => ({ id: 'evt_1', type: 'checkout.session.completed', livemode: false,
    data: { object: { id: 'cs_test_1', payment_intent: 'pi_1', amount_total: 26500, payment_status: 'paid', metadata: meta, ...over } } });
  const meta = { recital_event_key: 't-pay', recital_household_id: '12', recital_checkout_id: '34' };

  it('発表会の印がある完了の知らせを読む', () => {
    expect(parseRecitalWebhookEvent(session(meta))).toEqual({ eventId: 'evt_1', type: 'checkout.session.completed', livemode: false, eventKey: 't-pay', householdId: 12, checkoutId: 34, sessionId: 'cs_test_1', piId: 'pi_1', amountTotal: 26500, paymentStatus: 'paid' });
  });
  it('発表会でない知らせは null（MOCCHIN の印・印なし）', () => {
    expect(parseRecitalWebhookEvent(session({ mocchin_entry_id: '5', mocchin_step: '0' }))).toBeNull();
    expect(parseRecitalWebhookEvent(session({}))).toBeNull();
    expect(parseRecitalWebhookEvent({ id: 'evt_x' })).toBeNull();
  });
  it('世帯の番号が数でなければ null', () => {
    expect(parseRecitalWebhookEvent(session({ ...meta, recital_household_id: '12a' }))).toBeNull();
  });
  it('payment_intent の知らせ（印は payment_intent_data から）も発表会の分として読む', () => {
    const ev = { id: 'evt_2', type: 'payment_intent.succeeded', livemode: true, data: { object: { id: 'pi_1', object: 'payment_intent', metadata: meta } } };
    expect(parseRecitalWebhookEvent(ev)).toMatchObject({ type: 'payment_intent.succeeded', livemode: true, sessionId: null, piId: 'pi_1', householdId: 12 });
  });
  // ---- ここから下は計画の試験のあとに足した分 ----
  it('charge.* は piId に object.payment_intent・checkout の番号が数でなければ null・payment_intent が展開されていても番号だけ', () => {
    const ch = { id: 'evt_3', type: 'charge.refunded', livemode: false, data: { object: { id: 'ch_1', object: 'charge', payment_intent: 'pi_9', metadata: { ...meta, recital_checkout_id: 'x' } } } };
    expect(parseRecitalWebhookEvent(ch)).toMatchObject({ type: 'charge.refunded', sessionId: null, piId: 'pi_9', checkoutId: null, amountTotal: null });
    expect(parseRecitalWebhookEvent(session(meta, { payment_intent: { id: 'pi_x' } }))).toMatchObject({ piId: 'pi_x' });
    expect(parseRecitalWebhookEvent(session({ ...meta, recital_event_key: '' }))).toBeNull();
  });
});

// 段階2 Task 6：印の無い charge.* を読む（Dispute の data.object には payment_intent と amount＝異議の額が入る。docs.stripe.com/api/disputes/object で確かめた）
describe('parseRecitalChargeEvent', () => {
  const dispute = (over: Record<string, unknown> = {}, type = 'charge.dispute.funds_withdrawn') => ({ id: 'evt_dp1', type, livemode: false,
    data: { object: { id: 'du_1', object: 'dispute', charge: 'ch_1', payment_intent: 'pi_1', amount: 26500, metadata: {}, ...over } } });

  it('charge.dispute.funds_withdrawn の知らせから pi と額を読む・印が無くても読む', () => {
    expect(parseRecitalChargeEvent(dispute())).toEqual({ eventId: 'evt_dp1', type: 'charge.dispute.funds_withdrawn', livemode: false, piId: 'pi_1', amount: 26500 });
    expect(parseRecitalChargeEvent({ ...dispute({ payment_intent: { id: 'pi_2' }, amount: 1000 }, 'charge.dispute.funds_reinstated'), livemode: true }))
      .toEqual({ eventId: 'evt_dp1', type: 'charge.dispute.funds_reinstated', livemode: true, piId: 'pi_2', amount: 1000 });
    // charge.refunded の data.object は Charge（payment_intent を持つ）
    const refunded = { id: 'evt_rf', type: 'charge.refunded', livemode: false, data: { object: { id: 'ch_1', object: 'charge', payment_intent: 'pi_3', amount: 26500 } } };
    expect(parseRecitalChargeEvent(refunded)).toMatchObject({ type: 'charge.refunded', piId: 'pi_3' });
    expect(parseRecitalChargeEvent(dispute({ amount: undefined }))).toMatchObject({ piId: 'pi_1', amount: null });
  });
  it('charge. で始まらない・payment_intent が無い → null', () => {
    expect(parseRecitalChargeEvent(dispute({}, 'payment_intent.succeeded'))).toBeNull();
    expect(parseRecitalChargeEvent(dispute({ payment_intent: null }))).toBeNull();
    expect(parseRecitalChargeEvent(dispute({ payment_intent: '' }))).toBeNull();
    expect(parseRecitalChargeEvent({ id: 'evt_x', type: 'charge.dispute.created' })).toBeNull();
    expect(parseRecitalChargeEvent({ type: 'charge.dispute.created', data: { object: { payment_intent: 'pi_1' } } })).toBeNull();
    expect(parseRecitalChargeEvent(null)).toBeNull();
  });
});
