// BW6 発表会（段階2 Task 11）の申込の一覧の CSV（純関数）の試験。
// 名前は「試験」などの仮の字だけ（実名を書かない）。
import { describe, it, expect } from 'vitest';
import { parseCSV } from '../csvUtil';
import { entriesCsv } from '../recitalCsv';
import type { CastListRow, EntryListRow, PersonListRow } from '../recitalDb';

const FORBIDDEN = ['メール', '電話', '生年月日', 'インスタ', 'Instagram'];

const person: PersonListRow = {
  personId: 5, householdId: 2, refCode: '1002', personCode: 'P007', name: '試験 人1', kana: 'シケン ヒトア', grade: '中1',
  category: 'student', feeClass: 'tshirt_only', inWorks: ['W01', 'W03'], maybeWorks: ['W02'], tshirtSize: '140',
  snsOk: false, photoOk: true, matchStatus: 'pending', householdView: 'complete_extra',
};

describe('entriesCsv', () => {
  it('人の CSV の見出しと1行（メール・電話・生年月日・インスタの列が無い）', () => {
    const csv = entriesCsv('person', [person]);
    const rows = parseCSV(csv);
    expect(rows[0]).toEqual([
      'P番号', '整理番号', '名前', 'カナ', '学年', '区分', '特別な料金', '出る作品', '迷っている作品', 'Tシャツ', 'SNS', '写真', '会員の確認', '世帯の状態',
    ]);
    expect(rows[1]).toEqual([
      'P007', '1002', '試験 人1', 'シケン ヒトア', '中1', '生徒', 'Tシャツ代だけ', 'W01・W03', 'W02', '140', '×', '○', '会員との照合の確認待ち',
      '申込完了（追加分がお支払い待ち）',
    ]);
    expect(rows).toHaveLength(2);
    for (const w of FORBIDDEN) expect(rows[0].join(',')).not.toContain(w);
  });

  it('特別な料金・Tシャツ・会員の確認が空の人は空の欄', () => {
    const rows = parseCSV(entriesCsv('person', [{ ...person, feeClass: null, tshirtSize: null, matchStatus: null, inWorks: [], maybeWorks: [], householdView: 'tentative', snsOk: true }]));
    expect(rows[1]).toEqual(['P007', '1002', '試験 人1', 'シケン ヒトア', '中1', '生徒', '', '', '', '', '○', '○', '', '仮受付']);
  });

  it('世帯の CSV の見出しと1行（メール・電話の列が無い）', () => {
    const h: EntryListRow = {
      id: 2, refCode: '1002', contactName: '試験 試し', peopleCount: 2, worksCount: 3, total: 38500, paid: 26500, remaining: 12000, overpaid: 0,
      view: 'complete_extra', mailOpened: true, bankTold: true, payMethod: 'bank',
    };
    const rows = parseCSV(entriesCsv('household', [h, { ...h, bankTold: false, payMethod: null, view: 'complete', remaining: 0, paid: 38500 }]));
    expect(rows[0]).toEqual(['整理番号', '連絡する人', '人数', '作品の数', '合計', '払った額', '残り', '状態', '払い方', '確認中']);
    expect(rows[1]).toEqual(['1002', '試験 試し', '2', '3', '38500', '26500', '12000', '申込完了（追加分がお支払い待ち）', '銀行振込', '確認中']);
    expect(rows[2]).toEqual(['1002', '試験 試し', '2', '3', '38500', '38500', '0', '申込完了', 'まだ選んでいない', '']);
    for (const w of FORBIDDEN) expect(rows[0].join(',')).not.toContain(w);
  });

  it('作品の CSV の見出しと1行', () => {
    const c: CastListRow = {
      workId: 1, workCode: 'W01', title: '試しの作品', personId: 5, personCode: 'P007', name: '試験 人1', grade: '小3', status: 'in', paid: true, snsOk: true,
    };
    const rows = parseCSV(entriesCsv('cast', [c, { ...c, status: 'maybe', paid: false, snsOk: false }]));
    expect(rows[0]).toEqual(['W番号', '作品', 'P番号', '名前', '学年', '出る／迷っている', '世帯の支払い', 'SNS']);
    expect(rows[1]).toEqual(['W01', '試しの作品', 'P007', '試験 人1', '小3', '出る', 'お支払いずみ', '○']);
    expect(rows[2]).toEqual(['W01', '試しの作品', 'P007', '試験 人1', '小3', '迷っている', 'まだ', '×']);
    for (const w of FORBIDDEN) expect(rows[0].join(',')).not.toContain(w);
  });

  it('カンマ・改行・ダブルクォートを含む作品名を正しく囲む', () => {
    const c: CastListRow = {
      workId: 1, workCode: 'W01', title: 'A,B "C"\nD', personId: 5, personCode: 'P007', name: '試験 人1', grade: '小3', status: 'in', paid: true, snsOk: true,
    };
    const csv = entriesCsv('cast', [c]);
    expect(csv.split('\r\n')[1]).toBe('W01,"A,B ""C""\nD",P007,試験 人1,小3,出る,お支払いずみ,○');
    expect(parseCSV(csv)[1][1]).toBe('A,B "C"\nD');
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(csv.charCodeAt(0)).not.toBe(0xfeff); // BOM は route が付ける
  });

  it('数式の注入よけ：文字の欄の先頭が = + - @ タブ なら \' を足す・数の負の数は壊れない', () => {
    const p = parseCSV(entriesCsv('person', [{ ...person, name: '=1+1', kana: '+819012345678', refCode: '-x', tshirtSize: '@a' }]))[1];
    expect(p.slice(0, 4)).toEqual(['P007', "'-x", "'=1+1", "'+819012345678"]);
    expect(p[9]).toBe("'@a");
    const c = parseCSV(entriesCsv('cast', [{
      workId: 1, workCode: 'W01', title: '\tSUM(A1)', personId: 5, personCode: 'P007', name: '\r=x', grade: '小3', status: 'in', paid: true, snsOk: true,
    }]))[1];
    expect(c[1]).toBe("'\tSUM(A1)");
    expect(c[3]).toBe("'\r=x");
    const h = parseCSV(entriesCsv('household', [{
      id: 2, refCode: '1002', contactName: '@試験', peopleCount: 1, worksCount: 1, total: 0, paid: -6000, remaining: 0, overpaid: 0,
      view: 'complete', mailOpened: true, bankTold: false, payMethod: null,
    }]))[1];
    expect(h[1]).toBe("'@試験");
    expect(h[5]).toBe('-6000'); // 数の欄にはかけない
    expect(h[0]).toBe('1002');
  });

  it('行が無くても見出しの1行は出る', () => {
    expect(entriesCsv('cast', [])).toBe('W番号,作品,P番号,名前,学年,出る／迷っている,世帯の支払い,SNS\r\n');
  });
});
