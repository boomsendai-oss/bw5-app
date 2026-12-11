// BW6 発表会：イントラがページで入れる3つ（使う曲・Tシャツ・リハに出られる日）の純関数の試験。名前・曲名は架空の字だけ。
import { describe, it, expect } from 'vitest';
import {
  checkCostume, checkRehearsalAnswer, checkSong, COSTUME_MAX, worksBoard, mergeRehearsalAnswer, rehearsalCovers, checkTshirtSize, readRehearsalDays, rehearsalCellText, rehearsalTable, songBoard, songKey, tshirtTally,
} from '../recitalInstructorAnswers';

describe('songKey・songBoard（同じ曲の見分け）', () => {
  it('前後の空白・大文字小文字・全角半角を無視して同じ', () => {
    expect(songKey('  Ｈｅｌｌｏ　Ｗｏｒｌｄ ')).toBe('hello world');
    expect(songKey('hello   WORLD')).toBe('hello world');
    expect(songKey('ﾊﾛｰ')).toBe(songKey('ハロー'));
  });
  it('2つ以上の作品にある曲だけ印・同じ作品の中は印にしない・空は出さない・作品の番号の順', () => {
    const rows = songBoard([
      { workId: 3, workCode: 'W03', workTitle: 'みっつ', instructor: '先生C', song: 'Ｓｏｎｇ Ａ / 架空の歌手' },
      { workId: 1, workCode: 'W01', workTitle: 'ひとつ', instructor: '先生A', song: 'song a / 架空の歌手 ' },
      { workId: 2, workCode: 'W02', workTitle: 'ふたつ', instructor: '先生B', song: 'ほかの曲' },
      { workId: 2, workCode: 'W02', workTitle: 'ふたつ', instructor: '先生D', song: 'ほかの曲' },
      { workId: 4, workCode: 'W04', workTitle: 'よっつ', instructor: '先生E', song: '   ' },
    ]);
    expect(rows.map((r) => [r.workCode, r.instructor, r.dup])).toEqual([
      ['W01', '先生A', true], ['W02', '先生B', false], ['W02', '先生D', false], ['W03', '先生C', true],
    ]);
  });
});

describe('checkSong・checkTshirtSize', () => {
  it('曲：前後の空白を取る・空は null（まだに戻す）・200字まで', () => {
    expect(checkSong('  曲 / 歌手 ')).toEqual({ ok: true, value: '曲 / 歌手' });
    expect(checkSong('  ')).toEqual({ ok: true, value: null });
    expect(checkSong('あ'.repeat(201)).ok).toBe(false);
    expect(checkSong(3).ok).toBe(false);
  });
  it('Tシャツ：設定の中の1つだけ', () => {
    expect(checkTshirtSize('M', ['S', 'M'])).toEqual({ ok: true, value: 'M' });
    expect(checkTshirtSize('XL', ['S', 'M']).ok).toBe(false);
    expect(checkTshirtSize('', ['S', 'M']).ok).toBe(false);
  });
});

describe('checkRehearsalAnswer（リハの答えの形）', () => {
  const D = ['2027-02-28', '2027-03-07'];
  it('日ごとに1つ・日の順にそろえる・無理の時は時間を捨てる・この時間なら は文を取っておく', () => {
    expect(checkRehearsalAnswer([
      { date: '2027-03-07', can: 'no', stay: 'all', time: 'x' },
      { date: '2027-02-28', can: 'maybe', stay: 'time', time: ' 13時から ' },
    ], D)).toEqual({ ok: true, value: [{ date: '2027-02-28', can: 'maybe', stay: 'time', time: '13時から' }, { date: '2027-03-07', can: 'no' }] });
    expect(checkRehearsalAnswer([{ date: '2027-02-28', can: 'yes', stay: 'all', time: 'x' }, { date: '2027-03-07', can: 'yes', stay: 'mine' }], D))
      .toEqual({ ok: true, value: [{ date: '2027-02-28', can: 'yes', stay: 'all' }, { date: '2027-03-07', can: 'yes', stay: 'mine' }] });
  });
  it('だめな形', () => {
    const bad = (input: unknown, dates: string[] = D) => expect(checkRehearsalAnswer(input, dates).ok).toBe(false);
    bad([{ date: '2027-02-28', can: 'yes', stay: 'all' }]); // 日が足りない
    bad([{ date: '2027-02-28', can: 'yes', stay: 'all' }, { date: '2027-02-28', can: 'no' }]); // 同じ日が2回
    bad([{ date: '2027-02-28', can: 'yes', stay: 'all' }, { date: '2027-03-14', can: 'no' }]); // 設定に無い日
    bad([{ date: '2027-02-28', can: 'ok' }, { date: '2027-03-07', can: 'no' }]); // can の値がちがう
    bad([{ date: '2027-02-28', can: 'yes' }, { date: '2027-03-07', can: 'no' }]); // 来られるのに stay が無い
    bad([{ date: '2027-02-28', can: 'yes', stay: 'time', time: '  ' }, { date: '2027-03-07', can: 'no' }]); // 時間が空
    bad([{ date: '2027-02-28', can: 'yes', stay: 'time', time: 'あ'.repeat(101) }, { date: '2027-03-07', can: 'no' }]);
    bad('x');
    bad([], []); // リハの日が空
  });
  it('readRehearsalDays：入れてある答えを読む・形のちがう日は捨てる', () => {
    expect(readRehearsalDays({ days: [{ date: '2027-02-28', can: 'yes', stay: 'time', time: '午後' }, { date: 'x', can: 'no' }, { date: '2027-03-07', can: 'no', stay: 'all' }] }))
      .toEqual([{ date: '2027-02-28', can: 'yes', stay: 'time', time: '午後' }, { date: '2027-03-07', can: 'no' }]);
    expect(readRehearsalDays(null)).toEqual([]);
    expect(readRehearsalDays({ size: 'M' })).toEqual([]);
  });
  it('rehearsalCellText', () => {
    expect(rehearsalCellText({ date: '2027-02-28', can: 'yes', stay: 'all' })).toBe('来られる・1日いられる');
    expect(rehearsalCellText({ date: '2027-02-28', can: 'maybe', stay: 'time', time: '13時から' })).toBe('たぶん・この時間なら（13時から）');
    expect(rehearsalCellText({ date: '2027-02-28', can: 'no' })).toBe('無理');
  });
});

describe('tshirtTally・rehearsalTable', () => {
  it('サイズごとの人数（0人も出す・設定に無いサイズは後ろ）とまだの人', () => {
    expect(tshirtTally(['S', 'M', 'L'], [
      { name: '先生A', size: 'M' }, { name: '先生B', size: 'M' }, { name: '先生C', size: null }, { name: '先生D', size: 'XXL' },
    ])).toEqual({ counts: [{ size: 'S', n: 0 }, { size: 'M', n: 2 }, { size: 'L', n: 0 }, { size: 'XXL', n: 1 }], missing: ['先生C'] });
  });
  it('イントラ × 日。答えの無い日は null', () => {
    expect(rehearsalTable(['2027-02-28', '2027-03-07'], [{ name: '先生A', days: [{ date: '2027-03-07', can: 'no' }] }, { name: '先生B', days: [] }]))
      .toEqual([{ name: '先生A', cells: [null, { date: '2027-03-07', can: 'no' }] }, { name: '先生B', cells: [null, null] }]);
  });
});

describe('リハの日が変わったとき（直しの回1）', () => {
  const D1 = '2027-02-28'; const D2 = '2027-03-07'; const D3 = '2027-03-14';
  it('rehearsalCovers：今の日を全部答えている時だけ true', () => {
    expect(rehearsalCovers([{ date: D1, can: 'no' }, { date: D2, can: 'yes', stay: 'all' }], [D1, D2])).toBe(true);
    expect(rehearsalCovers([{ date: D1, can: 'no' }, { date: D2, can: 'no' }], [D1, D2, D3])).toBe(false);
    expect(rehearsalCovers([{ date: D1, can: 'no' }, { date: D2, can: 'no' }], [D2])).toBe(true);
  });
  it('mergeRehearsalAnswer：送った日が今の日と同じなら全部入る（stale:false・complete:true）', () => {
    expect(mergeRehearsalAnswer([{ date: D2, can: 'no' }, { date: D1, can: 'yes', stay: 'mine' }], [D1, D2], [])).toEqual({
      ok: true, stale: false, complete: true, days: [{ date: D1, can: 'yes', stay: 'mine' }, { date: D2, can: 'no' }],
    });
  });
  it('mergeRehearsalAnswer：日が変わっていたら、残っている日の答えは残し、消えた日は捨てる（stale:true）。前の答えで足りない日を埋める', () => {
    // 今の日は D1・D3。送ったのは D1・D2（D2 は消えた日）。D3 は前の答えがあればそれを残す
    expect(mergeRehearsalAnswer([{ date: D1, can: 'maybe', stay: 'all' }, { date: D2, can: 'no' }], [D1, D3], [{ date: D3, can: 'no' }])).toEqual({
      ok: true, stale: true, complete: true, days: [{ date: D1, can: 'maybe', stay: 'all' }, { date: D3, can: 'no' }],
    });
    expect(mergeRehearsalAnswer([{ date: D1, can: 'maybe', stay: 'all' }, { date: D2, can: 'no' }], [D1, D3], [])).toEqual({
      ok: true, stale: true, complete: false, days: [{ date: D1, can: 'maybe', stay: 'all' }],
    });
  });
  it('mergeRehearsalAnswer：開いている間に日が足された（送った日が足りない）も stale で、送った日は残す', () => {
    expect(mergeRehearsalAnswer([{ date: D1, can: 'no' }], [D1, D2], [])).toEqual({ ok: true, stale: true, complete: false, days: [{ date: D1, can: 'no' }] });
  });
  it('mergeRehearsalAnswer：選んでいない日（can が空）・形のちがう日・同じ日の2回は落とす（書かない）', () => {
    expect(mergeRehearsalAnswer([{ date: D1, can: '' }, { date: D2, can: 'no' }], [D1, D2], []).ok).toBe(false);
    expect(mergeRehearsalAnswer([{ date: D1, can: 'yes' }, { date: D2, can: 'no' }], [D1, D2], []).ok).toBe(false);
    expect(mergeRehearsalAnswer([{ date: D1, can: 'no' }, { date: D1, can: 'no' }], [D1, D2], []).ok).toBe(false);
    expect(mergeRehearsalAnswer('x', [D1], []).ok).toBe(false);
    expect(mergeRehearsalAnswer([], [], []).ok).toBe(false);
  });
});

describe('衣装の案（a04）・みんなの作品の一覧', () => {
  it('checkCostume：前後の空白を取る・空は null（まだに戻す）・上限の字数まで', () => {
    expect(checkCostume('  寒色のシャツ ')).toEqual({ ok: true, value: '寒色のシャツ' });
    expect(checkCostume('　 ')).toEqual({ ok: true, value: null });
    expect(checkCostume('あ'.repeat(COSTUME_MAX)).ok).toBe(true);
    expect(checkCostume('あ'.repeat(COSTUME_MAX + 1)).ok).toBe(false);
    expect(checkCostume(null).ok).toBe(false);
  });
  it('worksBoard：作品の番号の順・同じ曲は2つ以上の作品で印・空の曲は印にしない・自分の作品に印', () => {
    const rows = worksBoard([
      { workId: 3, workCode: 'W03', title: 'みっつ', instructors: ['先生C'], song: 'Ｓｏｎｇ Ａ', costume: '' },
      { workId: 1, workCode: 'W01', title: 'ひとつ', instructors: ['先生A', '先生B'], song: 'song a ', costume: '赤' },
      { workId: 2, workCode: 'W02', title: 'ふたつ', instructors: [], song: '', costume: '' },
      { workId: 5, workCode: 'W05', title: 'いつつ', instructors: [], song: '', costume: '' },
      { workId: 4, workCode: 'W04', title: 'よっつ', instructors: ['先生D'], song: '', costume: '青' },
    ], [2, 4]);
    expect(rows.map((r) => [r.workCode, r.songDup, r.mine])).toEqual([
      ['W01', true, false], ['W02', false, true], ['W03', true, false], ['W04', false, true], ['W05', false, false],
    ]);
    expect(rows[0]).toMatchObject({ title: 'ひとつ', instructors: ['先生A', '先生B'], song: 'song a ', costume: '赤' });
  });
});
