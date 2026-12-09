import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { verifySignature, parseWebhookEvents, withinReplyWindow } from '../instagramDm';
import { decideAutoReply, isEmojiOnly, classify, looksLikeApplication, statusAfter, MAX_AUTO_PER_DAY, WS_INFO, AUTO_NOTE, renderTemplate, TEMPLATES, trialTemplate } from '../instagramDmRules';

const NOW = '2026-10-07T12:00:00+09:00';
const AFTER_WS = '2026-10-26T12:00:00+09:00';
const baseCtx = { autoReplyKinds: [], autoRepliesLast24h: 0, inboundCountBefore: 0, now: NOW };

describe('verifySignature', () => {
  it('正しい署名だけ通す', () => {
    const body = '{"object":"instagram"}';
    const sig = 'sha256=' + createHmac('sha256', 'secret').update(body).digest('hex');
    expect(verifySignature(body, sig, 'secret')).toBe(true);
    expect(verifySignature(body, sig, 'other')).toBe(false);
    expect(verifySignature(body + ' ', sig, 'secret')).toBe(false);
    expect(verifySignature(body, null, 'secret')).toBe(false);
    expect(verifySignature(body, 'sha1=abc', 'secret')).toBe(false);
  });
});

describe('parseWebhookEvents', () => {
  it('messaging[] 形式からテキストDMを取り出す', () => {
    const payload = {
      object: 'instagram',
      entry: [
        {
          id: '17841400000000000',
          time: 1759800000000,
          messaging: [
            {
              sender: { id: '111' },
              recipient: { id: '17841400000000000' },
              timestamp: 1759800000000,
              message: { mid: 'm1', text: 'ワークショップ参加したいです' },
            },
            { sender: { id: '111' }, recipient: { id: '17841400000000000' }, timestamp: 1, read: { mid: 'm1' } },
          ],
        },
      ],
    };
    const ev = parseWebhookEvents(payload);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ senderId: '111', mid: 'm1', text: 'ワークショップ参加したいです', isEcho: false });
  });

  it('画像だけのDMは本文空+添付で返す / echo を印付けする', () => {
    const payload = {
      object: 'instagram',
      entry: [
        {
          id: 'x',
          messaging: [
            { sender: { id: '222' }, recipient: { id: 'x' }, message: { mid: 'm2', attachments: [{ type: 'image', payload: { url: 'https://img' } }] } },
            { sender: { id: 'x' }, recipient: { id: '222' }, message: { mid: 'm3', text: 'こちらから', is_echo: true } },
          ],
        },
      ],
    };
    const ev = parseWebhookEvents(payload);
    expect(ev[0]).toMatchObject({ text: '', attachments: [{ type: 'image', url: 'https://img' }] });
    expect(ev[1].isEcho).toBe(true);
  });

  it('object が instagram 以外・壊れた本文は空', () => {
    expect(parseWebhookEvents({ object: 'page', entry: [] })).toEqual([]);
    expect(parseWebhookEvents(null)).toEqual([]);
  });
});

describe('classify / looksLikeApplication', () => {
  it('WS関連キーワードは ws、名前・人数つきは ws_apply', () => {
    expect(classify('10/25のワークショップについて教えてください', NOW)).toBe('ws');
    expect(classify('唯愛さんのWS 2人で参加したいです', NOW)).toBe('ws_apply');
    expect(classify('山田です。1名でお願いします', NOW, true)).toBe('ws_apply');
  });
  it('WS期間が終わったら ws に落ちない', () => {
    expect(classify('ワークショップありますか', AFTER_WS)).toBeNull();
    expect(classify('体験したいです', AFTER_WS)).toBe('trial');
  });
  it('体験系は trial、それ以外は null', () => {
    expect(classify('体験レッスンは何歳からですか', NOW)).toBe('trial');
    expect(classify('こんにちは', NOW)).toBeNull();
  });
  it('人数表現・電話番号を拾う', () => {
    expect(looksLikeApplication('２名で')).toBe(true);
    expect(looksLikeApplication('ひとりで行きます')).toBe(true);
    expect(looksLikeApplication('木村です 090-1234-5678')).toBe(true);
    expect(looksLikeApplication('佐藤 ０９０１２３４５６７８')).toBe(true);
    expect(looksLikeApplication('ありがとうございます')).toBe(false);
    expect(looksLikeApplication('10/25 15:45からですか')).toBe(false);
  });
  it('案内文にお名前と電話番号とキャンセルの注意が入っている', () => {
    expect(WS_INFO.text).toMatch(/お名前/);
    expect(WS_INFO.text).toMatch(/電話番号/);
    expect(WS_INFO.text).toMatch(/キャンセル/);
  });
});

describe('decideAutoReply', () => {
  it('初回の雑談には greeting を返す', () => {
    const d = decideAutoReply('こんにちは！', baseCtx);
    expect(d.kind).toBe('greeting');
  });
  it('お礼・相槌だけには返さない', () => {
    const d = decideAutoReply('ありがとうございます！', { ...baseCtx, inboundCountBefore: 1, autoReplyKinds: ['greeting'] });
    expect(d.kind).toBeNull();
  });
  it('2通目以降で定型に当たらなければ「スタッフが返す」と伝えて止める(handoff)', () => {
    const d = decideAutoReply('来月もやりますか？', { ...baseCtx, inboundCountBefore: 1, autoReplyKinds: ['ws'] });
    expect(d.kind).toBe('handoff');
  });
  it('同じ案内を繰り返し聞かれたら2回送らずに handoff', () => {
    const d = decideAutoReply('ワークショップについて', { ...baseCtx, inboundCountBefore: 1, autoReplyKinds: ['ws'] });
    expect(d.kind).toBe('handoff');
  });
  it('「違う」「自動ですか」など噛み合っていないサインは即 handoff', () => {
    expect(decideAutoReply('いや、そうじゃなくて体験の話です', { ...baseCtx, inboundCountBefore: 1, autoReplyKinds: ['ws'] }).kind).toBe('handoff');
    expect(decideAutoReply('これ自動ですか？', baseCtx).kind).toBe('handoff');
  });
  it('handoff を送った後は何が来ても自動では返さない', () => {
    const d = decideAutoReply('ワークショップ 2名で', { ...baseCtx, inboundCountBefore: 3, autoReplyKinds: ['ws', 'handoff'] });
    expect(d.kind).toBeNull();
  });
  it('自動送信の断りが定型文に付く(handoff以外)', () => {
    expect(renderTemplate('ws')).toContain(AUTO_NOTE);
    expect(renderTemplate('ws_apply')).toContain(AUTO_NOTE);
    expect(renderTemplate('handoff')).not.toContain(AUTO_NOTE);
    expect(renderTemplate('handoff')).toMatch(/担当者|スタッフ/);
    expect(Object.values(TEMPLATES).join('\n')).not.toMatch(/TARO|早めに/);
  });
  it('ws案内のあとに名前・人数が来たら ws_apply', () => {
    const d = decideAutoReply('佐藤です、2名でお願いします', { ...baseCtx, inboundCountBefore: 1, autoReplyKinds: ['ws'] });
    expect(d.kind).toBe('ws_apply');
  });
  it('本文なし・24時間上限では返さない', () => {
    expect(decideAutoReply('', baseCtx).kind).toBeNull();
    expect(decideAutoReply('ワークショップ', { ...baseCtx, autoRepliesLast24h: MAX_AUTO_PER_DAY }).kind).toBeNull();
  });
  it('定型文に広告臭の記号を入れない', () => {
    expect(WS_INFO.text).not.toMatch(/✅|！！|今すぐ/);
  });
});

describe('体験会(ストーリーの「DMで体験会と送ってください」)', () => {
  it('「体験会」「ハウス入門」はWS期間中でも trial(唯愛WSの案内に吸われない)', () => {
    expect(classify('体験会', NOW)).toBe('trial');
    expect(classify('ハウス入門の体験会に行きたいです', NOW)).toBe('trial');
    expect(classify('唯愛さんのワークショップ', NOW)).toBe('ws');
  });
  it('trial の返信に、まだ終わっていない体験会だけが載る', () => {
    const before = trialTemplate('2026-10-14T12:00:00+09:00');
    expect(before).toContain('10月22日(木)');
    expect(before).toContain('11月11日(水)');
    expect(before).toContain('GOATスタジオ');
    expect(before).not.toContain('Kスタジオ');
    expect(before).toContain('option_key=VWfS5CY6Av');
    const mid = trialTemplate('2026-10-24T12:00:00+09:00');
    expect(mid).not.toContain('10月22日');
    expect(mid).not.toContain('10月23日');
    expect(mid).toContain('11月9日(月)');
    const after = trialTemplate('2026-11-12T12:00:00+09:00');
    expect(after).not.toContain('体験会（参加無料）');
    expect(after).toContain('公式LINE');
    expect(after).not.toContain('option_key');
    const d = decideAutoReply('体験会', baseCtx);
    expect(d.kind === 'trial' && d.text).toContain('10月22日(木)');
  });
});

describe('statusAfter / withinReplyWindow', () => {
  it('案内だけで済むものは auto_replied、申込・不明は needs_reply', () => {
    expect(statusAfter('ws')).toBe('auto_replied');
    expect(statusAfter('trial')).toBe('auto_replied');
    expect(statusAfter('ws_apply')).toBe('needs_reply');
    expect(statusAfter('greeting')).toBe('needs_reply');
    expect(statusAfter('handoff')).toBe('needs_reply');
    expect(statusAfter(null)).toBe('needs_reply');
  });
  it('24時間ウィンドウ', () => {
    const now = Date.parse('2026-10-07T12:00:00Z');
    expect(withinReplyWindow('2026-10-07T00:00:00Z', now)).toBe(true);
    expect(withinReplyWindow('2026-10-06T11:59:00Z', now)).toBe(false);
  });
});

describe('絵文字だけ(ストーリーへの反応)には返さない(2026-11-19)', () => {
  const ctx = { autoReplyKinds: [], autoRepliesLast24h: 0, inboundCountBefore: 0, now: '2026-11-19T12:00:00+09:00' };
  it('絵文字だけは自動返信なし', () => {
    for (const t of ['😍', '🔥🔥', '😮', '❤️', '👏🏻👏🏻', '😍！', '🇯🇵']) {
      expect(isEmojiOnly(t)).toBe(true);
      expect(decideAutoReply(t, { ...ctx, inboundCountBefore: 2 }).kind).toBeNull();
      expect(decideAutoReply(t, ctx).kind).toBeNull();
    }
  });
  it('文字や数字が混ざれば絵文字だけではない', () => {
    for (const t of ['体験したいです😍', 'かわいい🔥', '3', '#', '', '   ', 'ok👍']) expect(isEmojiOnly(t)).toBe(false);
    expect(decideAutoReply('体験したいです😍', ctx).kind).toBe('trial');
  });
});

describe('BOOM DOJO の案内(2026-12-09)', () => {
  it('「道場」「DOJO」は dojo になり、申込ページのURLを返す', async () => {
    const { classify, decideAutoReply, statusAfter, DOJO_URL } = await import('../instagramDmRules');
    const now = '2026-12-09T05:00:00Z';
    expect(classify('道場', now)).toBe('dojo');
    expect(classify('BOOM DOJOに出たいです', now)).toBe('dojo');
    expect(classify('どうじょう', now)).toBe('dojo');
    const d = decideAutoReply('道場', { autoReplyKinds: [], autoRepliesLast24h: 0, inboundCountBefore: 0, now });
    expect(d.kind).toBe('dojo');
    expect('text' in d && d.text).toContain(DOJO_URL);
    expect(statusAfter('dojo')).toBe('auto_replied');
  });
  it('2回目の「道場」は人に引き継ぐ(同じ案内を重ねない)', async () => {
    const { decideAutoReply } = await import('../instagramDmRules');
    const d = decideAutoReply('道場', { autoReplyKinds: ['dojo'], autoRepliesLast24h: 1, inboundCountBefore: 1, now: '2026-12-09T05:00:00Z' });
    expect(d.kind).toBe('handoff');
  });
});
