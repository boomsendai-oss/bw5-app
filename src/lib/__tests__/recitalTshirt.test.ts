// BW6 の記念Tシャツ（12/3 TARO）：サイズの一覧・サイズ表・XXL の読み替え
import { describe, it, expect } from 'vitest';
import { parseRecitalSettings } from '../recital';
import { BW6_TSHIRT_CHART, BW6_TSHIRT_PURPOSE, normalizeTshirtSize, normalizeTshirtSizes } from '../recitalTshirt';

describe('BW6 の記念Tシャツ', () => {
  it('初めのサイズの一覧は 130,140,150,S,M,L,XL,2XL（XXXL はやめた）', () => {
    expect(parseRecitalSettings([]).tshirt_sizes).toEqual(['130', '140', '150', 'S', 'M', 'L', 'XL', '2XL']);
  });
  it('前に保存された一覧の XXL は 2XL と読む（同じ物は1つに）。XXXL は保存されていればそのまま', () => {
    expect(parseRecitalSettings([{ key: 'tshirt_sizes', value: '130,S,XL,XXL,XXXL' }]).tshirt_sizes).toEqual(['130', 'S', 'XL', '2XL', 'XXXL']);
    expect(normalizeTshirtSizes(['XXL', '2XL', 'M'])).toEqual(['2XL', 'M']);
  });
  it('世帯に保存された XXL は 2XL と同じ扱い・空はそのまま', () => {
    expect(normalizeTshirtSize('XXL')).toBe('2XL');
    expect(normalizeTshirtSize(' xxl ')).toBe('2XL');
    expect(normalizeTshirtSize('XXXL')).toBe('XXXL');
    expect(normalizeTshirtSize('M')).toBe('M');
    expect(normalizeTshirtSize(null)).toBeNull();
  });
  it('サイズ表はサイズの一覧と同じ並び・ユナイテッドアスレ 5001 の数字', () => {
    expect(BW6_TSHIRT_CHART.map((r) => r.size)).toEqual(parseRecitalSettings([]).tshirt_sizes);
    expect(BW6_TSHIRT_CHART.find((r) => r.size === '130')).toEqual({ size: '130', length: 51, width: 37, shoulder: 34, sleeve: 15 });
    expect(BW6_TSHIRT_CHART.find((r) => r.size === '2XL')).toEqual({ size: '2XL', length: 81, width: 63, shoulder: 57, sleeve: 25 });
  });
  it('何のためのTシャツかの文', () => {
    expect(BW6_TSHIRT_PURPOSE).toBe('エンディングで出演者みんなで着る、BW6の記念Tシャツです。最後のカーテンコールも、このTシャツで。出演料に1枚ふくまれます。');
  });
});
