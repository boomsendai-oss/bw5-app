// BW6 マイページの「ホーム画面に追加」の案内（12/3 TARO）。端末の見分け（純関数。DB にも画面にもさわらない）。
// ユーザーエージェントの文字だけで決める。見分けがつかない時は 'other'（一般的な案内を出す）。

export type HomeScreenPlatform =
  /** iPhone・iPad の Safari（共有ボタン →「ホーム画面に追加」） */
  | 'ios-safari'
  /** iPhone・iPad の Chrome など Safari 以外のブラウザ（共有ボタンから追加できる） */
  | 'ios-other'
  /** Android の Chrome（右上の︙ →「ホーム画面に追加」。追加の画面を出せる時は1ボタン） */
  | 'android-chrome'
  /** LINE・Gmail・Instagram などのアプリの中のブラウザ（Safari・Chrome で開き直す） */
  | 'in-app'
  /** パソコン・そのほか */
  | 'other';

/** アプリの中のブラウザの目印（LINE・Facebook・Instagram・Gmail（iOS は GSA ではなく 'Gmail'）・Google アプリ・X・Yahoo! など） */
const IN_APP_RE = /(\bLine\/|FBAN|FBAV|FB_IAB|Instagram|\bGmail\b|\bGSA\/|Twitter|YJApp|KAKAOTALK|MicroMessenger)/i;

export function homeScreenPlatform(ua: string, opts: { maxTouchPoints?: number } = {}): HomeScreenPlatform {
  const u = ua || '';
  if (IN_APP_RE.test(u)) return 'in-app';
  // iPadOS の Safari はパソコンの Mac と同じ文字を出すので、触れる点の数で見分ける
  const isIos = /iPhone|iPad|iPod/.test(u) || (/Macintosh/.test(u) && (opts.maxTouchPoints ?? 0) > 1);
  if (isIos) {
    // iOS の Safari 以外のブラウザは CriOS・FxiOS・EdgiOS などの目印がある
    if (/CriOS|FxiOS|EdgiOS|OPiOS/.test(u)) return 'ios-other';
    // アプリの中の画面（WKWebView）は 'Safari/' を出さない
    if (!/Safari\//.test(u)) return 'in-app';
    return 'ios-safari';
  }
  if (/Android/.test(u)) {
    // Android のアプリの中の画面（WebView）は '; wv)' を出す
    if (/;\s*wv\)/.test(u)) return 'in-app';
    if (/Chrome\//.test(u) && !/EdgA|OPR|SamsungBrowser|Firefox/.test(u)) return 'android-chrome';
    return 'other';
  }
  return 'other';
}

/** スマートフォン・タブレットか（パソコンでは案内を自動で出さない） */
export function isMobilePlatform(p: HomeScreenPlatform, ua: string): boolean {
  if (p === 'ios-safari' || p === 'ios-other' || p === 'android-chrome' || p === 'in-app') return true;
  return /Android|Mobile/.test(ua || '');
}

/** 案内を「閉じる」で閉じたことを覚える localStorage の鍵（次から自動で出さない） */
export const BW6_HOME_HIDE_KEY = 'bw6-my-home-hint-hidden';
