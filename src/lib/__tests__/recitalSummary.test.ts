// BW6 発表会（段階2 Task 4）の週1回のまとめ（recitalSummary.ts・純）の試験。
// 文の並びは設計書 7-8 の見本（4415〜4436行）＋7-5・7-7 の足した行。名前・メールは入らない（件数と整理番号だけ）。
import { describe, it, expect } from 'vitest';
import { parseRecitalSettings } from '../recital';
import { buildWeeklySummary, isSummaryMorning, type SummaryFacts } from '../recitalSummary';
import { instructorAskLines } from '../recitalInstructor';

const base: SummaryFacts = { dateJst: '2026-12-21', going: 42, goal: 150, paidPeople: 30, unpaidPeople: 12, attention: 3, reviewMoney: 2,
  newEntries: 18, changes: 4, manualRows: 1, refundTodoCount: 1, refundTodoAmount: 3000, auditDue: false, auditDone: false, overdueRefs: [],
  failedMails: 0, unopenedHouseholds: null, rosterFixWarn: null, outputsLines: [], askLines: [] };
const U = { home: 'https://app.example.com/staff/bw6', bank: 'https://app.example.com/staff/bw6/bank', money: 'https://app.example.com/staff/bw6/money', import: 'https://app.example.com/staff/bw6/bank/import', entries: 'https://app.example.com/staff/bw6/entries' };
const lines = (f: Partial<SummaryFacts>) => buildWeeklySummary({ ...base, ...f }, U).text.split('\n');

describe('buildWeeklySummary', () => {
  it('件名', () => { expect(buildWeeklySummary(base, U).subject).toBe('【BOOM】BW6 今週のまとめ（12月21日）'); });

  it('見本の並び（12/21）', () => {
    expect(buildWeeklySummary(base, U).text).toBe([
      '出る人 42人（目標150）', 'お支払いずみ 30人 ／ まだ 12人', `見てほしいこと 3件　${U.home}`, `　見てほしい入金 2件　${U.bank}`,
      '', 'この7日の動き', '　申込 18件／変更 4件', `　手で入れた入金・手で変えた特別な料金 1件　${U.money}?tab=manual`,
      `返金の待ち　1件・3,000円　${U.money}`, '今週、イントラに貼る文はありません。', '', '受信箱に、戻ってきたメールが無いか、見てください。',
    ].join('\n'));
  });

  it('0件の行は出ない（見てほしい入金・手で入れた入金・返金の待ち・届かなかったメール）', () => {
    expect(buildWeeklySummary({ ...base, reviewMoney: 0, manualRows: 0, refundTodoCount: 0, refundTodoAmount: 0, failedMails: 0 }, U).text).toBe([
      '出る人 42人（目標150）', 'お支払いずみ 30人 ／ まだ 12人', `見てほしいこと 3件　${U.home}`,
      '', 'この7日の動き', '　申込 18件／変更 4件',
      '今週、イントラに貼る文はありません。', '', '受信箱に、戻ってきたメールが無いか、見てください。',
    ].join('\n'));
  });

  it('見てほしいこと・申込・変更は0件でも出す（何もしなくてよい週が分かるように）', () => {
    const l = lines({ attention: 0, newEntries: 0, changes: 0 });
    expect(l).toContain(`見てほしいこと 0件　${U.home}`);
    expect(l).toContain('　申込 0件／変更 0件');
  });

  it('届かなかったメールがある週・1/25 の週の開いていない世帯（見本の終わりに足す）', () => {
    const l = lines({ failedMails: 2, unopenedHouseholds: 5 });
    expect(l).toContain(`届かなかったメール 2件　${U.entries}`);
    expect(l).toContain('メールもマイページも開いていない世帯 5件');
    // 返金の待ちより後・受信箱の1行より前
    expect(l.indexOf(`届かなかったメール 2件　${U.entries}`)).toBeGreaterThan(l.indexOf(`返金の待ち　1件・3,000円　${U.money}`));
    expect(l.indexOf('メールもマイページも開いていない世帯 5件')).toBeGreaterThan(l.indexOf(`届かなかったメール 2件　${U.entries}`));
    expect(l.at(-1)).toBe('受信箱に、戻ってきたメールが無いか、見てください。');
  });

  it('開いていない世帯が0件でも、1/25 の週（null でない）は出す', () => {
    expect(lines({ unopenedHouseholds: 0 })).toContain('メールもマイページも開いていない世帯 0件');
    expect(lines({}).some((x) => x.startsWith('メールもマイページも'))).toBe(false);
  });

  it('総点検がまだ（bank_audit_on 以後で済んでいない週だけ）・済んだら期限を過ぎても未払いの世帯', () => {
    expect(lines({ auditDue: true })).toContain(`総点検がまだです。　${U.import}`);
    expect(lines({ auditDue: false }).some((x) => x.startsWith('総点検'))).toBe(false);
    const done = lines({ auditDue: true, auditDone: true, overdueRefs: ['1003', '1007'] });
    expect(done.some((x) => x.startsWith('総点検'))).toBe(false);
    expect(done).toContain(`期限を過ぎても未払いの世帯 2件（1003・1007）　${U.money}`);
    expect(lines({ auditDue: true, auditDone: true, overdueRefs: [] }).some((x) => x.startsWith('期限を過ぎても'))).toBe(false);
    // 総点検の行は見本の位置（返金の待ちのあと、イントラの行の前）
    const l = lines({ auditDue: true });
    expect(l.indexOf(`総点検がまだです。　${U.import}`)).toBe(l.indexOf('今週、イントラに貼る文はありません。') - 1);
  });

  it('名簿を固める日の前の月曜：総点検が済んでいれば件数と日付・済んでいなければ代わりに「総点検がまだです」', () => {
    const warn = { on: '2027-03-01', count: 4 };
    expect(lines({ auditDue: true, auditDone: true, rosterFixWarn: warn })).toContain('期限を過ぎても未払いの世帯が、まだ 4世帯。名簿を固める日は 3月1日（月）です');
    const notDone = lines({ auditDue: false, auditDone: false, rosterFixWarn: warn });
    expect(notDone.some((x) => x.startsWith('期限を過ぎても未払いの世帯が'))).toBe(false);
    expect(notDone.filter((x) => x === `総点検がまだです。　${U.import}`)).toHaveLength(1);
  });

  it('作る物の行（outputsLines）・頼みごとの文（askLines）があればその行（イントラの「ありません」の行は出ない）', () => {
    const l = lines({ outputsLines: ['今週、確定を押す物：進行表'], askLines: ['（頼みごとの文）'] });
    expect(l).toContain('今週、確定を押す物：進行表');
    expect(l).toContain('（頼みごとの文）');
    expect(l).not.toContain('今週、イントラに貼る文はありません。');
    expect(l.indexOf('（頼みごとの文）')).toBeGreaterThan(l.indexOf('今週、確定を押す物：進行表'));
  });

  it('名前やメールの形の文字が入らない', () => {
    const t = buildWeeklySummary({ ...base, failedMails: 3, unopenedHouseholds: 2, auditDue: true, auditDone: true, overdueRefs: ['1001'],
      rosterFixWarn: { on: '2027-03-01', count: 1 } }, U).text;
    expect(t).not.toMatch(/@|様/);
  });
});

describe('isSummaryMorning', () => {
  const s = parseRecitalSettings([{ key: 'entry_open_at', value: '2026-12-15 12:00' }, { key: 'bank_close_on', value: '2027-03-31' }]);
  it('12/21（月）は true', () => { expect(isSummaryMorning('2026-12-21 08:20', s)).toBe(true); });
  it('12/14（月）は false（受付の前）', () => { expect(isSummaryMorning('2026-12-14 08:20', s)).toBe(false); });
  it('12/22（火）は false', () => { expect(isSummaryMorning('2026-12-22 08:20', s)).toBe(false); });
  it('3/29（月）は true・4/5（月）は false（bank_close_on の後）', () => {
    expect(isSummaryMorning('2027-03-29 08:20', s)).toBe(true);
    expect(isSummaryMorning('2027-04-05 08:20', s)).toBe(false);
  });
});

describe('週のまとめのイントラに貼る文（Task 24）', () => {
  it('期限が近い週は instructorAskLines の文が入る・無い週は「ありません」', () => {
    const askLines = instructorAskLines([{ title: '自分のTシャツのサイズ', dueOn: '2027-01-31' }], '2027-01-25');
    const l = lines({ dateJst: '2027-01-25', askLines });
    expect(l).toContain('おつかれさまです。今週の締切は1つです。①自分のTシャツのサイズ（1/31（日）まで）。決まってる分だけでOKです。入れる所は、それぞれのノートのURLからどうぞ');
    expect(l).not.toContain('今週、イントラに貼る文はありません。');
    expect(lines({ askLines: instructorAskLines([{ title: '自分のTシャツのサイズ', dueOn: '2027-01-31' }], '2027-01-18') })).toContain('今週、イントラに貼る文はありません。');
  });
});
