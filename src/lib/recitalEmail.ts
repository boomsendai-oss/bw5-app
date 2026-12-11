// BW6 発表会（段階1）のメールの文面（純。DB にも送る口にもさわらない）。Task 10。
// 件名と本文の正本：受付の控え・変更の控え・URL の送り直し＝設計書 04 4-2「自動メール」、
// お振込みのご案内・申込完了・追加分・あと◯円＝設計書 07 7-8 と決まりの紙 2-24、頭と終わりの形＝07 7-6。
// 金額と日付は data（請求の行と設定から作った物）を差し込むだけ。文の中に直書きしない。
// 振込先（bank_text）を書くのは bank_guide だけ。段階2 Task 17 で催促の4つ（pay_guide・pay_request・pay_remind・bank_unconfirmed）を、Task 19 で迷っている作品の知らせ（maybe_notice）を足した（設計書 7-8）。名前と型の正本は .superpowers/sdd/2026-11-12-bw6-recital-stage1/ref/split.md ③。
import type { MoneySummary } from '@/lib/recital';

export type MailKind = 'receipt' | 'change' | 'complete' | 'extra_complete' | 'remaining' | 'resend_url' | 'bank_guide'
  | 'pay_guide' | 'maybe_notice' | 'pay_request' | 'pay_remind' | 'bank_unconfirmed' | 'weekly_summary' | 'patrol_failed'
  | 'instructor_weekly' | 'instructor_due' | 'school_change';
/** イントラ宛の2つ（段階2 Task 24。設計書 7-3「イントラ宛の自動メールは、その段階で作るときに足す」） */
export type InstructorMailKind = 'instructor_weekly' | 'instructor_due';
export type MailVia = 'card' | 'bank' | 'cash' | 'adjust';

/**
 * その日の発表会のメール（sent＋failed）がこの数以上なら、スタッフの画面に「上限に近いです」を出す（07 7-7）。
 * U5：今の送り口は個人の Gmail（boom.sendai@gmail.com・アプリパスワードの SMTP）。Google のヘルプ
 * （support.google.com/mail/answer/22839「1日に500通より多く送ると止まることがある」）の 500 の8割。
 */
export const RECITAL_MAIL_DAILY_WARN = 400;

export type RecitalMailData = {
  contactName: string; refCode: string; myUrl: string; eventLine: string;
  people: { name: string; inWorks: string[]; maybeWorks: string[] }[]; // 作品は「作品の名前（W03）」の形
  chargeLines: { label: string; amount: number }[]; // 生きている請求の行
  m: MoneySummary; hasMaybe: boolean; zeroComplete: boolean;
  payDue: string; payDueLong: string; // '2月10日（水）'／'2027年2月10日（水）'。pay_due_override があればその日
  payNotice: 'open' | 'before' | 'preparing'; payOpenLabel: string; // payGate の結果と '12月15日（火）'
  changeCloseLabel: string; mypageItems: string; // '1月31日（日）23:59'／マイページに今出ている物だけ（K221）
  nextContact: string; // '2月ごろ'
  /** 銀行振込だけ（設定 pay_methods=bank。12/11）。カードに触れる文を振込だけの言い方にする。無い・false は今のまま */
  bankOnly?: boolean;
  via?: MailVia;
  paid?: { amount: number; dateLabel: string }; // その入金（振込は bank_date）
  paidTotal?: number; // 完了の「■ お支払い」の額（調整の入金を除いた和）
  addedWorks?: { name: string; works: string[] }[];
  change?: {
    lines: string[]; totalBefore: number; totalAfter: number;
    kind: 'unpaid' | 'paid_add' | 'paid_drop' | 'fee_refund' | 'no_money'; afterFeb1: boolean; refundAmount: number;
    merged?: { intoRefCode: string };
  };
  guide?: { amount: number; bankText: string; nameLine: string; restLine: string | null };
  // 段階2 Task 17（催促・まだ確認できていません）
  remind?: { round: 1 | 2 | 3 | null; extraOnly: boolean; dueToday: boolean }; // extraOnly＝追加分だけが残っている／dueToday＝今日が期限の日
  told?: { dateLabel: string; amount: number; receivedLabel: string }; // 「振り込みました」の印：振込の日・金額・印を付けた日
  passedWorks?: string[]; // 迷ったまま外れた（見送り）作品（pay_request）
  // 段階2 Task 19（迷っている作品の知らせ）
  maybeList?: string[]; // 「（出る人の名前）：（作品の名前）」の行（1人1行・作品は「、」でつなぐ）
  passedOnLabel?: string; // 決めないと出ない扱いになる日（締切の日の次の日）'2月1日（月）'
  mocchinLine?: boolean; // MOCCHIN にも出る世帯（段階2 Task 22 の印＝生きている人に source='mocchin' の「出る」）
  // スクールの都合の取りやめ・合同のお知らせ（school_change。12/7 TARO）
  school?: SchoolChangeMail;
};

/**
 * スクールの都合の取りやめ・合同のメールの材料（recitalMail.ts の buildMailData が、記録 works_drop／works_merge から作る）。
 * works：取りやめは1つ、合同は［止めた作品, 残る作品］（見せる名前）。names：取りやめは、その作品に出る予定だった人／合同は、両方に申し込んでいた人。
 * needChoice：合計が変わり、まだ選んでいない（選んでほしいことの段を出す）。refundAmount：返事待ちの返す分（0＝払っていない・差額なし）。
 * canMove：今マイページで作品を足せる（締切の前）。bankLater：振込を選んでいて残りがある（ご案内は選んだあとに出す、の1行）。
 */
export type SchoolChangeMail = {
  kind: 'drop' | 'merge';
  works: string[];
  names: string[];
  totalBefore: number;
  totalAfter: number;
  needChoice: boolean;
  refundAmount: number;
  canMove: boolean;
  bankLater: boolean;
};

const SUBJECT_HEAD = '【BOOM】BW6';
const LAST_LINE = '本メールにお心当たりのない場合は、お手数ですが破棄してください。';
const NO_RETURN = 'お支払い後のご返金はいたしかねます。スクールの都合により作品が中止となった場合は、その分をご返金いたします。';
/** マイページに「出演作品の追加・取り消し」が出ているときだけ「マイページで変更いただけます」と書く（04 4-2 の逃げ道・K221） */
export const EDIT_ITEM = '出演作品の追加・取り消し';

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;

function viaLabel(via: MailVia | undefined): string | null {
  if (via === 'card') return 'クレジットカード';
  if (via === 'bank') return '銀行振込';
  if (via === 'cash') return '現金';
  return null; // adjust（と、払い方が分からないとき）は払い方を書かない
}

function head(d: RecitalMailData): string[] {
  return [`${d.contactName}様`, '', 'いつもお世話になっております。BOOMダンススクールです。'];
}

function foot(): string[] {
  return ['', 'ご不明な点は、公式LINEまでお問い合わせください。', 'BOOMダンススクール', '', LAST_LINE];
}

/** 「（出演者の名前）：出演＝（作品）、（作品）／検討中＝（作品）」 */
function applyLines(d: RecitalMailData): string[] {
  const out: string[] = [];
  for (const p of d.people) {
    const parts: string[] = [];
    if (p.inWorks.length > 0) parts.push(`出演＝${p.inWorks.join('、')}`);
    if (p.maybeWorks.length > 0) parts.push(`検討中＝${p.maybeWorks.join('、')}`);
    if (parts.length > 0) out.push(`　${p.name}：${parts.join('／')}`);
  }
  return out;
}

/** 「（出演者の名前）：（作品）、（作品）」（出演だけ） */
function inLines(d: RecitalMailData): string[] {
  return d.people.filter((p) => p.inWorks.length > 0).map((p) => `　${p.name}：${p.inWorks.join('、')}`);
}

function mypageBlock(d: RecitalMailData, withItems: boolean, items: string = d.mypageItems): string[] {
  return [withItems && items !== '' ? `■ マイページ（${items}は、こちらから）` : '■ マイページ', `　${d.myUrl}`];
}

/** 申込完了のメールは、もう払う物が無いので「お支払い」を出さない（まだ出ている物だけ。07 7-8 の見本・K221） */
function itemsAfterComplete(d: RecitalMailData): string {
  return d.mypageItems.split('、').map((x) => x.trim()).filter((x) => x !== '' && x !== 'お支払い').join('、');
}

function changeCloseLine(d: RecitalMailData): string {
  return d.mypageItems.includes(EDIT_ITEM)
    ? `■ ${d.changeCloseLabel} まで、マイページからお申し込み内容を変更いただけます。`
    : `■ ${d.changeCloseLabel} まで、お申し込み内容を変更いただけます。ご変更の際は、公式LINEまでご連絡ください。`;
}

/** 振込の入金の1行目「12月21日のお振込み 32,500円を確認しました。」 */
function bankFirstLine(d: RecitalMailData): string | null {
  if (d.via !== 'bank' || !d.paid) return null;
  return `${d.paid.dateLabel}のお振込み ${yen(d.paid.amount)}を確認いたしました。`;
}

function payLine(amount: number, d: RecitalMailData): string {
  const via = viaLabel(d.via);
  const date = d.paid?.dateLabel ?? '';
  return `${yen(amount)}${via ? `（${via}）` : ''}${date ? `　${date}` : ''}`;
}

// ---------- 種類ごとの本文 ----------

function receiptText(d: RecitalMailData): string[] {
  // 12/3 TARO：「検討中」の選び方をなくしたので、迷っている作品の説明（金額に含まれない・決まってから払う）は書かない
  const lines = [
    ...head(d),
    `${d.eventLine}への出演のお申し込みを受け付けました。`,
    '現在は「仮受付」の状態です。お支払いの確認をもって「お申し込み完了」となります。',
    '',
    `■ 整理番号　${d.refCode}`,
    '■ お申し込み内容',
    ...applyLines(d),
  ];
  {
    const first =
      d.payNotice === 'before'
        ? `お支払いは、${d.payOpenLabel}から、マイページでお手続きいただけます。`
        : d.payNotice === 'preparing'
          ? 'お支払いは、準備が整い次第、マイページでお手続きいただけます。'
          : d.bankOnly
            ? 'マイページの「お支払いへ進む」から、銀行振込でお支払いいただけます。'
            : 'マイページの「お支払いへ進む」から、クレジットカードまたは銀行振込でお支払いいただけます。';
    lines.push(
      `■ 金額　${yen(d.m.total)}`,
      ...d.chargeLines.map((c) => `　${c.label}　${yen(c.amount)}`),
      '　ご家族が別々にお申し込みの場合は、こちらで1つにまとめ、金額を修正いたします。',
      '■ お支払い',
      `　${first}`,
      `　お支払い期限は ${d.payDue}です。期限までであれば、いつでもお支払いいただけます。`,
      `　${NO_RETURN}`,
    );
  }
  lines.push(
    ...mypageBlock(d, true),
    '　このURLは、ご家族専用です。ほかの方には共有しないでください。',
    changeCloseLine(d),
    ...foot(),
  );
  return lines;
}

/** 合計0円で「出る」がある世帯の「控え＋申込完了」の1通（04 4-2・裁定 R-77）。「■ お支払い」は出さない */
function zeroCompleteText(d: RecitalMailData): string[] {
  return [
    ...head(d),
    `${d.eventLine}へのお申し込みが完了しました。お支払いはございません。`,
    '',
    `■ 整理番号　${d.refCode}`,
    '■ お申し込み内容',
    ...applyLines(d),
    `■ 金額　${yen(0)}`,
    ...mypageBlock(d, true, itemsAfterComplete(d)),
    '　このURLは、ご家族専用です。ほかの方には共有しないでください。',
    changeCloseLine(d),
    ...foot(),
  ];
}

function changeMoneyLines(d: RecitalMailData, c: NonNullable<RecitalMailData['change']>): string[] {
  if (c.kind === 'no_money') return [];
  const out = [`■ 金額　${yen(c.totalBefore)} → ${yen(c.totalAfter)}`];
  if (c.kind === 'unpaid') {
    out.push(`　お支払い期限は ${d.payDue}です。期限までであれば、いつでもお支払いいただけます。`);
  } else if (c.kind === 'paid_add') {
    out.push(
      `　お支払い済み ${yen(d.m.paid)}／残り ${yen(d.m.remaining)}`,
      `　追加分の ${yen(d.m.remaining)}は、${d.payDue}までに、マイページの「お支払いへ進む」からお支払いください。`,
    );
  } else if (c.kind === 'paid_drop') {
    const base = `　お支払い済み ${yen(d.m.paid)}／現在のお申し込み ${yen(c.totalAfter)}。`;
    const closeDate = d.changeCloseLabel.replace(/\s*\d{1,2}:\d{2}$/, '');
    if (d.m.overpaid > 0 && !c.afterFeb1) {
      out.push(`${base}差額の ${yen(d.m.overpaid)}は、${closeDate}までに作品を追加された場合、その分に充てられます。ご返金はいたしかねます。`);
    } else if (d.m.overpaid > 0) {
      out.push(`${base}ご返金はいたしかねます。`);
    } else {
      out.push(base);
    }
  } else {
    out.push(`　現在のお申し込み ${yen(c.totalAfter)}。多くお支払いいただいた ${yen(c.refundAmount)}は、ご返金いたします。ご返金の方法は、公式LINEでご連絡いたします。`);
  }
  return out;
}

function changeText(d: RecitalMailData): string[] {
  const c = d.change ?? { lines: [], totalBefore: d.m.total, totalAfter: d.m.total, kind: 'no_money' as const, afterFeb1: false, refundAmount: 0 };
  const changed: string[] = [];
  if (c.merged) {
    changed.push(
      '　ご家族のお申し込みが2つに分かれていたため、1つにまとめ、金額を修正いたしました。',
      `　今後は、整理番号 ${c.merged.intoRefCode} のマイページをご利用ください。`,
    );
  }
  changed.push(...c.lines.map((l) => `　${l}`));
  return [
    ...head(d),
    'お申し込み内容を変更いたしました。',
    '',
    '■ 変更内容',
    ...changed,
    ...changeMoneyLines(d, c),
    '■ 現在のお申し込み内容',
    ...applyLines(d),
    ...mypageBlock(d, false),
    ...foot(),
  ];
}

/** 振込先の下の固定の1行（画面 BankGuide.tsx とメールで同じ文。bank_text には入れない。D5 2-24） */
export const BANK_GUIDE_FIXED_NOTE = '※ BOOM は個人の事業のため、受取人名に代表の氏名が出ます。';

function bankGuideText(d: RecitalMailData): string[] {
  const g = d.guide ?? { amount: d.m.remaining, bankText: '', nameLine: d.refCode, restLine: null };
  const bankLines = g.bankText.split('\n').map((l) => l.trim()).filter((l) => l !== '').map((l) => `　${l}`);
  return [
    ...head(d),
    'BW6 出演料のお振込みについてご案内いたします。',
    '',
    `お振込み金額　${yen(g.amount)}（金額ちょうどでお願いいたします）`,
    `お振込み期限　${d.payDueLong}`,
    '',
    'お振込み先',
    ...bankLines,
    `　${BANK_GUIDE_FIXED_NOTE}`,
    '',
    `あなたの整理番号　${d.refCode}`,
    '',
    '「振込依頼人名」（お振込みをされる方のお名前の欄）の先頭に、',
    '整理番号を付けてください。',
    '',
    `　${g.nameLine}`,
    '',
    '・お名前は、口座名義のままで構いません。4桁の数字を先頭に付けるだけです。',
    '・空白は、あってもなくても構いません。',
    '・欄の名前は、銀行によって「振込人名」「ご依頼人名」となっている場合があります。',
    '　「メッセージ」や「メモ」の欄ではありません。',
    '',
    '銀行の画面でお名前を変更できない場合は、そのままお振込みください。',
    'お振込みのやり直しは不要です。',
    'お振込みの後、マイページの「振り込みました」を押し、',
    'お振込み日・お名前・金額をお知らせください。',
    `　${d.myUrl}`,
    '',
    '・ほかのご家族がお振込みされる場合は、整理番号と金額をお伝えください。',
    '・ごきょうだいの分は、同じ整理番号で、まとめて1回のお振込みで構いません。',
    '・振込手数料は、ご負担をお願いいたします。',
    '・夜間や休日のお振込みは、翌営業日の扱いとなる場合があります。',
    '・現金でのお振込みは、銀行の店舗の ATM または窓口からとなります。',
    ...(d.bankOnly ? [] : ['・マイページから、クレジットカードでもお支払いいただけます。']),
    '',
    'ご入金の確認には、通常1〜2日、土日祝日をはさむ場合は数日かかることがあります。',
    '確認でき次第、メールでお知らせいたします。',
    ...(g.restLine ? [g.restLine] : []),
    '',
    '作品を追加された場合は、新しい金額のメールをお送りします。以前のメールに記載の金額は無効となります。',
    ...foot(),
  ];
}

function completeText(d: RecitalMailData): string[] {
  return [
    ...head(d),
    bankFirstLine(d) ?? 'お支払いを確認いたしました。',
    `${d.eventLine}へのお申し込みが完了しました。`,
    '本メールを、お支払いの控えとしてお手元に保管してください。',
    '',
    `■ 整理番号　${d.refCode}`,
    '■ 出演者と作品',
    ...inLines(d),
    `■ お支払い　${payLine(d.paidTotal ?? d.m.paid, d)}`,
    `　${NO_RETURN}`,
    ...mypageBlock(d, true, itemsAfterComplete(d)),
    `■ 次のご連絡は、${d.nextContact}を予定しております。`,
    ...foot(),
  ];
}

function extraCompleteText(d: RecitalMailData): string[] {
  const added = (d.addedWorks ?? []).filter((a) => a.works.length > 0);
  return [
    ...head(d),
    bankFirstLine(d) ?? '追加分のお支払いを確認いたしました。',
    '',
    `■ 整理番号　${d.refCode}`,
    ...(added.length > 0 ? ['■ 追加された作品', ...added.map((a) => `　${a.name}：${a.works.join('、')}`)] : []),
    `■ 追加分のお支払い　${payLine(d.paid?.amount ?? 0, d)}`,
    '■ 現在のお申し込み',
    ...inLines(d),
    ...mypageBlock(d, false),
    ...foot(),
  ];
}

function remainingText(d: RecitalMailData): string[] {
  const first = d.paid
    ? `${d.paid.dateLabel}のお振込み ${yen(d.paid.amount)}を確認いたしました。残りのお支払いは ${yen(d.m.remaining)}です。`
    : `お支払いを確認いたしました。残りのお支払いは ${yen(d.m.remaining)}です。`;
  return [
    ...head(d),
    first,
    '',
    `■ 整理番号　${d.refCode}`,
    `■ 残りのお支払い　${yen(d.m.remaining)}`,
    d.bankOnly
      ? '　マイページの「お支払いへ進む」から、銀行振込でお願いいたします。'
      : '　マイページの「お支払いへ進む」からお願いいたします。銀行振込・クレジットカードのどちらでもお支払いいただけます。',
    `　お支払い期限は ${d.payDue}です。`,
    ...mypageBlock(d, false),
    ...foot(),
  ];
}

// ---------- 段階2 Task 17：催促の4つ（設計書 7-8。振込先は書かない。「払う」への道だけ） ----------

const PAID_SKIP = '行き違いでお支払いがお済みの場合は、本メールは破棄してください。';
const PAY_HOW_BOTH = '■ お支払い方法　マイページの「お支払いへ進む」から、クレジットカードまたは銀行振込でお支払いいただけます。';
const PAY_HOW_BANK = '■ お支払い方法　マイページの「お支払いへ進む」から、銀行振込でお支払いいただけます。';
const payHow = (d: RecitalMailData) => (d.bankOnly ? PAY_HOW_BANK : PAY_HOW_BOTH);
const MOCCHIN_LINE = '　MOCCHIN のレッスン代とは別のお支払いです。';

/** '1月31日（日）23:59' → '1月31日（日）' */
const dateOnly = (label: string) => label.replace(/\s*\d{1,2}:\d{2}$/, '');

function payGuideText(d: RecitalMailData): string[] {
  return [
    ...head(d),
    'BW6 出演料のお支払いについてご案内いたします。',
    `お支払い期限は ${d.payDue}です。本日からお支払いいただけます。`,
    '',
    `■ 整理番号　${d.refCode}`,
    `■ 金額　${yen(d.m.remaining)}`,
    payHow(d),
    `　${d.myUrl}`,
    '',
    PAID_SKIP,
    ...foot(),
  ];
}

function payRequestText(d: RecitalMailData): string[] {
  const passed = d.passedWorks ?? [];
  return [
    ...head(d),
    `BW6 のお申し込みの受付は、${dateOnly(d.changeCloseLabel)}をもちまして終了いたしました。`,
    `お支払いは、${d.payDue}までにお願いいたします。`,
    '',
    `■ 整理番号　${d.refCode}`,
    '■ 出演者と作品',
    ...inLines(d),
    ...(passed.length > 0 ? [`　${passed.join('、')}は、期限までにご出演が確定しなかったため、含まれていません。`] : []),
    `■ 金額　${yen(d.m.remaining)}`,
    ...(d.mocchinLine ? [MOCCHIN_LINE] : []),
    payHow(d),
    `　${d.myUrl}`,
    `　${NO_RETURN}`,
    '',
    PAID_SKIP,
    ...foot(),
  ];
}

function payRemindText(d: RecitalMailData): string[] {
  const r = d.remind ?? { round: null, extraOnly: false, dueToday: false };
  return [
    ...head(d),
    r.extraOnly
      ? `BW6 の追加分（${yen(d.m.remaining)}）のお支払いが、まだ確認できておりません。現在のお申し込み内容は、そのまま有効です。`
      : 'BW6 出演料のお支払いが、まだ確認できておりません。',
    r.dueToday ? `お支払い期限は、本日 ${d.payDue}です。` : `お支払い期限は ${d.payDue}です。`,
    '',
    `■ 整理番号　${d.refCode}`,
    `■ 金額　${yen(d.m.remaining)}`,
    ...(d.mocchinLine ? [MOCCHIN_LINE] : []),
    payHow(d),
    `　${d.myUrl}`,
    '',
    PAID_SKIP,
    ...foot(),
  ];
}

function bankUnconfirmedText(d: RecitalMailData): string[] {
  const t = d.told ?? { dateLabel: '', amount: d.m.remaining, receivedLabel: '' };
  return [
    ...head(d),
    `${t.receivedLabel}に、「振り込みました」とのご連絡をいただきました。`,
    `（お振込み日 ${t.dateLabel}・金額 ${yen(t.amount)}）`,
    '恐れ入りますが、現時点でこちらでは確認できておりません。',
    '',
    `■ 整理番号　${d.refCode}`,
    '■ 次の2点をご確認ください',
    '　・お振込み先（マイページの「お振込みのご案内」に記載しています）',
    '　・お振込み日',
    '■ お手元の控え（お振込み完了の画面や明細）を、公式LINEでお送りください。こちらで確認いたします。',
    d.bankOnly
      ? '■ 改めてのお振込みはお控えください。二重のお支払いとなります。'
      : '■ クレジットカードでのお支払いのやり直しはお控えください。二重のお支払いとなります。',
    ...mypageBlock(d, false),
    ...foot(),
  ];
}

/** 迷っている作品の知らせ（設計書 4336〜4358行）。日は締切の日（changeCloseLabel）とその次の日（passedOnLabel）から作る */
function maybeNoticeText(d: RecitalMailData): string[] {
  return [
    ...head(d),
    'BW6 のお申し込みに、「検討中」の作品がございます。',
    `ご出演の有無を、${dateOnly(d.changeCloseLabel)}までに、マイページでお決めください。`,
    'お支払いは、出演が決まってからで構いません。',
    '',
    `■ 整理番号　${d.refCode}`,
    '■ 検討中の作品',
    ...(d.maybeList ?? []).map((l) => `　${l}`),
    '■ マイページ',
    `　${d.myUrl}`,
    '',
    `お決めいただけないまま ${d.passedOnLabel ?? ''}を迎えた場合、その作品はご出演なしとして扱います。`,
    ...foot(),
  ];
}

/**
 * スクールの都合の取りやめ・合同のお知らせ（12/7 TARO）。公式LINEの一言の代わりに、この1通に、何が変わったか・お詫び（取りやめだけ）・
 * 変わったあとの金額・選んでほしいこと（ほかの作品へ移る／返金を受ける。払っていない世帯は「このまま続ける」）とその選び方をまとめる。
 * 文の決まり（12/2 TARO）：取りやめ＝「（作品）での出演は、スクールの都合により、見送る形となりました。」＋お詫び。
 * 合同＝お詫びなし「1つの作品として発表することになりました。」。合計が変わらない世帯には選ぶことの段を出さない（お知らせだけ）。
 */
function schoolChangeText(d: RecitalMailData): string[] {
  const x = d.school ?? { kind: 'drop' as const, works: [], names: [], totalBefore: d.m.total, totalAfter: d.m.total, needChoice: false, refundAmount: 0, canMove: false, bankLater: false };
  const lines = [...head(d)];
  if (x.kind === 'drop') {
    lines.push(`${x.works.join('と')}での出演は、スクールの都合により、見送る形となりました。`, 'ご迷惑をおかけし、誠に申し訳ございません。');
  } else {
    lines.push(`${x.works.join('と')}は、1つの作品として発表することになりました。`);
    lines.push(
      x.names.length > 0
        ? '両方にお申し込みの方は、出演する作品が1つになります。'
        : `お申し込みの作品は、${x.works[x.works.length - 1] ?? ''}として発表いたします。`,
    );
  }
  lines.push('', `■ 整理番号　${d.refCode}`);
  if (x.names.length > 0) lines.push(x.kind === 'drop' ? '■ 対象の方' : '■ 両方にお申し込みの方', ...x.names.map((n) => `　${n}`));
  const changed = x.totalBefore !== x.totalAfter;
  lines.push(changed ? `■ 金額　${yen(x.totalBefore)} → ${yen(x.totalAfter)}` : `■ 金額　${yen(x.totalAfter)}（変更はございません）`);
  const until = x.canMove ? `${d.changeCloseLabel}までに、` : '';
  const moveLine = x.canMove ? '・ほかの作品に出演する' : '・ほかの作品に出演する（公式LINEでお知らせください）';
  if (x.needChoice) {
    lines.push('■ お選びいただきたいこと');
    if (x.refundAmount > 0) {
      lines.push(
        `　お支払い済みの金額のうち、${yen(x.refundAmount)}が差額となります。`,
        `　次のどちらかを、${until}マイページからお選びください。`,
        `　${moveLine}（差額は、追加する作品の分に充てます）`,
        `　・差額の ${yen(x.refundAmount)}のご返金を受ける（ご返金の方法は、公式LINEでご連絡いたします）`,
      );
    } else {
      lines.push(
        `　次のどちらかを、${until}マイページからお選びください。`,
        `　${moveLine}`,
        `　・このまま、新しい金額（${yen(x.totalAfter)}）でお申し込みを続ける`,
      );
      if (x.bankLater) lines.push('　お振込みのご案内は、お選びいただいたあとに、新しい金額でお送りいたします。');
    }
    if (x.canMove) lines.push('　ほかの作品に出演される場合は、マイページの「出演作品の追加・取り消し」から作品を追加してください。');
  } else if (x.kind === 'drop' && x.canMove) {
    lines.push(`■ ほかの作品への出演をご希望の場合は、${until}マイページから追加いただけます。`);
  }
  lines.push(...mypageBlock(d, false), ...foot());
  return lines;
}

/** URL の送り直し：見本どおり頭を付けず、URL の1行と最後の1行だけ（04 4-2） */
function resendUrlText(d: RecitalMailData): string[] {
  return [`マイページは、こちらからご覧いただけます。${d.myUrl}`, LAST_LINE];
}

// ---------- 件名と本文 ----------

export function buildRecitalMail(kind: MailKind, d: RecitalMailData): { subject: string; text: string } {
  const no = `整理番号 ${d.refCode}`;
  const bank = d.via === 'bank';
  let subject: string;
  let lines: string[];
  switch (kind) {
    case 'receipt':
      subject = `${SUBJECT_HEAD} お申し込みを受け付けました（仮受付）（${no}）`;
      lines = receiptText(d);
      break;
    case 'resend_url':
      subject = `${SUBJECT_HEAD} マイページのご案内`;
      lines = resendUrlText(d);
      break;
    case 'change':
      subject = `${SUBJECT_HEAD} お申し込み内容の変更（${no}）`;
      lines = changeText(d);
      break;
    case 'bank_guide':
      subject = `${SUBJECT_HEAD} お振込みのご案内（${no}）`;
      lines = bankGuideText(d);
      break;
    case 'complete':
      subject = bank ? `${SUBJECT_HEAD} ご入金確認のお知らせ（お申し込み完了・${no}）` : `${SUBJECT_HEAD} お申し込み完了のお知らせ（${no}）`;
      lines = d.zeroComplete ? zeroCompleteText(d) : completeText(d);
      break;
    case 'extra_complete':
      subject = bank ? `${SUBJECT_HEAD} ご入金確認のお知らせ（追加分・${no}）` : `${SUBJECT_HEAD} 追加分のお支払いを受け付けました（${no}）`;
      lines = extraCompleteText(d);
      break;
    case 'remaining':
      subject = `${SUBJECT_HEAD} ご入金確認のお知らせ（残り ${yen(d.m.remaining)}）`;
      lines = remainingText(d);
      break;
    case 'pay_guide':
      subject = `${SUBJECT_HEAD} お支払いのご案内（${d.payDue}まで）`;
      lines = payGuideText(d);
      break;
    case 'pay_request':
      subject = `${SUBJECT_HEAD} お支払いのお願い（${d.payDue}まで）`;
      lines = payRequestText(d);
      break;
    case 'pay_remind':
      subject = `${SUBJECT_HEAD} 出演料のお支払いについて（${no}）`;
      lines = payRemindText(d);
      break;
    case 'bank_unconfirmed':
      // 件名に整理番号は入れない（D5 2-24。本文の最初に書いてある）
      subject = `${SUBJECT_HEAD} お振込みの確認について`;
      lines = bankUnconfirmedText(d);
      break;
    case 'maybe_notice':
      subject = `${SUBJECT_HEAD} 検討中の作品について（${no}）`;
      lines = maybeNoticeText(d);
      break;
    case 'school_change':
      subject = `${SUBJECT_HEAD} 出演作品の変更について（${no}）`;
      lines = schoolChangeText(d);
      break;
    case 'patrol_failed':
      throw new Error('recital_mail:not_built');
    case 'instructor_weekly':
    case 'instructor_due':
      // イントラ宛は世帯の data を持たない。buildInstructorMail を使う（recitalMail.ts の deliver のイントラの枝）
      throw new Error('recital_mail:use_buildInstructorMail');
    case 'weekly_summary':
      // 週のまとめはスタッフ宛で世帯の data を持たない。文は recitalSummary.ts の buildWeeklySummary の返す物をそのまま使い、
      // recitalMail.ts の sendStaffMail で送る（この関数を通さない）
      throw new Error('recital_mail:use_buildWeeklySummary');
  }
  return { subject, text: lines.join('\n') + '\n' };
}

// ---------- 段階2 Task 24：イントラ宛の2つ（文は計画で書いた仮の文。12/8 に TARO が見る） ----------

/**
 * イントラ宛のメールの材料（recitalInstructorDb.ts の buildInstructorMailData が作る）。名前はイントラ本人の名前だけ（生徒の名前は入れない）。
 * works＝自分の作品ごとの人数（label は「作品の名前（W番号）」）。inDelta＝先週からの「出る」の増減。
 * asks＝期限が近い頼みごと（dueLabel は '1月31日（日）'）。url はイントラのページ（鍵入り。記録・ログには残さない）。
 */
export type InstructorMailData = {
  name: string;
  url: string;
  works: { label: string; inCount: number; inDelta: number; maybeCount: number }[];
  asks: { title: string; dueLabel: string }[];
};

const deltaLabel = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `-${-n}` : '±0');

export function buildInstructorMail(kind: InstructorMailKind, d: InstructorMailData): { subject: string; text: string } {
  const askLines = d.asks.map((a) => `${a.title}（${a.dueLabel}まで）`);
  if (kind === 'instructor_weekly') {
    return {
      subject: `${SUBJECT_HEAD} 今週の人数`,
      text: [
        `${d.name}さん　おつかれさまです。`,
        ...d.works.map((w) => `${w.label}　出る ${w.inCount}人（先週から ${deltaLabel(w.inDelta)}）／迷っている ${w.maybeCount}人`),
        ...askLines,
        'くわしくは、いつものページで。',
        d.url,
      ].join('\n') + '\n',
    };
  }
  return {
    subject: `${SUBJECT_HEAD} 締切が近いお願い`,
    text: [`${d.name}さん　おつかれさまです。`, ...askLines, '決まってる分だけでOKです。', d.url].join('\n') + '\n',
  };
}
