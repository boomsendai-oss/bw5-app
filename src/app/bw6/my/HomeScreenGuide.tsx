'use client';

// BW6 マイページの「ホーム画面に追加」の案内（12/3 TARO）。
// - 初めて開いた時、下から小さな案内を出す。パソコン・ホーム画面から開いた時は出さない。
// - ボタンは「閉じる」1つだけ（12/3 TARO 3回目「『あとで』と『今後表示しない』の違いがわからない」）。
//   iPhone はページからホーム画面に追加する1ボタンを作れない（Apple の決まり）ので、手順を見せて閉じるだけにする。
//   閉じたら次からは自動で出さない（localStorage に覚える）。マイページのいちばん下のボタンからいつでも開ける。
// - マイページの下の方の「ホーム画面に追加する方法」のボタンで、いつでも同じ案内を開ける。
// - やり方は端末ごとに出し分ける（homeScreenPlatform）。Android の Chrome で beforeinstallprompt が来ていれば「ホーム画面に追加」の1ボタン。
//   ただし /bw6/my では manifest を付けない（src/app/layout.tsx の起動スクリプトの理由を参照）ので、ふつうは来ない。来ない時は「︙」の案内。
// - 保存されるのは今の URL（世帯の鍵 ?t=… つき）。試しの ?ev= ?pv= が付いていても、そのまま保存される。
// - localStorage が読めない端末（プライベートブラウズ等）でも画面が壊れないよう、読み書きは try/catch。
import { useCallback, useEffect, useState } from 'react';
import { BW6_BTN_PRIMARY, BW6_BTN_SECONDARY } from '@/components/recital/Bw6Look';
import { BW6_HOME_HIDE_KEY, homeScreenPlatform, isMobilePlatform, type HomeScreenPlatform } from '@/lib/bw6HomeScreen';

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice?: Promise<unknown> };

function readHidden(): boolean {
  try {
    return window.localStorage.getItem(BW6_HOME_HIDE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeHidden(): void {
  try {
    window.localStorage.setItem(BW6_HOME_HIDE_KEY, '1');
  } catch {
    /* 覚えられない端末では、次に開いた時にまた出る */
  }
}

function isStandalone(): boolean {
  try {
    const nav = window.navigator as Navigator & { standalone?: boolean };
    return nav.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  } catch {
    return false;
  }
}

/** iPhone の共有ボタン（□に↑）の小さな図 */
function ShareIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="inline-block h-6 w-6 align-[-6px] text-brand-700" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" />
      <path d="M12 15V3" />
      <path d="M8.5 6.5 12 3l3.5 3.5" />
    </svg>
  );
}

/** 「ホーム画面に追加」の小さな図（□に＋） */
function AddIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="inline-block h-6 w-6 align-[-6px] text-brand-700" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // アプリの中のブラウザでは clipboard が使えないことがあるので、昔のやり方でもう一度
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

function Steps({ platform, install, onInstall }: { platform: HomeScreenPlatform; install: InstallPrompt | null; onInstall: () => void }) {
  const [copied, setCopied] = useState<'ok' | 'ng' | null>(null);
  if (platform === 'in-app') {
    return (
      <div className="space-y-3">
        <p className="text-base leading-relaxed">ホーム画面に追加するには、Safari（Android は Chrome）で開き直してください。</p>
        <p className="text-sm leading-relaxed text-navy-700/80">下のボタンでこのページのURLをコピーし、Safari（Android は Chrome）のアドレス欄に貼り付けてください。</p>
        <button
          type="button"
          className={BW6_BTN_SECONDARY}
          onClick={async () => setCopied((await copyText(window.location.href)) ? 'ok' : 'ng')}
        >
          このページのURLをコピーする
        </button>
        {copied === 'ok' && <p role="status" className="text-center text-sm font-bold text-brand-700">コピーしました</p>}
        {copied === 'ng' && <p role="status" className="text-center text-sm font-bold text-red-700">コピーできませんでした。画面右上（または右下）のメニューから、ブラウザで開いてください。</p>}
      </div>
    );
  }
  if (platform === 'ios-safari' || platform === 'ios-other') {
    return (
      <ol className="space-y-2 text-base leading-relaxed">
        <li>
          1. 画面の下（iPad は右上）の共有ボタン <ShareIcon /> を押してください。
        </li>
        <li>
          2. 「ホーム画面に追加」 <AddIcon /> を押してください。
        </li>
        <li>3. 右上の「追加」を押してください。</li>
      </ol>
    );
  }
  if (platform === 'android-chrome') {
    if (install) {
      return (
        <button type="button" className={BW6_BTN_PRIMARY} onClick={onInstall}>
          ホーム画面に追加
        </button>
      );
    }
    return (
      <ol className="space-y-2 text-base leading-relaxed">
        <li>
          1. 画面右上の <span className="inline-block rounded bg-sand-100 px-1.5 font-black">︙</span> を押してください。
        </li>
        <li>2. 「ホーム画面に追加」を押してください。</li>
        <li>3. 「追加」を押してください。</li>
      </ol>
    );
  }
  return <p className="text-base leading-relaxed">スマートフォンでこのページを開き、ブラウザのメニューから「ホーム画面に追加」を選んでください。</p>;
}

export function HomeScreenGuide() {
  const [open, setOpen] = useState(false);
  const [platform, setPlatform] = useState<HomeScreenPlatform>('other');
  const [install, setInstall] = useState<InstallPrompt | null>(null);

  useEffect(() => {
    const ua = window.navigator.userAgent;
    const p = homeScreenPlatform(ua, { maxTouchPoints: window.navigator.maxTouchPoints });
    // 端末の見分けは開いた後にしかできないので、ここで1回だけ決める
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlatform(p);
    if (isMobilePlatform(p, ua) && !isStandalone() && !readHidden()) setOpen(true);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstall(e as InstallPrompt);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  const onInstall = useCallback(async () => {
    if (!install) return;
    try {
      await install.prompt();
    } catch {
      /* 出せなかった時は何もしない */
    }
    setInstall(null);
    setOpen(false);
  }, [install]);

  return (
    <>
      <button type="button" className={BW6_BTN_SECONDARY} onClick={() => setOpen(true)}>
        ホーム画面に追加する方法
      </button>
      {open && (
        <div className="fixed inset-x-0 bottom-0 z-50 px-3 pb-3 print:hidden" role="dialog" aria-modal="false" aria-labelledby="bw6-home-title">
          <div className="mx-auto max-w-xl space-y-4 rounded-2xl bg-white p-5 text-navy-700 shadow-[0_-4px_24px_rgba(16,16,64,0.25)] ring-1 ring-sand-200">
            <div>
              <p id="bw6-home-title" className="text-lg font-black leading-snug">このページを、ホーム画面に追加してください</p>
              <p className="mt-1 text-sm leading-relaxed text-navy-700/80">本番までに、お支払い・出演作品の追加や取り消し・Tシャツのサイズ・当日のご案内の確認などで、何度も開いていただくページです。</p>
              <p className="mt-1 text-sm font-bold leading-relaxed text-navy-900">ホーム画面に追加しておくと、メールを探さずに、ログインなしですぐ開けます。</p>
            </div>
            <Steps platform={platform} install={install} onInstall={onInstall} />
            <button
              type="button"
              className="min-h-12 w-full rounded-xl border-2 border-navy-700 bg-white px-3 text-base font-bold text-navy-700"
              onClick={() => {
                writeHidden();
                setOpen(false);
              }}
            >
              閉じる
            </button>
            <p className="text-center text-xs leading-relaxed text-navy-700/70">この案内は、マイページのいちばん下からいつでも見られます。</p>
          </div>
        </div>
      )}
    </>
  );
}
