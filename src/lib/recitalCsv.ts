// BW6 発表会（段階2 Task 11）の申込の一覧の CSV（純関数）。1行目は日本語の見出し。BOM は route が付ける。
// メール・電話・生年月日・インスタは入れない（画面で見る。外へ出すファイルに個人の連絡先を載せない）。
import { toCSV } from '@/lib/csvUtil';
import { householdViewLabel, type HouseholdView } from '@/lib/recital';
import type { CastListRow, EntryListRow, PersonListRow } from '@/lib/recitalDb';
import {
  CAST_STATUS_LABEL, CATEGORY_LABEL, FEE_CLASS_LABEL, MATCH_STATUS_LABEL, PAY_METHOD_EMPTY, PAY_METHOD_LABEL, labelOf,
} from '@/app/staff/bw6/labels';

export type EntriesCsvKind = 'household' | 'person' | 'cast';

/** 金額の無い所で使う見え方の言葉（追加分の金額を出さない形） */
export function householdViewShortLabel(v: HouseholdView): string {
  return v === 'complete_extra' ? '申込完了（追加分がお支払い待ち）' : householdViewLabel(v, 0);
}

const mark = (ok: boolean) => (ok ? '○' : '×');
const joinWorks = (codes: string[]) => codes.join('・');

type Cell = string | number | null;

function householdRows(rows: EntryListRow[]): Cell[][] {
  return [
    ['整理番号', '連絡する人', '人数', '作品の数', '合計', '払った額', '残り', '状態', '払い方', '確認中'],
    ...rows.map((r) => [
      r.refCode, r.contactName, r.peopleCount, r.worksCount, r.total, r.paid, r.remaining,
      householdViewLabel(r.view, r.remaining), labelOf(PAY_METHOD_LABEL, r.payMethod, PAY_METHOD_EMPTY), r.bankTold ? '確認中' : '',
    ]),
  ];
}

function personRows(rows: PersonListRow[]): Cell[][] {
  return [
    ['P番号', '整理番号', '名前', 'カナ', '学年', '区分', '特別な料金', '出る作品', '迷っている作品', 'Tシャツ', 'SNS', '写真', '会員の確認', '世帯の状態'],
    ...rows.map((r) => [
      r.personCode, r.refCode, r.name, r.kana, r.grade, labelOf(CATEGORY_LABEL, r.category), labelOf(FEE_CLASS_LABEL, r.feeClass),
      joinWorks(r.inWorks), joinWorks(r.maybeWorks), r.tshirtSize ?? '', mark(r.snsOk), mark(r.photoOk),
      labelOf(MATCH_STATUS_LABEL, r.matchStatus), householdViewShortLabel(r.householdView),
    ]),
  ];
}

function castRows(rows: CastListRow[]): Cell[][] {
  return [
    ['W番号', '作品', 'P番号', '名前', '学年', '出る／迷っている', '世帯の支払い', 'SNS'],
    ...rows.map((r) => [
      r.workCode, r.title, r.personCode, r.name, r.grade, labelOf(CAST_STATUS_LABEL, r.status), r.paid ? 'お支払いずみ' : 'まだ', mark(r.snsOk),
    ]),
  ];
}

export function entriesCsv(kind: 'household', rows: EntryListRow[]): string;
export function entriesCsv(kind: 'person', rows: PersonListRow[]): string;
export function entriesCsv(kind: 'cast', rows: CastListRow[]): string;
export function entriesCsv(kind: EntriesCsvKind, rows: EntryListRow[] | PersonListRow[] | CastListRow[]): string;
export function entriesCsv(kind: EntriesCsvKind, rows: EntryListRow[] | PersonListRow[] | CastListRow[]): string {
  if (kind === 'household') return toCSV(householdRows(rows as EntryListRow[]));
  if (kind === 'person') return toCSV(personRows(rows as PersonListRow[]));
  return toCSV(castRows(rows as CastListRow[]));
}
