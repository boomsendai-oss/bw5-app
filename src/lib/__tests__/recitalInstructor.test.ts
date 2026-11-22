// BW6 発表会（段階2 Task 13）のイントラの鍵まわりの純関数（recitalInstructor.ts）の試験。
// URL・頼みごとの期限・貼る文3（設計書 7-10）・担当の並び・鍵の種類。名前は架空の字だけ。
import { describe, it, expect } from 'vitest';
import {
  askAnswerKey, askDueOn, askListOf, askNowCount, dueDateLabel, dueLabel, instructorAskLines, instructorDuePlan, isLinkPreviewAgent, linkKindOf, passedNoticeOf, pasteText3, recitalInstructorUrl, rosterOf, rosterTotals, sortInstructorRows,
  type InstructorRow, type RosterCastRow,
} from '../recitalInstructor';

describe('recitalInstructorUrl', () => {
  it('recitalInstructorUrl の形', () => { expect(recitalInstructorUrl('abc')).toBe('https://event.boom-sendai.com/bw6/i?t=abc'); });
});

describe('askDueOn', () => {
  it('askDueOn：due_on 優先・offset は本番の日から・両方無ければ null', () => {
    expect(askDueOn({ due_on: '2027-02-21', due_offset_days: 10 }, '2027-04-11')).toBe('2027-02-21');
    expect(askDueOn({ due_on: null, due_offset_days: 10 }, '2027-04-11')).toBe('2027-04-01');
    expect(askDueOn({ due_on: null, due_offset_days: 0 }, '2027-04-11')).toBe('2027-04-11');
    expect(askDueOn({ due_on: null, due_offset_days: 41 }, '2027-04-11')).toBe('2027-03-01');
    expect(askDueOn({ due_on: null, due_offset_days: null }, '2027-04-11')).toBeNull();
    expect(askDueOn({ due_on: '', due_offset_days: null }, '2027-04-11')).toBeNull();
    // 本番の日が読めない（発表会が無い）時は、offset からは出さない
    expect(askDueOn({ due_on: null, due_offset_days: 10 }, '')).toBeNull();
    expect(askDueOn({ due_on: '2027-02-21', due_offset_days: null }, '')).toBe('2027-02-21');
  });
});

describe('pasteText3', () => {
  it('pasteText3：設計書 7-10 の文3のとおり（名前と URL が入る）', () => {
    expect(pasteText3('試験', 'https://event.boom-sendai.com/bw6/i?t=abc')).toBe([
      '試験さん用のURLです。',
      '',
      'https://event.boom-sendai.com/bw6/i?t=abc',
      '',
      '自分の作品の名簿と、お願いしたい物と期限が、ここで見られます。',
      '名簿には、申し込んだ人が「出る／迷っている」で出ます。人数は、1/31（日）まで動きます。',
      'このURLは試験さん専用です。ほかの方には渡さないでください。',
      '',
      '迷うことがあったら、いつでもLINEください。',
    ].join('\n'));
  });
});

const row = (displayName: string, codes: string[]): InstructorRow => ({
  linkId: null, instructorId: null, displayName, linkKind: 'instructor',
  works: codes.map((c, i) => ({ workId: i + 1, workCode: c, title: `${c}の作品` })), lastOpenedAt: null, hasLink: false,
});

describe('sortInstructorRows', () => {
  it('担当の作品の番号の若い順・作品の無い人は後ろで名前の順・作品も番号の順', () => {
    const out = sortInstructorRows([row('か', []), row('い', ['W05', 'W02']), row('あ', []), row('う', ['W03'])]);
    expect(out.map((r) => r.displayName)).toEqual(['い', 'う', 'あ', 'か']);
    expect(out[0].works.map((w) => w.workCode)).toEqual(['W02', 'W05']);
  });
});

describe('linkKindOf', () => {
  it('イントラの id があれば instructor・無ければ作品が全部ゲストなら guest・全部ダンス部なら club・ほかは instructor', () => {
    expect(linkKindOf(true, ['guest'])).toBe('instructor');
    expect(linkKindOf(false, ['guest', 'guest'])).toBe('guest');
    expect(linkKindOf(false, ['club'])).toBe('club');
    expect(linkKindOf(false, ['guest', 'class'])).toBe('instructor');
    expect(linkKindOf(false, [])).toBe('instructor');
  });
});

describe('askAnswerKey', () => {
  it('ask_id・work_id・instructor_link_id（空は 0）', () => {
    expect(askAnswerKey(3, null, 12)).toBe('3:0:12');
    expect(askAnswerKey(1, 5, null)).toBe('1:5:0');
  });
});

// ---------- Task 14：イントラのページ ----------

let pid = 0;
const cast = (workId: number, o: Partial<RosterCastRow> & { lastName: string }): RosterCastRow => ({
  personId: ++pid, workId, castStatus: 'in', castSort: null, householdStatus: 'active', personStatus: 'active',
  firstName: null, displayName: null, lastKana: null, firstKana: null, birthday: null, ...o,
});

describe('rosterOf', () => {
  it('rosterOf：in と maybe だけ・out と passed とまとめた世帯の人は出ない・並び', () => {
    const works = [{ workId: 2, workCode: 'W05', title: '五の作品' }, { workId: 1, workCode: 'W02', title: '二の作品' }, { workId: 3, workCode: 'W07', title: '七の作品' }];
    const casts: RosterCastRow[] = [
      cast(1, { lastName: '試験', firstName: '小三', lastKana: 'シケン', firstKana: 'ショウサン', birthday: '2017-06-01' }),
      cast(1, { lastName: '試験', firstName: '小一', lastKana: 'シケン', firstKana: 'ショウイチ', birthday: '2019-06-01', castStatus: 'maybe' }),
      cast(1, { lastName: '試験', firstName: 'イ', lastKana: 'シケン', firstKana: 'イ', birthday: '2017-07-01' }),
      cast(1, { lastName: '試験', firstName: '先頭', lastKana: 'シケン', firstKana: 'ン', birthday: '2010-06-01', castSort: 1 }),
      cast(1, { lastName: '試験', firstName: '不明', lastKana: 'シケン', firstKana: 'ア' }),
      cast(1, { lastName: '試験', firstName: '本名', displayName: '載せる名', lastKana: 'シケン', firstKana: 'ホ', birthday: '2018-06-01' }),
      cast(1, { lastName: '外れ', firstName: 'とりやめ', castStatus: 'out', birthday: '2017-06-01' }),
      cast(1, { lastName: '外れ', firstName: '見送り', castStatus: 'passed', birthday: '2017-06-01' }),
      cast(1, { lastName: '外れ', firstName: 'まとめ', householdStatus: 'merged', birthday: '2017-06-01' }),
      cast(1, { lastName: '外れ', firstName: '人の消し', personStatus: 'merged', birthday: '2017-06-01' }),
      cast(2, { lastName: '試験', firstName: '五', castStatus: 'maybe', birthday: '2015-06-01' }),
      cast(9, { lastName: 'ほかの', firstName: '作品', birthday: '2015-06-01' }),
    ];
    const out = rosterOf({ works, casts, showDate: '2027-04-11' });
    expect(out.map((w) => w.workCode)).toEqual(['W02', 'W05', 'W07']);
    expect(out[0]).toEqual({
      workCode: 'W02', title: '二の作品', inCount: 5, maybeCount: 1,
      people: [
        { name: '試験 先頭', grade: '高2', status: 'in' },
        { name: '試験 小一', grade: '小2', status: 'maybe' },
        { name: '載せる名', grade: '小3', status: 'in' },
        { name: '試験 イ', grade: '小4', status: 'in' },
        { name: '試験 小三', grade: '小4', status: 'in' },
        { name: '試験 不明', grade: '', status: 'in' },
      ],
    });
    expect(out[1]).toEqual({ workCode: 'W05', title: '五の作品', inCount: 0, maybeCount: 1, people: [{ name: '試験 五', grade: '小6', status: 'maybe' }] });
    expect(out[2]).toEqual({ workCode: 'W07', title: '七の作品', inCount: 0, maybeCount: 0, people: [] });
  });
});

describe('askListOf', () => {
  const ask = (id: number, askNo: number, target: 'work' | 'instructor', dueOn: string | null, dueNote: string | null = null, tentativeOk = false) =>
    ({ id, askNo, target, title: `頼みごと${askNo}`, dueOn, dueOffsetDays: null, dueNote, tentativeOk });
  it('askListOf：期限の近い順・すんだ物はうしろ・期限の無い物はその前', () => {
    const asks = [
      ask(11, 1, 'work', '2026-12-07'),
      ask(12, 2, 'instructor', '2027-01-31'),
      ask(13, 3, 'instructor', null, 'リハの候補日が出てから1週間'),
      ask(14, 4, 'work', '2027-02-21', null, true),
      ask(15, 5, 'work', '2027-02-28', null, true),
      ask(18, 8, 'work', null, 'パンフの入稿日が決まってから'),
      ask(23, 13, 'instructor', '2027-02-21', null, true),
    ];
    const answers = [
      { askId: 11, workId: 1, instructorLinkId: null, status: 'checked' },
      { askId: 11, workId: 2, instructorLinkId: null, status: 'submitted' },
      { askId: 14, workId: 1, instructorLinkId: null, status: 'checked' }, // 作品2がまだ → すんでいない
      { askId: 12, workId: null, instructorLinkId: 5, status: 'todo' },
      { askId: 23, workId: null, instructorLinkId: 99, status: 'checked' }, // ほかの鍵の答え
      { askId: 15, workId: 3, instructorLinkId: null, status: 'checked' }, // ほかの作品の答え
    ];
    const out = askListOf({ asks, answers, workIds: [1, 2], linkId: 5 });
    expect(out.map((a) => a.askNo)).toEqual([2, 4, 13, 5, 3, 8, 1]);
    expect(out.map((a) => a.done)).toEqual([false, false, false, false, false, false, true]);
    expect(out[0]).toEqual({ askNo: 2, title: '頼みごと2', dueOn: '2027-01-31', dueNote: null, done: false, tentativeOk: false, optional: false });
    expect(out[4]).toEqual({ askNo: 3, title: '頼みごと3', dueOn: null, dueNote: 'リハの候補日が出てから1週間', done: false, tentativeOk: false, optional: false });
    expect(out[1].tentativeOk).toBe(true);
  });
  it('askListOf：作品の無い鍵では、作品ごとの頼みごとはすんだにならない・イントラごとはその鍵の答えで決まる', () => {
    const out = askListOf({
      asks: [ask(1, 1, 'work', '2026-12-07'), ask(2, 2, 'instructor', '2027-01-31')],
      answers: [{ askId: 2, workId: null, instructorLinkId: 7, status: 'submitted' }],
      workIds: [], linkId: 7,
    });
    expect(out.map((a) => [a.askNo, a.done])).toEqual([[1, false], [2, true]]);
  });
  it('askListOf：入れなくてもよい頼みごと（required=0）は optional・まだの物は期限の無い物のうしろ（すんだ物の前）', () => {
    const out = askListOf({
      asks: [
        { ...ask(1, 1, 'work', null, 'パンフの入稿の前') },
        { ...ask(2, 2, 'work', '2027-01-10', '決まったら'), required: false },
        { ...ask(7, 7, 'instructor', '2027-02-28') },
        { ...ask(8, 8, 'instructor', null) },
      ],
      answers: [{ askId: 8, workId: null, instructorLinkId: 5, status: 'submitted' }],
      workIds: [1], linkId: 5,
    });
    expect(out.map((a) => [a.askNo, a.done, a.optional])).toEqual([[7, false, false], [1, false, false], [2, false, true], [8, true, false]]);
  });
});

describe('askNowCount', () => {
  it('すんでいない物のうち、いちばん近い期限のくくりの数（期限を過ぎた物もふくむ）', () => {
    const a = (dueOn: string | null, done: boolean) => ({ askNo: 1, title: 'x', dueOn, dueNote: null, done, tentativeOk: false, optional: false });
    // 1/31 のくくり2つ＋過ぎた 12/7 の1つ。2/21 は次のくくり・すんだ物・期限の無い物は数えない
    expect(askNowCount([a('2027-01-31', false), a('2027-01-31', false), a('2027-02-21', false), a('2027-01-10', true), a(null, false), a('2026-12-07', false)], '2026-12-28')).toBe(3);
    // 今日が期限の物も、いちばん近いくくり
    expect(askNowCount([a('2027-01-31', false), a('2027-02-21', false)], '2027-01-31')).toBe(1);
    // 先の期限が無く、過ぎた物だけ
    expect(askNowCount([a('2026-12-07', false), a('2026-12-20', false), a(null, false)], '2027-01-05')).toBe(2);
    expect(askNowCount([a(null, false), a('2027-01-31', true)], '2027-01-05')).toBe(0);
    expect(askNowCount([], '2027-01-31')).toBe(0);
  });
  it('入れなくてもよい頼みごと（optional）は、期限があっても数えない', () => {
    const a = (dueOn: string | null, optional: boolean) => ({ askNo: 1, title: 'x', dueOn, dueNote: null, done: false, tentativeOk: false, optional });
    expect(askNowCount([a('2027-01-31', true), a('2027-02-21', false)], '2027-01-05')).toBe(1);
    expect(askNowCount([a('2026-12-07', true)], '2027-01-05')).toBe(0);
  });
});

describe('dueLabel', () => {
  it('「2/21（日）まで」の形', () => {
    expect(dueLabel('2027-02-21')).toBe('2/21（日）まで');
    expect(dueLabel('2027-01-31')).toBe('1/31（日）まで');
    expect(dueLabel('2027-03-10')).toBe('3/10（水）まで');
  });
});

describe('passedNoticeOf', () => {
  it('締切（change_close_at）の次の日から7日だけ数を返す・ほかは null', () => {
    const close = '2027-01-31 23:59';
    expect(passedNoticeOf(close, '2027-01-31', 3)).toBeNull();
    expect(passedNoticeOf(close, '2027-02-01', 3)).toBe(3);
    expect(passedNoticeOf(close, '2027-02-07', 0)).toBe(0);
    expect(passedNoticeOf(close, '2027-02-08', 3)).toBeNull();
    expect(passedNoticeOf('', '2027-02-01', 3)).toBeNull();
  });
});

describe('rosterTotals', () => {
  it('人の id で数える（2作品に出ても1人）・出る作品が1つでもあれば「出る」・出ない人は数えない', () => {
    const c = (personId: number, workId: number, castStatus: string, householdStatus = 'active') =>
      ({ personId, workId, castStatus, castSort: null, householdStatus, personStatus: 'active', lastName: '試験', firstName: null, displayName: null, lastKana: null, firstKana: null, birthday: null });
    expect(rosterTotals([
      c(1, 10, 'in'), c(1, 11, 'in'),
      c(2, 10, 'maybe'), c(2, 11, 'in'),
      c(3, 10, 'maybe'), c(3, 11, 'maybe'),
      c(4, 10, 'out'), c(5, 10, 'in', 'merged'), c(6, 10, 'passed'),
    ], [10, 11])).toEqual({ inCount: 2, maybeCount: 1 });
    expect(rosterTotals([c(1, 12, 'in')], [10])).toEqual({ inCount: 0, maybeCount: 0 });
  });
});

describe('isLinkPreviewAgent', () => {
  it('URL のプレビューを作りに来る係は true・ふつうのブラウザ・空は false', () => {
    for (const ua of [
      'facebookexternalhit/1.1;line-poker/1.0',
      'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
      'line-poker/1.0',
      'Mozilla/5.0 (compatible; Twitterbot/1.0)',
      'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
      'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
      'WhatsApp/2.23.20.0',
      'TelegramBot (like TwitterBot)',
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    ]) expect(isLinkPreviewAgent(ua)).toBe(true);
    for (const ua of [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.0.0',
      '', null,
    ]) expect(isLinkPreviewAgent(ua)).toBe(false);
  });
});

// ---------- Task 24：イントラへの自動メールと週のまとめの文 ----------

describe('instructorAskLines', () => {
  it('instructorAskLines：7日以内の頼みごとだけ・名前は出ない・文5の形', () => {
    const asks = [
      { title: '仮の音源', dueOn: '2027-02-28' },
      { title: '正式な作品名', dueOn: '2027-02-21' },
      { title: '期限の無い物', dueOn: null },
      { title: '過ぎた物', dueOn: '2027-02-14' },
      { title: '先の物', dueOn: '2027-03-01' },
    ];
    // 2/22（月）：2/28 までの7日（2/22〜2/28）
    expect(instructorAskLines(asks, '2027-02-22')).toEqual([
      'おつかれさまです。今週の締切は1つです。①仮の音源（2/28（日）まで）。決まってる分だけでOKです。入れる所は、それぞれのノートのURLからどうぞ',
    ]);
    // 2/15（月）：2/21 だけ（2/22 からは来週）
    expect(instructorAskLines(asks, '2027-02-15')).toEqual([
      'おつかれさまです。今週の締切は1つです。①正式な作品名（2/21（日）まで）。決まってる分だけでOKです。入れる所は、それぞれのノートのURLからどうぞ',
    ]);
    // 2つある週は期限の順に①②（設計書 1767行の例の形。日は今日から6日あとまでに入るよう 2/26 にした）
    expect(instructorAskLines([{ title: '仮の音源', dueOn: '2027-02-26' }, { title: '正式な作品名', dueOn: '2027-02-21' }], '2027-02-21')).toEqual([
      'おつかれさまです。今週の締切は2つです。①正式な作品名（2/21（日）まで）②仮の音源（2/26（金）まで）。決まってる分だけでOKです。入れる所は、それぞれのノートのURLからどうぞ',
    ]);
    // 無い週は空（まとめのメールに「今週、イントラに貼る文はありません。」が出る）
    expect(instructorAskLines(asks, '2027-03-08')).toEqual([]);
    expect(instructorAskLines([], '2027-02-22')).toEqual([]);
  });
});

describe('instructorDuePlan・dueDateLabel', () => {
  const asks = [
    { askKey: 'a02', title: 'Tシャツのサイズ', dueOn: '2027-01-31', done: false },
    { askKey: 'a03', title: 'リハに出られる日', dueOn: null, done: false },
  ];
  it('期限の3日前と当日だけ trigger・3日以内のすんでいない物の一覧・すんだ物は出ない', () => {
    expect(instructorDuePlan(asks, '2027-01-28')).toEqual({ triggerKey: 'a02', items: [{ title: 'Tシャツのサイズ', dueOn: '2027-01-31' }] });
    expect(instructorDuePlan(asks, '2027-01-31')).toEqual({ triggerKey: 'a02', items: [{ title: 'Tシャツのサイズ', dueOn: '2027-01-31' }] });
    expect(instructorDuePlan(asks, '2027-01-29').triggerKey).toBeNull();
    expect(instructorDuePlan(asks, '2027-01-27').triggerKey).toBeNull();
    expect(instructorDuePlan(asks, '2027-02-01')).toEqual({ triggerKey: null, items: [] });
    expect(instructorDuePlan([{ ...asks[0], done: true }], '2027-01-28')).toEqual({ triggerKey: null, items: [] });
  });
  it('dueDateLabel', () => { expect(dueDateLabel('2027-01-31')).toBe('1月31日（日）'); });
});
