import { describe, it, expect } from 'vitest';
import {
  buildAlertLines,
  buildChangeLines,
  buildHeadlineLines,
  isLineFriendDrop,
  buildWatchLines,
  formatWeeklyReport,
  lastFullWeek,
  mdLabel,
  type WeeklyReportInput,
} from '../weeklyReport';

function baseInput(over: Partial<WeeklyReportInput> = {}): WeeklyReportInput {
  return {
    week_start: '2026-07-20',
    week_end: '2026-07-26',
    members_now: 172,
    this_week: { new_signups: 2, churned: 1, trials: 4, trial_bookings: 4, line_new: 7 },
    prev_week: { new_signups: 1, churned: 1, trials: 2, trial_bookings: 2, line_new: 5 },
    year_month: '2026-07',
    prev_year_month: '2026-06',
    revenue: {
      core: 1_200_000,
      breakdown: { plan: 1_000_000, ticket: 150_000, enrollment_fee: 50_000, other: 0 },
      prev_to_date: 1_100_000,
      prev_full: 1_180_000,
      data_available: true,
    },
    profit: {
      operating_profit: 300_000,
      profit_margin: 25,
      revenue: 1_200_000,
      payroll: 600_000,
      studio: 200_000,
      expenses_total: 900_000,
      expense_breakdown: { 広告費: 30_000, システム費: 20_000, 通信費: 0, 備品: 0, その他: 50_000 },
      profit_confirmed: true,
      missing_sources: [],
      provisional_sources: [],
    },
    entry: { trials_month: 12, ad_spend_month: 30_000, ad_cost_ga4: null },
    state: {
      bottlenecks: ['マル経: 原子さんへ面談日程返信'],
      deadlines: [{ date: '2026-08-16', title: 'バイブス多賀城 出演チーム選定', owner: 'KEIKO' }],
      available: true,
    },
    traffic: { this_week: null, prev_week: null },
    seo: null,
    trial_cvr: null,
    plan_movement: null,
    insights_url: 'https://bw5-app.vercel.app/staff/insights',
    ...over,
  };
}

describe('lastFullWeek', () => {
  it('月曜に実行すると前週の月〜日を返す', () => {
    expect(lastFullWeek('2026-07-27')).toEqual({ start: '2026-07-20', end: '2026-07-26' });
  });

  it('日曜に手動実行しても「直近で終わった週」を返す(途中の週を確定値にしない)', () => {
    // 2026-07-26 は日曜。今週(7/20-7/26)はまだ当日なので前週(7/13-7/19)。
    expect(lastFullWeek('2026-07-26')).toEqual({ start: '2026-07-13', end: '2026-07-19' });
  });

  it('週の途中(木曜)でも前週の月〜日を返す', () => {
    expect(lastFullWeek('2026-07-23')).toEqual({ start: '2026-07-13', end: '2026-07-19' });
  });

  it('年またぎでも壊れない(2026-01-05は月曜 → 前週は12/29〜1/4)', () => {
    expect(lastFullWeek('2026-01-05')).toEqual({ start: '2025-12-29', end: '2026-01-04' });
  });
});

describe('mdLabel', () => {
  it('曜日はTZに依存しない', () => {
    expect(mdLabel('2026-07-20')).toBe('7/20(月)');
    expect(mdLabel('2026-07-26')).toBe('7/26(日)');
  });
});

describe('buildChangeLines', () => {
  it('純増の変化を事実として書く', () => {
    const lines = buildChangeLines(baseInput());
    expect(lines[0]).toContain('±0人 → +1人');
  });

  it('退会が3人以上なら警告し、理由は「確認したい」に留める(断定しない)', () => {
    const lines = buildChangeLines(
      baseInput({ this_week: { new_signups: 1, churned: 3, trials: 4, trial_bookings: 4, line_new: 7 } })
    );
    const warn = lines.find((l) => l.includes('退会が3人と多め'));
    expect(warn).toBeDefined();
    expect(warn).toContain('確認したい');
  });

  it('体験0件を警告する', () => {
    const lines = buildChangeLines(
      baseInput({ this_week: { new_signups: 0, churned: 0, trials: 0, trial_bookings: 0, line_new: 1 } })
    );
    expect(lines.some((l) => l.includes('体験申込が0件'))).toBe(true);
  });

  it('利益未確定の月は黒字赤字を断定しない', () => {
    const i = baseInput();
    i.profit.profit_confirmed = false;
    i.profit.missing_sources = ['給与'];
    i.profit.operating_profit = -50_000;
    const lines = buildChangeLines(i);
    expect(lines.some((l) => l.includes('利益は未確定'))).toBe(true);
    expect(lines.some((l) => l.includes('営業利益がマイナス'))).toBe(false);
  });
});

describe('buildWatchLines', () => {
  it('締切とTARO判断待ちを並べる', () => {
    const lines = buildWatchLines(baseInput());
    expect(lines[0]).toContain('[締切 8/16(日)]');
    expect(lines[1]).toContain('[TARO判断待ち]');
  });

  it('STATEを読めなかったときは「未取得」と明記する(空で誤魔化さない)', () => {
    const lines = buildWatchLines(
      baseInput({ state: { bottlenecks: [], deadlines: [], available: false } })
    );
    expect(lines[0]).toContain('読み取れなかった');
  });

  it('締切も判断待ちも無ければ「ありません」と書く', () => {
    const lines = buildWatchLines(
      baseInput({ state: { bottlenecks: [], deadlines: [], available: true } })
    );
    expect(lines[0]).toContain('ありません');
  });
});

describe('formatWeeklyReport', () => {
  it('件名に対象週が入る', () => {
    expect(formatWeeklyReport(baseInput()).subject).toBe('【BOOM 週次経営レポート】7/20(月)〜7/26(日)');
  });

  it('営業利益は算出根拠つきで書く', () => {
    const { text } = formatWeeklyReport(baseInput());
    expect(text).toContain('営業利益: ¥300,000（利益率 25.0%）');
    expect(text).toContain('= 売上 ¥1,200,000 − 給与 ¥600,000 − スタジオ料 ¥200,000 − 経費 ¥100,000');
    expect(text).toContain('/staff/insights の「収益性」と同じ計算');
  });

  it('給与・スタジオ料が未取込の月は営業利益の金額を見出しに出さない(売上と同額を黒字と誤読させない)', () => {
    const i = baseInput();
    i.profit.profit_confirmed = false;
    i.profit.missing_sources = ['給与', 'スタジオ料', '経費'];
    i.profit.payroll = 0;
    i.profit.studio = 0;
    i.profit.expenses_total = 0;
    i.profit.operating_profit = 1_200_000;
    const { text } = formatWeeklyReport(i);
    expect(text).toContain('営業利益: 算出できません（給与・スタジオ料・経費 が未取込のため）');
    expect(text).not.toContain('営業利益: ¥1,200,000');
    expect(text).not.toContain('利益率');
  });

  it('欠けているのが経費だけなら参考値として金額を出す', () => {
    const i = baseInput();
    i.profit.profit_confirmed = false;
    i.profit.missing_sources = ['経費'];
    const { text } = formatWeeklyReport(i);
    expect(text).toContain('営業利益: ¥300,000（参考値）');
    expect(text).toContain('経費 が未取込のため');
  });

  it('広告費が未計上の月はCPAを0円と書かず「未計測」にする', () => {
    const i = baseInput({ entry: { trials_month: 12, ad_spend_month: null, ad_cost_ga4: null } });
    const { text } = formatWeeklyReport(i);
    expect(text).toContain('広告費（2026-07）: 未計測');
    expect(text).not.toContain('体験1件あたり: ¥0');
  });

  it('当月の課金が未取込なら売上を0円と断定しない', () => {
    const i = baseInput();
    i.revenue.data_available = false;
    const { text } = formatWeeklyReport(i);
    expect(text).toContain('未計測: 当月の課金記録がまだ取り込まれていません');
  });

  it('在籍数が取れないときは0人と書かない', () => {
    const { text } = formatWeeklyReport(baseInput({ members_unavailable: true, members_now: 0 }));
    expect(text).toContain('現在の在籍: 未計測');
  });

  it('GA4の実広告費が取れたらそちらを使い、基準を明記する', () => {
    const { text } = formatWeeklyReport(
      baseInput({
        entry: { trials_month: 12, ad_spend_month: 30_000, ad_cost_ga4: { amount: 26_700, currency: 'JPY', clicks: 412 } },
      })
    );
    expect(text).toContain('GA4実費用）: ¥26,700（クリック 412回）');
    expect(text).toContain('体験1件あたり: ¥2,225');
    expect(text).not.toContain('経費計上ベース');
  });

  it('GA4の通貨がJPYでないときは通貨コードを併記し、円と誤認させない', () => {
    const { text } = formatWeeklyReport(
      baseInput({
        entry: { trials_month: 12, ad_spend_month: null, ad_cost_ga4: { amount: 160.54, currency: 'USD', clicks: 100 } },
      })
    );
    expect(text).toContain('USD 160.54');
    expect(text).toContain('通貨が USD のままです');
  });

  it('LINE追加の数え方の但し書きを必ず入れる(誤読防止)', () => {
    const { text } = formatWeeklyReport(baseInput());
    expect(text).toContain('日次同期で新しく現れた友だちの数');
  });
});

describe('サイト流入チャネル(GA4)', () => {
  it('今週と先週のセッション数を併記して上位チャネルを出す', () => {
    const i = baseInput({
      traffic: {
        this_week: {
          total: 120,
          channels: [
            { channel: 'Organic Search', sessions: 60, users: 50 },
            { channel: 'Direct', sessions: 30, users: 28 },
            { channel: 'Organic Social', sessions: 20, users: 18 },
            { channel: 'Paid Search', sessions: 10, users: 9 },
          ],
        },
        prev_week: {
          total: 90,
          channels: [
            { channel: 'Organic Search', sessions: 40, users: 30 },
            { channel: 'Direct', sessions: 35, users: 30 },
          ],
        },
      },
    });
    const { text } = formatWeeklyReport(i);
    expect(text).toContain('サイト流入（GA4セッション数）: 計120（先週 90）');
    expect(text).toContain('検索(自然): 60（先週 40）');
    expect(text).toContain('直接: 30（先週 35）');
    expect(text).toContain('SNS: 20');
    expect(text).toContain('検索(広告): 10');
  });

  it('取得できない週は未計測と明記する', () => {
    const { text } = formatWeeklyReport(baseInput({ traffic: { this_week: null, prev_week: null } }));
    expect(text).toContain('サイト流入（GA4）: 未計測');
  });
});

describe('SEO欄(GSC)', () => {
  it('順位差分・新規クエリ・上位ページを描画する', () => {
    const { text } = formatWeeklyReport(
      baseInput({
        seo: {
          keywords: [
            { query: '長町 ダンス', position: 5.9, prev_position: 8.2, impressions: 90, clicks: 2 },
            { query: '仙台 ダンススクール', position: 11.0, prev_position: 11.0, impressions: 17, clicks: 0 },
            { query: '七ヶ浜 ダンス', position: null, prev_position: null, impressions: 0, clicks: 0 },
            { query: 'ダンス 何歳から', position: 9.0, prev_position: null, impressions: 31, clicks: 1 },
          ],
          new_queries: [{ query: '仙台 ダンス 大人 初心者', impressions: 6, position: 12 }],
          top_pages: [{ page: '/blog/dance-school-cost-guide/', clicks: 9, impressions: 300 }],
          totals: { clicks: 45, impressions: 1200 },
          measured_on: '2026-09-06',
          prev_measured_on: '2026-08-30',
        },
      })
    );
    expect(text).toContain('■ SEO（Google検索・直近28日平均）');
    expect(text).toContain('長町 ダンス: 5.9位（↑+2.3） クリック2');
    expect(text).toContain('仙台 ダンススクール: 11.0位（→）');
    expect(text).toContain('七ヶ浜 ダンス: 圏外');
    expect(text).toContain('ダンス 何歳から: 9.0位（前回 圏外→NEW） クリック1');
    expect(text).toContain('サイト全体: クリック45 / 表示1200');
    expect(text).toContain('「仙台 ダンス 大人 初心者」(表示6・12位)');
    expect(text).toContain('/blog/dance-school-cost-guide/: クリック9 / 表示300');
  });

  it('データが無ければ未計測と出す', () => {
    const { text } = formatWeeklyReport(baseInput({ seo: null }));
    expect(text).toContain('■ SEO（Google検索・直近28日平均）');
    expect(text).toContain('未計測（GSC取込のデータがまだありません）');
  });
});

describe('体験→入会CVR欄', () => {
  it('確定と暫定を区別して表示する', () => {
    const { text } = formatWeeklyReport(
      baseInput({
        trial_cvr: {
          months: [
            { month: '2026-06', trials: 17, cancelled: 3, enrolled: 8, settled: true },
            { month: '2026-07', trials: 12, cancelled: 3, enrolled: 3, settled: true },
            { month: '2026-08', trials: 13, cancelled: 2, enrolled: 5, settled: false },
          ],
        },
      })
    );
    expect(text).toContain('■ 体験→入会CVR（分母はキャンセル除外）');
    expect(text).toContain('2026-06: 57%（8/14人・確定）');
    expect(text).toContain('2026-07: 33%（3/9人・確定）');
    expect(text).toContain('2026-08: 45%（5/11人・暫定・今後上がる）');
    expect(text).toContain('「暫定」の月を確定値として判断しないこと');
  });
});

describe('プランの動き欄', () => {
  it('実請求額の前月比・プラン別人数・変更手続き件数・休会人数を出す', () => {
    const { text } = formatWeeklyReport(
      baseInput({
        plan_movement: {
          month: '2026-12', prev_month: '2026-11',
          plan_revenue: 930000, prev_plan_revenue: 839600,
          plans: [{ name: '受け放題', count: 22, amount: 345400 }, { name: '60分4回', count: 40, amount: 268000 }],
          change_fees_this_week: 5, change_fees_prev_week: 1, change_fees_month: 9, on_leave: 4,
        },
      })
    );
    expect(text).toContain('■ プランの動き（値上げの離脱はここに出る）');
    expect(text).toContain('月謝プラン実請求額（2026-12 当月累計）: ¥930,000（前月の同日まで ¥839,600）');
    expect(text).toContain('受け放題 22人 / 60分4回 40人');
    expect(text).toContain('プラン変更・休会の手続き: 今週 5件（先週 1件）／当月 9件');
    expect(text).toContain('休会中: 4人');
  });

  it('アップセル・ダウンセルの行を出す', () => {
    const { text } = formatWeeklyReport(
      baseInput({
        plan_movement: {
          month: '2026-12', prev_month: '2026-11', plan_revenue: 1, prev_plan_revenue: 1, plans: [],
          change_fees_this_week: 0, change_fees_prev_week: 0, change_fees_month: 0, on_leave: 0,
          upsell: {
            months: [
              { month: '2026-11', compared: 140, up: 1, down: 2, up_yen: 1400, down_yen: -13800, moves: [{ move: '受け放題→90分4回', count: 1 }] },
              { month: '2026-12', compared: 177, up: 4, down: 2, up_yen: 15600, down_yen: -13800, moves: [] },
            ],
          },
        },
      })
    );
    expect(text).toContain('2026-11: ↑1人 +¥1,400 / ↓2人 −¥13,800 → 差し引き −¥12,400');
    expect(text).toContain('受け放題→90分4回 1人');
    expect(text).toContain('直近2か月: ↑5人 / ↓4人 → 毎月の売上 −¥10,600');
  });
});

describe('computeUpsell', () => {
  it('前の月と段を比べ、入会月は数えない', async () => {
    const { computeUpsell } = await import('../weeklyMetrics');
    const r = (k: string, n: string) => ({ kaiin_no: k, product_name: n, billing_date: '2026-10-20' });
    const out = computeUpsell([
      r('1', 'チケット会員 月会費 (202610)x1'), r('1', 'マンスリーレギュラー / 月謝4回(90分) 月会費 (202611)x1'),
      r('2', 'マンスリーレギュラー / 受け放題（90分） 月会費 (202610)x1'), r('2', 'マンスリーレギュラー / 月謝4回(90分) 月会費 (202611)x1'),
      r('3', 'マンスリーレギュラー / 月謝4回(60分) 月会費 (202611)x1'),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ month: '2026-11', compared: 2, up: 1, down: 1, up_yen: 8100, down_yen: -7600 });
  });
});

describe('冒頭3行と見張り(2026-11-13)', () => {
  const headlineInput = () =>
    baseInput({
      this_week: { new_signups: 2, churned: 1, trials: 4, trial_bookings: 9, line_new: 7 },
      prev_week: { new_signups: 1, churned: 1, trials: 2, trial_bookings: 6, line_new: 5 },
      trial_cvr: {
        months: [
          { month: '2026-05', trials: 12, cancelled: 2, enrolled: 4, settled: true },
          { month: '2026-06', trials: 14, cancelled: 4, enrolled: 5, settled: true },
          { month: '2026-07', trials: 10, cancelled: 0, enrolled: 2, settled: false },
        ],
      },
      year_month: '2026-08',
      prev_year_month: '2026-07',
      headline: {
        trial_bookings_month: 20,
        trial_bookings_prev_month_to_date: 15,
        confirmed_profit: { month: '2026-06', operating_profit: 250_000, prev_month: '2026-05', prev_operating_profit: 300_000 },
      },
    });

  it('冒頭の3行が「体験の予約／体験→入会の率／営業利益(確定月)」の順に並ぶ', () => {
    const lines = formatWeeklyReport(headlineInput()).text.split('\n');
    expect(lines[2]).toBe('① 体験の予約: 今週 9件（前週 6件 ↑+3）／8月累計 20件（7月の同じ日まで 15件 ↑+5）');
    expect(lines[3]).toBe('② 体験→入会の率: 6月 50%（確定・5月 40% ↑+10pt）／7月 20%（暫定・これから上がる）');
    expect(lines[4]).toMatch(/^③ 営業利益（確定月）: 6月 .*250,000（5月 .*300,000 ↓−.*50,000）$/);
  });

  it('月曜1日の実行では、累計は対象週の月(前月)で数えて表示する', () => {
    const i = headlineInput();
    i.headline!.trial_bookings_ym = '2026-07';
    expect(buildHeadlineLines(i)[0]).toContain('7月累計 20件（6月の同じ日まで 15件');
  });

  it('当月の暫定率は出さない(途中で極端に低く出るため)', () => {
    const i = headlineInput();
    i.year_month = '2026-07';
    expect(buildHeadlineLines(i)[1]).toBe('② 体験→入会の率: 6月 50%（確定・5月 40% ↑+10pt）');
  });

  it('確定月でも仮の項目があれば注記する', () => {
    const i = headlineInput();
    i.headline!.confirmed_profit!.provisional = ['スタジオ料'];
    expect(buildHeadlineLines(i)[2]).toMatch(/※スタジオ料は仮の金額$/);
  });

  it('確定月が無いときはそう書く(金額を出さない)', () => {
    const i = headlineInput();
    i.headline!.confirmed_profit = null;
    expect(buildHeadlineLines(i)[2]).toContain('確定した月がありません');
  });

  it('headline が無い旧入力では冒頭3行を出さない', () => {
    expect(buildHeadlineLines(baseInput())).toEqual([]);
    expect(formatWeeklyReport(baseInput()).text).not.toContain('① 体験の予約');
  });

  it('経費の取り込みが7日以上止まると警告、6日なら出さない', () => {
    const base = { expense_last_import_on: '2026-07-18', studio_provisional_months: [], line_friends: null };
    expect(buildAlertLines(baseInput({ alerts: { ...base, expense_stale_days: 7 } }))[0]).toContain('経費の取り込みが7日止まっています');
    expect(buildAlertLines(baseInput({ alerts: { ...base, expense_stale_days: 6 } }))).toEqual([]);
  });

  it('スタジオ代が仮の月を並べる', () => {
    const a = buildAlertLines(
      baseInput({ alerts: { expense_stale_days: 0, expense_last_import_on: null, studio_provisional_months: ['2026-06', '2026-07'], line_friends: null } })
    );
    expect(a[0]).toContain('スタジオ代が仮の金額のままの月: 6月・7月');
  });

  it('LINE友だちの急減は「5人以上かつ3%以上」で警告', () => {
    expect(isLineFriendDrop(485, 500)).toBe(true); // 15人=3%
    expect(isLineFriendDrop(95, 100)).toBe(true); // 小さい母数でも最低5人
    expect(isLineFriendDrop(486, 500)).toBe(false);
    expect(isLineFriendDrop(97, 100)).toBe(false); // 3%でも5人未満は出さない
    expect(isLineFriendDrop(970, 1000)).toBe(true); // 30人=3%
    expect(isLineFriendDrop(971, 1000)).toBe(false);
    expect(isLineFriendDrop(510, 500)).toBe(false);
    const a = buildAlertLines(
      baseInput({
        alerts: {
          expense_stale_days: 0,
          expense_last_import_on: null,
          studio_provisional_months: [],
          line_friends: { now: 480, now_on: '2026-07-26', prev: 500, prev_on: '2026-07-19' },
        },
      })
    );
    expect(a[0]).toContain('500人（7/19(日)）→ 480人（7/26(日)）、20人減');
  });
});
