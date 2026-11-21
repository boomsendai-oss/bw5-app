// BW6 発表会（段階2 Task 13）のイントラの鍵まわりの純関数（recitalInstructor.ts）の試験。
// URL・頼みごとの期限・貼る文3（設計書 7-10）・担当の並び・鍵の種類。名前は架空の字だけ。
import { describe, it, expect } from 'vitest';
import { askAnswerKey, askDueOn, linkKindOf, pasteText3, recitalInstructorUrl, sortInstructorRows, type InstructorRow } from '../recitalInstructor';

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
