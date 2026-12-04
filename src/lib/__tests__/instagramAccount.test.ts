import { describe, it, expect } from 'vitest';
import { settingKeysFor, parseIgAccount, encodeOAuthState, accountFromOAuthState } from '../instagram';

describe('TARO個人のInstagram連携(2026-12-04)', () => {
  it('BOOM公式のキーは従来どおり・個人は taro_ 付きで別', () => {
    expect(settingKeysFor('boom')).toEqual({
      token: 'instagram_access_token',
      issuedAt: 'instagram_token_issued_at',
      igUserId: 'instagram_ig_user_id',
    });
    expect(settingKeysFor('taro').token).toBe('taro_instagram_access_token');
    expect(settingKeysFor('taro').igUserId).toBe('taro_instagram_ig_user_id');
  });
  it('account は taro 以外すべて boom 扱い', () => {
    expect(parseIgAccount('taro')).toBe('taro');
    expect(parseIgAccount(null)).toBe('boom');
    expect(parseIgAccount('TARO')).toBe('boom');
    expect(parseIgAccount('boom')).toBe('boom');
  });
  it('stateでアカウントを往復できる・既存のstate(uuidだけ)はboom', () => {
    expect(accountFromOAuthState(encodeOAuthState('taro', 'abc'))).toBe('taro');
    expect(accountFromOAuthState(encodeOAuthState('boom', 'abc'))).toBe('boom');
    expect(accountFromOAuthState('3f2c-uuid')).toBe('boom');
  });
});
