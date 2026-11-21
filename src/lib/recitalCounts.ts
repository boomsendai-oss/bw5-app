// BW6 発表会（段階2 Task 15）の人数と席の見込み・年齢別（純関数）。DB は recitalDb.ts の loadCountsFacts。
// 席の式は設計書 2358行。low の1割と、出演者席が空の時に「出る人」を使う決め方は仮（計画「迷って仮に決めた所」7）。
import { GRADE_ORDER, schoolGrade, type RecitalSettings } from '@/lib/recital';

type SeatSettings = Pick<RecitalSettings, 'seat_total' | 'seat_blocked' | 'seat_reserved' | 'seat_invite' | 'seat_tech' | 'seat_cast'>;

/** 一般に売れる席の見込みが少ないとする割合（総席に対して。仮） */
const SEAT_LOW_RATIO = 0.1;

/**
 * 一般に売れる席＝総席−つぶす席−指定席−招待−テクニカル−出演者席（seat_cast が空なら「出る人」の数）。
 * 総席が空なら null。ほかの空の欄は 0。足りない時は負の数のまま返す。low＝一般が総席の1割より少ない。
 */
export function seatOutlook(s: SeatSettings, going: number): { general: number; low: boolean } | null {
  if (s.seat_total == null) return null;
  const cast = s.seat_cast ?? going;
  const general = s.seat_total - (s.seat_blocked ?? 0) - (s.seat_reserved ?? 0) - (s.seat_invite ?? 0) - (s.seat_tech ?? 0) - cast;
  return { general, low: general < s.seat_total * SEAT_LOW_RATIO };
}

const PRESCHOOL = '未就学';
const NO_BIRTHDAY = '生年月日なし';
/** schoolGrade の年少〜年長と未就学は「未就学」にまとめる */
const PRESCHOOL_GRADES = new Set(['年少', '年中', '年長', PRESCHOOL]);
/** 学年の並びは recital.ts の GRADE_ORDER から導く（未就学にまとめる4つだけ手で持つ） */
const BUCKET_LABELS: readonly string[] = [PRESCHOOL, ...GRADE_ORDER.filter((g) => !PRESCHOOL_GRADES.has(g)), NO_BIRTHDAY];

/**
 * 学年ごとの人数（本番の日の学年。段階1の schoolGrade の値）。並びは BUCKET_LABELS で、0人の学年も入れる。
 * 生年月日が無い・形がちがう人は「生年月日なし」。category は今は分け方に使わない（受ける形だけそろえる）。
 */
export function ageBuckets(people: { birthday: string | null; category: string }[], showDate: string): { label: string; count: number }[] {
  const counts = new Map<string, number>(BUCKET_LABELS.map((l) => [l, 0]));
  for (const p of people) {
    const g = p.birthday ? schoolGrade(p.birthday, showDate) : '';
    const label = PRESCHOOL_GRADES.has(g) ? PRESCHOOL : counts.has(g) ? g : NO_BIRTHDAY;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return BUCKET_LABELS.map((label) => ({ label, count: counts.get(label) ?? 0 }));
}
