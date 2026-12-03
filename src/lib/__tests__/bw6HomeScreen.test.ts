// src/lib/__tests__/bw6HomeScreen.test.ts
import { describe, it, expect } from 'vitest';
import { homeScreenPlatform, isMobilePlatform } from '../bw6HomeScreen';

const IOS_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const IOS_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1';
const IOS_LINE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.10.0';
const IOS_WEBVIEW = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const IOS_GMAIL = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Gmail/6.0';
const IOS_INSTA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21F79 Instagram 334.0.4.32.98';
const IPAD_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.71 Mobile Safari/537.36';
const ANDROID_LINE = 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 Line/14.10.1/IAB';
const ANDROID_WEBVIEW = 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36';
const ANDROID_SAMSUNG = 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36';
const MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

describe('ホーム画面に追加の端末の見分け（12/3 TARO）', () => {
  it('iPhone の Safari・Safari 以外', () => {
    expect(homeScreenPlatform(IOS_SAFARI)).toBe('ios-safari');
    expect(homeScreenPlatform(IOS_CHROME)).toBe('ios-other');
  });
  it('iPad の Safari（Mac と同じ文字）は触れる点の数で見分ける', () => {
    expect(homeScreenPlatform(IPAD_DESKTOP, { maxTouchPoints: 5 })).toBe('ios-safari');
    expect(homeScreenPlatform(IPAD_DESKTOP, { maxTouchPoints: 0 })).toBe('other');
  });
  it('LINE・Gmail・Instagram・アプリの中の画面は in-app', () => {
    expect(homeScreenPlatform(IOS_LINE)).toBe('in-app');
    expect(homeScreenPlatform(IOS_GMAIL)).toBe('in-app');
    expect(homeScreenPlatform(IOS_INSTA)).toBe('in-app');
    expect(homeScreenPlatform(IOS_WEBVIEW)).toBe('in-app');
    expect(homeScreenPlatform(ANDROID_LINE)).toBe('in-app');
    expect(homeScreenPlatform(ANDROID_WEBVIEW)).toBe('in-app');
  });
  it('Android の Chrome・そのほか', () => {
    expect(homeScreenPlatform(ANDROID_CHROME)).toBe('android-chrome');
    expect(homeScreenPlatform(ANDROID_SAMSUNG)).toBe('other');
    expect(homeScreenPlatform(MAC_CHROME)).toBe('other');
    expect(homeScreenPlatform('')).toBe('other');
  });
  it('パソコンでは自動の案内を出さない', () => {
    expect(isMobilePlatform('ios-safari', IOS_SAFARI)).toBe(true);
    expect(isMobilePlatform('in-app', IOS_LINE)).toBe(true);
    expect(isMobilePlatform('other', ANDROID_SAMSUNG)).toBe(true);
    expect(isMobilePlatform('other', MAC_CHROME)).toBe(false);
  });
});
