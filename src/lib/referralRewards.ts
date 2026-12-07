// 紹介特典の判定(純粋関数・2026-11-09 TARO承認)。DBには触らない(DB層は referralRewardsDb.ts)。
//
// 仕様:
//  - 体験予約フォームの「ご紹介者のお名前（カタカナ）」(trial_records.referrer_kana) を
//    在籍会員の full_name_kana と照合(referral.ts の matchReferrer)。
//  - タグ対象: 紹介者が名簿で1人に決まる予約だけ「紹介で体験」タグの対象にする
//    (受付QRの自動応答でクーポンコードを返すため)。決まらないものは unmatched(要確認)。
//  - 特典台帳: 紹介で体験に「来た」予約を台帳に入れる(2026-12-07 TARO決定＝7月の形に統一:
//    紹介者のチケットは、お友だちが体験を受けたら付ける。入会は条件にしない)。
//    来た＝キャンセルでなく、ノーショーの訂正がなく、次のどれか: 自動判定 attendance_auto='attended'
//    (体験フォローがLステップの受付・HACOMONO登録から判定)・Lステップの状態「来店確認済」・入会済み。
//    紹介者が1人に決まれば pending(=チケット1回・2か月有効を付ける)、決まらなければ needs_review。
import { matchReferrer, type MemberKana } from './referral';

export type ReferralTrial = {
  id: number;
  lstep_id: string | null;
  reserved_at: string; // 'YYYY-MM-DD HH:MM:SS' (JST)
  status: string | null;
  referrer_kana: string | null;
  enrolled_member_id: number | null;
  attendance_auto?: string | null;
  attendance_override?: string | null;
  applicant_name?: string | null;
  course_type?: string | null;
};

/** 判定が無いまま(体験フォローが動かなかった日・「判断できない」)でも、この日数が過ぎたら来たものとみなす */
export const UNJUDGED_GRACE_DAYS = 2;

/**
 * 紹介で体験に「来た」か(2026-12-07)。
 * - 入会済み・Lステップ「来店確認済」・自動判定 attended → 来た
 * - キャンセル・ノーショー(自動判定/訂正)・本人取消 → 来ていない
 * - 体験レッスンで判定が無い/判断できない(unsure)まま、体験日から UNJUDGED_GRACE_DAYS 日過ぎた → 来たものとみなす
 *   (体験フォローが動かなかった日の見落としを吸収する。ノーショーはふつう自動判定で noshow になる)
 * - 見学は入会するまで対象にしない(「体験を受けたら」のため)
 */
export function attendedTrial(t: ReferralTrial, today?: string): boolean {
  if (isCanceled(t.status)) return false;
  if ((t.attendance_override ?? '') === 'noshow') return false;
  if (t.enrolled_member_id != null || (t.status ?? '').trim() === '来店確認済' || t.attendance_auto === 'attended') return true;
  if (t.attendance_auto === 'noshow' || t.attendance_auto === 'self_cancel') return false;
  if (!today || (t.course_type ?? '体験レッスン').trim() !== '体験レッスン') return false;
  const d = t.reserved_at.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && addDays(d, UNJUDGED_GRACE_DAYS) <= today;
}

const friendKey = (t: ReferralTrial) =>
  t.lstep_id ? `${t.lstep_id}|${(t.applicant_name ?? '').replace(/[\s\u3000]/g, '')}` : `trial:${t.id}`;

export type ActiveMember = MemberKana & { hacomono_member_id?: string | null };

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const isCanceled = (s: string | null) => (s ?? '').trim() === 'キャンセル';

export type TagTargets = {
  targets: { lstep_id: string; trial_record_id: number; referrer_member_id: number }[];
  unmatched: { trial_record_id: number; reason: 'none' | 'ambiguous' }[];
};

/** 「紹介で体験」タグを付ける対象。体験日が (today - lookbackDays) 以降のものだけ見る。 */
export function decideReferralTagTargets(
  trials: ReferralTrial[],
  members: ActiveMember[],
  today: string,
  lookbackDays = 3,
): TagTargets {
  const from = addDays(today, -lookbackDays);
  const out: TagTargets = { targets: [], unmatched: [] };
  const seen = new Set<string>();
  for (const t of trials) {
    if (!t.referrer_kana || !t.lstep_id || isCanceled(t.status)) continue;
    if (t.reserved_at.slice(0, 10) < from) continue;
    const m = matchReferrer(t.referrer_kana, members);
    if (m.status === 'match') {
      if (seen.has(t.lstep_id)) continue; // 同じLINEに複数予約があってもタグは1回
      seen.add(t.lstep_id);
      out.targets.push({ lstep_id: t.lstep_id, trial_record_id: t.id, referrer_member_id: m.memberIds[0] });
    } else {
      out.unmatched.push({ trial_record_id: t.id, reason: m.status });
    }
  }
  return out;
}

export type NewReward = {
  trial_record_id: number;
  referee_member_id: number | null;
  referrer_member_id: number | null;
  referrer_kana: string;
  status: 'pending' | 'needs_review';
  note: string | null;
};

/**
 * 紹介で体験に来た予約から、台帳に新しく入れる行を決める(2026-12-07〜 体験に来たら)。
 * - 既に台帳にある trial_record_id は対象外(冪等)
 * - 同じお友だち(同じLINE×同じ申込者名、または同じ入会者)は1件だけ(最初の予約)
 * - 自分で自分を紹介(referrer=入会者)は needs_review
 */
export function decideNewRewards(
  trials: ReferralTrial[],
  members: ActiveMember[],
  existingTrialIds: Set<number>,
  existingRefereeIds: Set<number> = new Set(),
  today?: string,
): NewReward[] {
  const out: NewReward[] = [];
  const referees = new Set(existingRefereeIds);
  const friends = new Set(trials.filter((t) => existingTrialIds.has(t.id)).map(friendKey));
  const sorted = [...trials].sort((a, b) => a.reserved_at.localeCompare(b.reserved_at));
  for (const t of sorted) {
    if (!t.referrer_kana || !attendedTrial(t, today)) continue;
    if (existingTrialIds.has(t.id)) continue;
    const key = friendKey(t);
    if (friends.has(key)) continue;
    if (t.enrolled_member_id != null && referees.has(t.enrolled_member_id)) continue;
    friends.add(key);
    if (t.enrolled_member_id != null) referees.add(t.enrolled_member_id);
    const m = matchReferrer(t.referrer_kana, members);
    if (m.status === 'match' && m.memberIds[0] !== t.enrolled_member_id) {
      out.push({ trial_record_id: t.id, referee_member_id: t.enrolled_member_id, referrer_member_id: m.memberIds[0], referrer_kana: t.referrer_kana, status: 'pending', note: null });
    } else {
      const note = m.status === 'match' ? '紹介者と体験者が同じ' : m.status === 'ambiguous' ? '同じ名前の会員が複数' : '会員名簿に見つからない';
      out.push({ trial_record_id: t.id, referee_member_id: t.enrolled_member_id, referrer_member_id: null, referrer_kana: t.referrer_kana, status: 'needs_review', note });
    }
  }
  return out;
}

/** 有効期限 = 付与日 + 2か月の同日(月末をまたぐときはその月の末日)。'YYYY-MM-DD' */
export function ticketExpiry(grantDate: string, months = 2): string {
  const [y, m, d] = grantDate.split('-').map(Number);
  const targetMonthIndex = m - 1 + months;
  const ty = y + Math.floor(targetMonthIndex / 12);
  const tm = targetMonthIndex % 12;
  const lastDay = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${ty}-${String(tm + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** TAROへの通知文(Pushover)。会員番号=hacomono_member_id。氏名は呼び出し側が渡すときだけ添える。 */
export function buildRewardNotice(r: {
  status: 'pending' | 'needs_review';
  refereeNo: string | null;
  referrerNo: string | null;
  trialDate: string; // 'YYYY-MM-DD'
  note?: string | null;
  refereeName?: string | null;
  referrerKana?: string | null;
}): { title: string; message: string } {
  const [, mm, dd] = r.trialDate.split('-');
  const trial = `体験${Number(mm)}/${Number(dd)}`;
  const referee = r.refereeNo ? `会員番号${r.refereeNo}${r.refereeName ? `（${r.refereeName}）` : ''}` : (r.refereeName ?? '体験の方');
  if (r.status === 'pending') {
    return {
      title: '【紹介で体験】',
      message: `紹介で体験：${referee}（${trial}）／紹介者 会員番号${r.referrerNo ?? '?'} → チケット1回(2か月有効)を付けます`,
    };
  }
  return {
    title: '【紹介で体験・要確認】',
    message: `紹介で体験：${referee}（${trial}）／紹介者「${r.referrerKana ?? ''}」が名簿で決まりません・確認してください${r.note ? `（${r.note}）` : ''}`,
  };
}
