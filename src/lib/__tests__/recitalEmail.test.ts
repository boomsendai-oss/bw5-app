// BW6 発表会（段階1）のメールの文面（純）と sendEmailNoBcc の試験。Task 10。
// 見本の値は設計書 04 4-2・07 7-8・決まりの紙 2-24 のまま（整理番号 4827 は検査に合わない見本の番号）。
import { describe, it, expect, vi } from 'vitest';
import { buildInstructorMail, buildRecitalMail, type RecitalMailData } from '../recitalEmail';

const D: RecitalMailData = {
  contactName: 'ヤマダ ハナコ',
  refCode: '4827',
  myUrl: 'https://event.boom-sendai.com/bw6/my?t=' + 'a'.repeat(48),
  eventLine: 'BW6（2027年4月11日（日）・若林区文化センター）',
  people: [{ name: 'ヤマダ タロウ', inWorks: ['作品A（W01）', '作品B（W02）'], maybeWorks: [] }],
  chargeLines: [
    { label: '本体', amount: 16000 },
    { label: 'Tシャツ', amount: 3000 },
    { label: '協力チケット3枚', amount: 7500 },
    { label: '2作品目', amount: 6000 },
  ],
  m: { total: 32500, paid: 0, remaining: 32500, overpaid: 0 },
  hasMaybe: false,
  zeroComplete: false,
  payDue: '2月10日（水）',
  payDueLong: '2027年2月10日（水）',
  payNotice: 'open',
  payOpenLabel: '12月15日（火）',
  changeCloseLabel: '1月31日（日）23:59',
  mypageItems: 'お支払い、インスタ',
  nextContact: '2月ごろ',
  guide: { amount: 32500, bankText: 'TEST-BANK-TEXT', nameLine: '4827 ヤマダ ハナコ', restLine: null },
};
const CH: NonNullable<RecitalMailData['change']> = {
  lines: ['ヤマダ タロウ「作品B（W02）」を足しました'], totalBefore: 26500, totalAfter: 32500, kind: 'unpaid', afterFeb1: false, refundAmount: 0,
};

describe('buildRecitalMail', () => {
  it('件名9つが決まりの紙 6-3 と 04 4-2 のまま', () => {
    const s = (k: Parameters<typeof buildRecitalMail>[0], over: Partial<RecitalMailData> = {}) => buildRecitalMail(k, { ...D, ...over }).subject;
    expect(s('receipt')).toBe('【BOOM】BW6 お申し込みを受け付けました（仮受付）（整理番号 4827）');
    expect(s('resend_url')).toBe('【BOOM】BW6 マイページのご案内');
    expect(s('change', { change: CH })).toBe('【BOOM】BW6 お申し込みの中身が変わりました（整理番号 4827）');
    expect(s('bank_guide')).toBe('【BOOM】BW6 お振込みのご案内（整理番号 4827）');
    expect(s('complete', { via: 'card' })).toBe('【BOOM】BW6 お申し込みが完了しました（整理番号 4827）');
    expect(s('complete', { via: 'bank' })).toBe('【BOOM】BW6 ご入金を確認しました（お申し込み完了・整理番号 4827）');
    expect(s('extra_complete', { via: 'card' })).toBe('【BOOM】BW6 追加分のお支払いを受け付けました（整理番号 4827）');
    expect(s('extra_complete', { via: 'bank' })).toBe('【BOOM】BW6 ご入金を確認しました（追加分・整理番号 4827）');
    expect(s('remaining', { via: 'bank', m: { total: 32500, paid: 26500, remaining: 6000, overpaid: 0 } })).toBe('【BOOM】BW6 ご入金を確認しました（あと 6,000円です）');
  });

  it('合計0円で「出る」がある控えは、申込完了の件名で「お支払いはありません」・「■ お支払い」を出さない', () => {
    const z = buildRecitalMail('complete', { ...D, zeroComplete: true, chargeLines: [], m: { total: 0, paid: 0, remaining: 0, overpaid: 0 } });
    expect(z.subject).toBe('【BOOM】BW6 お申し込みが完了しました（整理番号 4827）'); // via が無い0円の完了はカード・現金と同じ件名
    expect(z.text).toContain('お支払いはありません');
    expect(z.text).not.toContain('■ お支払い');
  });

  it('振込先を書くのは bank_guide だけ（控え・変更の控え・完了には出ない）', () => {
    for (const k of ['receipt', 'change', 'complete', 'extra_complete', 'remaining', 'resend_url'] as const)
      expect(buildRecitalMail(k, { ...D, change: CH, via: 'bank' }).text).not.toContain('TEST-BANK-TEXT');
    const g = buildRecitalMail('bank_guide', D).text;
    expect(g).toContain('TEST-BANK-TEXT');
    expect(g).toContain('4827 ヤマダ ハナコ');
    expect(g).toContain('お振込み金額　32,500円（ちょうどの金額でお願いします）');
    expect(g).toContain('作品を足したときは、新しい金額のメールをお送りします。前のメールの金額は、古くなります。');
    expect(g).not.toContain('［コピーする］');
  });

  it('ご案内のメールにも、振込先の下に画面と同じ固定の ※ の1行（bank_text には入れない。D5 2-24）', () => {
    const lines = buildRecitalMail('bank_guide', D).text.split('\n');
    const i = lines.findIndex((l) => l.includes('TEST-BANK-TEXT'));
    expect(i).toBeGreaterThan(-1);
    expect(lines[i + 1]).toBe('　※ BOOM は個人の事業のため、受取人名に代表の氏名が出ます。');
    expect(D.guide!.bankText).not.toContain('※');
    for (const k of ['receipt', 'change', 'complete', 'extra_complete', 'remaining', 'resend_url'] as const)
      expect(buildRecitalMail(k, { ...D, change: CH, via: 'bank' }).text).not.toContain('受取人名に代表の氏名');
  });

  it('控えの金額と内わけは請求の行から（直書きしない）', () => {
    const t = buildRecitalMail('receipt', D).text;
    expect(t).toContain('■ 金額　32,500円');
    expect(t).toContain('2作品目');
    expect(t).toContain('6,000円');
  });

  it('払うがまだ開いていない控え：pay_open_at より前は「お支払いは、12月15日（火）から、マイページでできます。」、過ぎて pay_ok_at が空は「お支払いは、準備ができしだい、マイページでできます。」', () => {
    expect(buildRecitalMail('receipt', { ...D, payNotice: 'before', payOpenLabel: '12月15日（火）' }).text).toContain('お支払いは、12月15日（火）から、マイページでできます。');
    expect(buildRecitalMail('receipt', { ...D, payNotice: 'preparing' }).text).toContain('お支払いは、準備ができしだい、マイページでできます。');
    const open = buildRecitalMail('receipt', D).text;
    expect(open).not.toContain('準備ができしだい');
    expect(open).not.toContain('12月15日（火）から');
  });

  it('迷っている作品だけの控えは「0円（迷っている作品は、金額に入っていません）」', () => {
    const t = buildRecitalMail('receipt', {
      ...D, hasMaybe: true, chargeLines: [], m: { total: 0, paid: 0, remaining: 0, overpaid: 0 },
      people: [{ name: 'ヤマダ タロウ', inWorks: [], maybeWorks: ['作品C（W03）'] }],
    }).text;
    expect(t).toContain('■ 金額　0円（迷っている作品は、金額に入っていません）');
    expect(t).toContain('作品C（W03）');
  });

  it('年末年始の1行は restLine があるときだけ', () => {
    const g = (restLine: string | null) => buildRecitalMail('bank_guide', { ...D, guide: { ...D.guide!, restLine } }).text;
    expect(g('年末年始（12月30日〜1月3日）の確認は、1月4日からです。')).toContain('年末年始（12月30日〜1月3日）の確認は、1月4日からです。');
    expect(g(null)).not.toContain('年末年始');
  });

  it('どのメールも終わりに「このメールに心当たりがないときは、そのままにしてください。」', () => {
    const P = { amount: 32500, dateLabel: '12月21日' };
    for (const k of ['receipt', 'change', 'complete', 'extra_complete', 'remaining', 'resend_url', 'bank_guide'] as const)
      expect(
        buildRecitalMail(k, { ...D, change: CH, via: 'bank', paid: P, paidTotal: 32500 }).text.trimEnd().endsWith('このメールに心当たりがないときは、そのままにしてください。'),
      ).toBe(true);
  });

  it('振込の完了は1行目「12月21日のお振込み 32,500円を確認しました。」、払い方「銀行振込」', () => {
    const t = buildRecitalMail('complete', {
      ...D, via: 'bank', paid: { amount: 32500, dateLabel: '12月21日' }, paidTotal: 32500, m: { total: 32500, paid: 32500, remaining: 0, overpaid: 0 },
    }).text;
    const body = t.split('\n').filter((l) => l.trim() && !l.endsWith('様') && !l.startsWith('こんにちは'));
    expect(body[0]).toBe('12月21日のお振込み 32,500円を確認しました。');
    expect(t).toContain('銀行振込');
    expect(t).not.toContain('カード');
  });

  it('宛名は「（名前）様」（空白を入れない）', () => {
    for (const k of ['receipt', 'change', 'complete', 'extra_complete', 'remaining', 'bank_guide'] as const)
      expect(buildRecitalMail(k, { ...D, change: CH }).text.startsWith('ヤマダ ハナコ様\n')).toBe(true);
  });

  it('申込完了のマイページの行に「お支払い」を出さない（まだ出ている物だけ・K221）', () => {
    const paidM = { total: 32500, paid: 32500, remaining: 0, overpaid: 0 };
    const c = buildRecitalMail('complete', { ...D, via: 'card', m: paidM, paid: { amount: 32500, dateLabel: '12月21日' }, paidTotal: 32500 }).text;
    expect(c).toContain('■ マイページ（インスタはこちら）');
    expect(c).not.toContain('■ マイページ（お支払い');
    const z = buildRecitalMail('complete', { ...D, zeroComplete: true, chargeLines: [], m: { total: 0, paid: 0, remaining: 0, overpaid: 0 } }).text;
    expect(z).toContain('■ マイページ（インスタはこちら）');
    expect(z).not.toContain('■ マイページ（お支払い');
    // 受付の控えは「お支払い」をそのまま出す
    expect(buildRecitalMail('receipt', D).text).toContain('■ マイページ（お支払い、インスタはこちら）');
  });

  it('世帯をまとめた時の変更の控えは「1つにまとめて」とまとめ先の整理番号を出す', () => {
    const t = buildRecitalMail('change', { ...D, change: { ...CH, merged: { intoRefCode: '5724' } } }).text;
    expect(t).toContain('5724');
    expect(t).toContain('1つにまとめて');
  });
});

// ---------- 段階2 Task 17：催促の4つの文（件名と本文は設計書 7-8 の行のまま。頭と終わりは 7-6 の形） ----------
describe('buildRecitalMail（催促・まだ確認できていません）', () => {
  const HEAD = ['ヤマダ ハナコ様', '', 'こんにちは、BOOMダンススクールです。'];
  const FOOT = ['', 'こまったときは、公式LINEでお知らせください。', 'BOOMダンススクール', '', 'このメールに心当たりがないときは、そのままにしてください。'];
  const PAID_SKIP = 'もうお済みでしたら、このメールはそのままにしてください。';
  const PAY_HOW = '■ 払い方　マイページの「払う」から、カードか銀行振込でお支払いいただけます。';
  const body = (lines: string[]) => [...HEAD, ...lines, ...FOOT].join('\n') + '\n';
  const R = { ...D, m: { total: 32500, paid: 0, remaining: 26500, overpaid: 0 } };

  it('pay_guide：件名・本文が設計書 4313〜4334行のとおり（迷っている作品のある世帯は1行足す）', () => {
    const g = buildRecitalMail('pay_guide', R);
    expect(g.subject).toBe('【BOOM】BW6 お支払いのご案内（2月10日（水）まで）');
    const main = [
      'BW6 の出演料のお支払いのご案内です。',
      '期限は 2月10日（水）ですが、今からでもお支払いいただけます。',
      '',
      '■ 整理番号　4827',
      '■ 金額　26,500円',
      PAY_HOW,
      `　${D.myUrl}`,
    ];
    expect(g.text).toBe(body([...main, '', PAID_SKIP]));
    const m = buildRecitalMail('pay_guide', { ...R, hasMaybe: true });
    expect(m.text).toBe(body([...main, '　迷っている作品がある方は、決まってからで大丈夫です。', '', PAID_SKIP]));
  });

  it('pay_remind：回1・回3（今日）・追加分だけ・期限が pay_due_override の日', () => {
    const top = (first: string, due: string, amount = '26,500円') => [
      first, due, '', '■ 整理番号　4827', `■ 金額　${amount}`, PAY_HOW, `　${D.myUrl}`, '', PAID_SKIP,
    ];
    const r1 = buildRecitalMail('pay_remind', { ...R, remind: { round: 1, extraOnly: false, dueToday: false } });
    expect(r1.subject).toBe('【BOOM】BW6 出演料のお支払いについて（整理番号 4827）');
    expect(r1.text).toBe(body(top('BW6 の出演料のお支払いが、まだ確認できていません。', '期限は 2月10日（水）です。')));
    const r3 = buildRecitalMail('pay_remind', { ...R, remind: { round: 3, extraOnly: false, dueToday: true } });
    expect(r3.text).toBe(body(top('BW6 の出演料のお支払いが、まだ確認できていません。', '期限は、今日 2月10日（水）です。')));
    const ex = buildRecitalMail('pay_remind', { ...R, m: { total: 32500, paid: 26500, remaining: 6000, overpaid: 0 }, remind: { round: 2, extraOnly: true, dueToday: false } });
    expect(ex.text).toBe(body(top('BW6 の追加分（6,000円）のお支払いが、まだ確認できていません。今のお申し込みは、そのままです。', '期限は 2月10日（水）です。', '6,000円')));
    // 世帯ごとの期限（pay_due_override）は data の payDue に入ってくる（buildMailData が作る）
    const ov = buildRecitalMail('pay_remind', { ...R, payDue: '2月20日（土）', remind: { round: 1, extraOnly: false, dueToday: false } });
    expect(ov.text).toContain('期限は 2月20日（土）です。');
    // MOCCHIN の1行は「■ 金額」の下
    const mo = buildRecitalMail('pay_remind', { ...R, mocchinLine: true, remind: { round: 1, extraOnly: false, dueToday: false } }).text;
    expect(mo).toContain('■ 金額　26,500円\n　MOCCHIN のレッスン代とは、別のお支払いです。\n■ 払い方');
  });

  it('pay_request：見送りになった作品の1行', () => {
    const main = (passed: string[]) => [
      'BW6 のお申し込みの受付は、1月31日（日）で終わりました。',
      'お支払いは、2月10日（水）までにお願いします。',
      '',
      '■ 整理番号　4827',
      '■ 出る人と作品',
      '　ヤマダ タロウ：作品A（W01）、作品B（W02）',
      ...passed,
      '■ 金額　26,500円',
      PAY_HOW,
      `　${D.myUrl}`,
      '　お支払いのあとは、お返しできません。スクールの都合で作品がなくなったときは、その分をお返しします。',
      '',
      PAID_SKIP,
    ];
    const p = buildRecitalMail('pay_request', R);
    expect(p.subject).toBe('【BOOM】BW6 お支払いのお願い（2月10日（水）まで）');
    expect(p.text).toBe(body(main([])));
    const q = buildRecitalMail('pay_request', { ...R, passedWorks: ['作品C（W03）'] });
    expect(q.text).toBe(body(main(['　作品C（W03）は、決まらなかったので、入っていません。'])));
  });

  it('bank_unconfirmed：件名に整理番号が入らない・印の日と金額', () => {
    const u = buildRecitalMail('bank_unconfirmed', { ...R, told: { dateLabel: '2月5日', amount: 26500, receivedLabel: '2月5日' } });
    expect(u.subject).toBe('【BOOM】BW6 お振込みを、まだ確認できていません');
    expect(u.text).toBe(body([
      '2月5日に、「振り込みました」とご連絡をいただきました。',
      '（お振込みの日 2月5日・金額 26,500円）',
      'まだ、こちらで確認できていません。お手数をおかけします。',
      '',
      '■ 整理番号　4827',
      '■ 2つ、確かめてください',
      '　・お振込み先（マイページの「お振込みのご案内」に出ています）',
      '　・お振込みの日',
      '■ お手元の控え（振込が済んだ画面や、明細）を、公式LINEで送ってください。こちらで確かめます。',
      '■ カードで払い直さないでください。二重のお支払いになります。',
      '■ マイページ',
      `　${D.myUrl}`,
    ]));
    expect(u.text).not.toContain(PAID_SKIP);
  });

  it('どの文にも振込先（bankText）が入らない', () => {
    const x = { ...R, told: { dateLabel: '2月5日', amount: 26500, receivedLabel: '2月5日' }, remind: { round: 1 as const, extraOnly: false, dueToday: false } };
    for (const k of ['pay_guide', 'pay_request', 'pay_remind', 'bank_unconfirmed'] as const) {
      expect(buildRecitalMail(k, x).text).not.toContain('TEST-BANK-TEXT');
    }
  });
});

describe('sendEmailNoBcc', () => {
  it('sendEmailNoBcc は鍵が無いと投げる', async () => {
    delete process.env.GMAIL_APP_PASSWORD;
    vi.resetModules();
    const { sendEmailNoBcc } = await import('../email');
    await expect(sendEmailNoBcc({ to: 'a@example.com', subject: 's', text: 't' })).rejects.toThrow('mail_not_configured');
  });
});

// ---------- 段階2 Task 19：迷っている作品の知らせ（設計書 4336〜4358行） ----------
describe('maybe_notice', () => {
  it('maybe_notice の文：件名に整理番号・迷っている作品の行（設計書 4336〜4358行の全文）', () => {
    const r = buildRecitalMail('maybe_notice', {
      ...D,
      contactName: 'ヤマダ ハナコ',
      people: [{ name: 'ヤマダ タロウ', inWorks: ['作品A（W01）'], maybeWorks: ['作品B（W02）'] }],
      hasMaybe: true,
      maybeList: ['ヤマダ タロウ：作品B（W02）', 'ヤマダ ジロウ：作品C（W03）、作品D（W04）'],
      passedOnLabel: '2月1日（月）',
    });
    expect(r.subject).toBe('【BOOM】BW6 迷っている作品があります（整理番号 4827）');
    expect(r.text).toBe([
      'ヤマダ ハナコ様',
      '',
      'こんにちは、BOOMダンススクールです。',
      'BW6 のお申し込みに、「まだ迷っている」作品があります。',
      '出るかどうか、1月31日（日）までに、マイページで決めてください。',
      'お支払いは、決まってからで大丈夫です。',
      '',
      '■ 整理番号　4827',
      '■ 迷っている作品',
      '　ヤマダ タロウ：作品B（W02）',
      '　ヤマダ ジロウ：作品C（W03）、作品D（W04）',
      '■ マイページ',
      `　${D.myUrl}`,
      '',
      '決めないまま 2月1日（月）になると、その作品には出ない扱いになります。',
      '',
      'こまったときは、公式LINEでお知らせください。',
      'BOOMダンススクール',
      '',
      'このメールに心当たりがないときは、そのままにしてください。',
      '',
    ].join('\n'));
  });
});

// ---------- 段階2 Task 24：イントラ宛の2つ（文は仮。12/8 に TARO が見る） ----------
describe('buildInstructorMail', () => {
  const URL = 'https://event.boom-sendai.com/bw6/i?t=' + 'b'.repeat(48);
  it('instructor_weekly：作品ごとの人数と増減・期限が近い頼みごとの行は「くわしくは」の前', () => {
    const m = buildInstructorMail('instructor_weekly', {
      name: '試験先生', url: URL,
      works: [{ label: 'はじまり（W01）', inCount: 5, inDelta: 2, maybeCount: 1 }, { label: '円をえがく（W03）', inCount: 3, inDelta: -1, maybeCount: 0 }, { label: '三つめ（W05）', inCount: 0, inDelta: 0, maybeCount: 0 }],
      asks: [{ title: '自分のTシャツのサイズ', dueLabel: '1月31日（日）' }],
    });
    expect(m.subject).toBe('【BOOM】BW6 今週の人数');
    expect(m.text).toBe([
      '試験先生さん　おつかれさまです。',
      'はじまり（W01）　出る 5人（先週から +2）／迷っている 1人',
      '円をえがく（W03）　出る 3人（先週から -1）／迷っている 0人',
      '三つめ（W05）　出る 0人（先週から ±0）／迷っている 0人',
      '自分のTシャツのサイズ（1月31日（日）まで）',
      'くわしくは、いつものページで。',
      URL,
    ].join('\n') + '\n');
  });
  it('instructor_due：締切が近いお願いの一覧', () => {
    const m = buildInstructorMail('instructor_due', { name: '試験先生', url: URL, works: [], asks: [{ title: '自分のTシャツのサイズ', dueLabel: '1月31日（日）' }] });
    expect(m.subject).toBe('【BOOM】BW6 締切が近いお願い');
    expect(m.text).toBe(['試験先生さん　おつかれさまです。', '自分のTシャツのサイズ（1月31日（日）まで）', '決まってる分だけでOKです。', URL].join('\n') + '\n');
  });
  it('buildRecitalMail にイントラ宛を渡すと投げる（世帯の data では作らない）', () => {
    expect(() => buildRecitalMail('instructor_weekly', D)).toThrow('recital_mail:use_buildInstructorMail');
    expect(() => buildRecitalMail('instructor_due', D)).toThrow('recital_mail:use_buildInstructorMail');
  });
});
