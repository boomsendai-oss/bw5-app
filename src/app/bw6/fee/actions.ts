'use server';

// ⚠️ 公開Server Actions(認証なし)。理由: BW6 発表会の料金の早見の「金額を試す」を家庭がだれでも使えるため。
// 料金の規則を読むだけ。DB には書かない。連打よけは IP ごと。鍵は bw6:quote:<IP>（申込の確かめ bw6:precheck:<IP> の枠と分ける）。上限は RECITAL_RATE.precheck と同じ値。
// eventKey は checkPublicEventKey で確かめる（試しの発表会は鍵 pv が合う時だけ）。
// 12/3 TARO の直しで、料金のページの「金額を調べる」（FeeQuick）は画面の中で同じ quoteTry を使うようになり、ここは今は呼ばれない（試験のため残す）。
import { headers } from 'next/headers';
import { checkRateLimit } from '@/lib/eventAuth';
import { RECITAL_RATE } from '@/lib/recital';
import { getRecitalSettings, listFeeRules } from '@/lib/recitalDb';
import { quoteTry } from '@/lib/recitalFee';
import { RECITAL_MSG } from '@/lib/recitalPublic';
import { checkPublicEventKey } from '../context';

const MAX_PEOPLE = 5;

async function ip(): Promise<string> {
  const h = await headers();
  return (h.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
}

export async function quoteTryAction(
  eventKey: string,
  counts: number[],
  pv?: string | null,
): Promise<ReturnType<typeof quoteTry> | { error: string }> {
  if (typeof eventKey !== 'string' || !(await checkPublicEventKey(eventKey, typeof pv === 'string' ? pv : null))) {
    return { error: 'このページでは計算できません。' };
  }
  if (!(await checkRateLimit(`bw6:quote:${await ip()}`, ...RECITAL_RATE.precheck))) {
    return { error: RECITAL_MSG.rate };
  }
  if (!Array.isArray(counts) || counts.length < 1 || counts.length > MAX_PEOPLE) {
    return { error: '人数は1〜5人で選択してください。' };
  }
  const max = (await getRecitalSettings(eventKey)).max_works_per_person;
  if (!counts.every((c) => Number.isInteger(c) && c >= 0 && c <= max)) {
    return { error: `お1人の作品数は0〜${max}で選択してください。` };
  }
  const rules = await listFeeRules(eventKey);
  if (rules.length === 0) return { error: '準備中です' };
  try {
    return quoteTry(rules, counts);
  } catch {
    return { error: '計算できませんでした。入力内容をご確認ください。' };
  }
}
