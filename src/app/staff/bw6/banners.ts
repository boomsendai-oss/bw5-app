// BW6 発表会のスタッフの最初の画面の、本番の帯を出すかどうか（純関数）。
// 支払いは時刻の鍵 pay_open_at とボタンの鍵 pay_ok_at が両方そろって開く（K224）ので、payGate が open でなければ帯を出す。
import { payGate, type RecitalSettings } from '@/lib/recital';

// remindPaused（段階2 Task 17）は「催促を止める」を押している間。本番でも試しでも出す（発表会ごとの止め）。
export function liveBanners(s: RecitalSettings, nowMs: number = Date.now()): { suspended: boolean; payNotOpen: boolean; remindPaused: boolean } {
  return { suspended: s.suspended, payNotOpen: payGate(s, nowMs) !== 'open', remindPaused: s.remind_paused };
}
