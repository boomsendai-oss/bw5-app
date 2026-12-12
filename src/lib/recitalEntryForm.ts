// BW6 発表会（段階1）の申込フォーム /bw6/entry の純関数（Task 13）。DB にさわらない（client の部品からも読む）。
// 下書きの形・カナ・画面ごとの確かめ・送る形への詰め替え・画面7の文。
// 文の正本は設計書 04 4-2（申込フォームの流れ・画面3の決まり・画面7 の世帯ごとのちがい）。
// 確かめは家庭の手間を減らすための先回り。本当の確かめは「送る」のサーバ（recitalEntryDb.ts の submitEntry）がやり直す。
import { ageOn, normalizeEmail, normalizePhone, type HouseholdView, type PayGate } from './recital';
import { isIsoDate } from './dateJst';
import { jpDate } from './recitalPublic';
import type { EntrySubmission } from './recitalEntryDb';

export type DraftPerson = {
  tempId: string; sameAsContact: boolean; lastName: string; firstName: string; lastKana: string; firstKana: string;
  birthday: string; instaHandle: string; tshirtSize: string | null; works: Record<number, 'in'>;
  /** 選んだ順（「○作品目」の並び）。works は番号順に並んでしまうため別に持つ。前の下書きには無い */
  workOrder?: number[];
};
export type EntryDraft = {
  /** emailConfirm＝確認のためにもう一度入れたメール（12/7 TARO：入力ミスを防ぐ）。送る形には入れない */
  contact: { lastName: string; firstName: string; lastKana: string; firstKana: string; email: string; emailConfirm: string; phone: string };
  people: DraftPerson[];
};

const KANA_RE = /^[ァ-ヺー\s]+$/u;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 確認のメールが合わない時の文（画面1・サーバの両方で使う） */
export const EMAIL_MISMATCH_MSG = 'メールアドレスが一致しません。もう一度お確かめください。';

/**
 * メールと確認のメールが合うか（2026-12-07 TARO：2回入れてもらい、合わなければ進めない）。
 * 前後の空白・大文字小文字・全角は normalizeEmail でそろえてから比べる。どちらか空なら合わない。
 */
export function emailsMatch(email: unknown, confirm: unknown): boolean {
  const a = normalizeEmail(typeof email === 'string' ? email : '');
  const b = normalizeEmail(typeof confirm === 'string' ? confirm : '');
  return a !== '' && a === b;
}

/** ひらがな（U+3041〜U+3096）をカタカナに。ほかはそのまま */
export function toKatakana(s: string): string {
  return s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
}

function needName(e: Record<string, string>, key: string, v: string): void {
  if ((v ?? '').trim() === '') e[key] = '入力してください';
}

function needKana(e: Record<string, string>, key: string, v: string): void {
  const t = toKatakana(v ?? '').trim();
  if (t === '') e[key] = '入力してください';
  else if (!KANA_RE.test(t)) e[key] = 'カタカナで入力してください';
}

/** 出る作品の数（12/3 TARO：選び方は「出演する／出演しない」の2つだけ） */
function chosenCount(p: DraftPerson): number {
  return Object.values(p.works).filter((v) => v === 'in').length;
}

/** 画面ごとの確かめ。欄の名前 → 文。空なら先へ進める */
export function entryStepErrors(
  step: 1 | 2 | 3,
  draft: EntryDraft,
  personIdx: number,
  ctx: { todayYmd: string; minSelfApplyAge: number; maxWorks: number },
): Record<string, string> {
  const e: Record<string, string> = {};
  if (step === 1) {
    const c = draft.contact;
    needName(e, 'lastName', c.lastName);
    needName(e, 'firstName', c.firstName);
    needKana(e, 'lastKana', c.lastKana);
    needKana(e, 'firstKana', c.firstKana);
    if (!EMAIL_RE.test(normalizeEmail(c.email ?? ''))) e.email = 'メールアドレスの形で入力してください';
    if (!emailsMatch(c.email, c.emailConfirm)) e.emailConfirm = EMAIL_MISMATCH_MSG;
    const phone = normalizePhone(c.phone ?? '');
    if (phone.length < 10 || phone.length > 11) e.phone = '電話番号は10〜11けたで入力してください';
    return e;
  }
  const p = draft.people[personIdx];
  if (!p) return e;
  if (step === 2) {
    if (!p.sameAsContact) {
      needName(e, 'lastName', p.lastName);
      needName(e, 'firstName', p.firstName);
      needKana(e, 'lastKana', p.lastKana);
      needKana(e, 'firstKana', p.firstKana);
    }
    if (!isIsoDate(p.birthday) || p.birthday > ctx.todayYmd) {
      // 年・月・日を全部選んだのに無い日付（2月31日）・先の日付の時は、選び忘れと文を分ける
      e.birthday = /^\d{4}-\d{2}-\d{2}$/.test(p.birthday ?? '') ? '生年月日の日付をお確かめください' : '生年月日をえらんでください';
    } else if (p.sameAsContact && ageOn(p.birthday, ctx.todayYmd) < ctx.minSelfApplyAge) {
      e.sameAsContact = `${ctx.minSelfApplyAge}歳より下の方が出るときは、前の画面に、保護者の方のことを書いてください`;
    }
    return e;
  }
  const n = chosenCount(p);
  if (n === 0) e.works = '作品を1つ以上お選びください';
  else if (n > ctx.maxWorks) e.works = `1人${ctx.maxWorks}作品までです。`;
  return e;
}

/** 選んだ作品の番号を、選んだ順に（順の記録に無い物は後ろ）。12/12：あとから足した作品が「1作品目」に割り込まないように */
export function orderedWorkIds(works: Record<number, string>, order: readonly number[] = []): number[] {
  const ids = Object.entries(works).filter(([, v]) => v === 'in').map(([k]) => Number(k));
  const first = [...new Set(order)].filter((id) => ids.includes(id));
  return [...first, ...ids.filter((id) => !first.includes(id))];
}

/** 「出る」が3つ以上で1行（止めない。BW5 の決まり） */
export function workCountNotice(p: DraftPerson): string | null {
  const ins = Object.values(p.works).filter((v) => v === 'in').length;
  return ins >= 3 ? '3作品以上に出るときは、担当イントラに相談してからにしてください' : null;
}

/** 下書き → 「送る」の形。category はいつも student（会員かは 7 の照合で決まる） */
export function draftToSubmission(
  d: EntryDraft,
  x: { eventKey: string; submitKey: string; confirmNotFamily: boolean; confirmSamePerson: boolean; consentAccepted: boolean; tshirtOn: boolean },
): EntrySubmission {
  const c = d.contact;
  const contact = {
    lastName: c.lastName.trim(),
    firstName: c.firstName.trim(),
    lastKana: toKatakana(c.lastKana).trim(),
    firstKana: toKatakana(c.firstKana).trim(),
    email: c.email,
    phone: c.phone,
  };
  return {
    eventKey: x.eventKey,
    submitKey: x.submitKey,
    contact,
    people: d.people.map((p) => {
      const same = p.sameAsContact;
      const insta = p.instaHandle.trim();
      return {
        tempId: p.tempId,
        lastName: same ? contact.lastName : p.lastName.trim(),
        firstName: same ? contact.firstName : p.firstName.trim(),
        lastKana: same ? contact.lastKana : toKatakana(p.lastKana).trim(),
        firstKana: same ? contact.firstKana : toKatakana(p.firstKana).trim(),
        birthday: p.birthday,
        isContact: same,
        category: 'student' as const,
        tshirtSize: x.tshirtOn ? p.tshirtSize : null,
        instaHandle: insta === '' ? null : insta,
        works: Object.entries(p.works)
          .filter(([, v]) => v === 'in')
          .map(([k]) => ({ workId: Number(k), status: 'in' as const }))
          .sort((a, b) => a.workId - b.workId),
      };
    }),
    confirmNotFamily: x.confirmNotFamily,
    confirmSamePerson: x.confirmSamePerson,
    consentAccepted: x.consentAccepted,
  };
}

const TENTATIVE_LINE = 'お申し込みを受け付けました。現在は「仮受付」です。お支払いの確認をもって「お申し込み完了」となります。';

/**
 * 作品を選ぶ画面に出す1行（12/3 TARO。「検討中」の代わり）。日付は設定の締切（change_close_at）から作る。
 */
export function laterAddLine(changeCloseAt: string): string {
  return `迷っている作品は、決まってから ${jpDate(changeCloseAt)}までに、マイページで足せます。`;
}

/**
 * 画面7 の文とボタン（04 4-2 の世帯ごとのちがい）。
 * 12/3 TARO で「検討中」の選び方をなくしたので、迷っている作品の文は出さない。
 */
export function doneScreen(x: {
  view: HouseholdView; total: number; gate: PayGate; payOpenAt: string; payDue: string;
}): { lines: string[]; button: 'マイページでお支払いへ進む' | 'マイページを見る' } {
  if (x.view === 'complete' && x.total === 0) {
    return { lines: ['お申し込みが完了しました。お支払いはありません。'], button: 'マイページを見る' };
  }
  const lines = [TENTATIVE_LINE];
  let button: 'マイページでお支払いへ進む' | 'マイページを見る' = 'マイページを見る';
  if (x.gate === 'open') {
    lines.push(`お支払い期限は${jpDate(x.payDue)}です。今すぐでも、期限までのご都合のよいときでもお支払いいただけます。`);
    button = 'マイページでお支払いへ進む';
  } else if (x.gate === 'before') {
    lines.push(`お支払いは、${jpDate(x.payOpenAt)}からマイページで承ります。`);
  } else {
    lines.push('お支払いの準備が整い次第、マイページで承ります。');
  }
  return { lines, button };
}

/** 曜日の並び。募集の紙・クラス一覧と同じ日曜はじまり（12/4 TARO確認で、ボタンと一覧の順をそろえた） */
export const WEEKDAY_CHARS = ['日', '月', '火', '水', '木', '金', '土'] as const;

/**
 * 作品の時間帯（slotLabel。スタッフが手で書く文字）から曜日を取り出す（12/3 TARO：曜日のボタンで選べるように）。
 * 「月曜」「(月)」「（月）」「月 17:00」「月・水」などの形を読む。取れなければ空。日月火水木金土の順に並べ、重ねない。
 * 「12月」のように数字のあとの「月」は曜日とみなさない。
 */
export function workWeekdays(label: string): string[] {
  const s = label ?? '';
  const found = new Set<string>();
  const cls = '[月火水木金土日]';
  for (const m of s.matchAll(new RegExp(`(${cls})曜`, 'gu'))) found.add(m[1]);
  for (const m of s.matchAll(new RegExp(`[(（](${cls})[)）]`, 'gu'))) found.add(m[1]);
  // 区切り（行頭・空白・「・」「/」「、」「,」）にはさまれた1文字
  const sep = '[\\s・/／、,，]';
  for (const m of s.matchAll(new RegExp(`(?:^|${sep})(${cls})(?=${sep}|$)`, 'gu'))) found.add(m[1]);
  return WEEKDAY_CHARS.filter((d) => found.has(d));
}

/**
 * 作品を曜日ごとに分ける（画面3の「すべて」の並べ方）。曜日は月→日の順、作品は元の順。
 * 曜日が2つ以上ある作品は最初の曜日の所にだけ出す。曜日のない作品は最後の「そのほか」（day = ''）。
 */
export function groupWorksByWeekday<T extends { slotLabel: string }>(works: T[]): { day: string; works: T[] }[] {
  const by = new Map<string, T[]>();
  for (const w of works) {
    const day = workWeekdays(w.slotLabel)[0] ?? '';
    by.set(day, [...(by.get(day) ?? []), w]);
  }
  const order = [...WEEKDAY_CHARS, ''];
  return order.filter((d) => by.has(d)).map((d) => ({ day: d, works: by.get(d)! }));
}

/** 欄の名前の前に「people.0.」などを付ける（画面に全員を並べるので、エラーを人ごとに持つ） */
export function prefixErrors(e: Record<string, string>, prefix: string): Record<string, string> {
  return Object.fromEntries(Object.entries(e).map(([k, v]) => [`${prefix}${k}`, v]));
}

/** 出演者の画面で、まだ何も入れていない人か（人数を減らすとき、確かめずに消してよいか） */
export function isBlankPerson(p: DraftPerson): boolean {
  return (
    !p.sameAsContact &&
    [p.lastName, p.firstName, p.lastKana, p.firstKana, p.birthday, p.instaHandle].every((v) => (v ?? '').trim() === '') &&
    Object.keys(p.works).length === 0 &&
    p.tshirtSize === null
  );
}
