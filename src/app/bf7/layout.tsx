import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// /bf7 配下のタイトル/OGをサイト既定(BW5発表会)からイベント名に上書きする。
// LINE・Instagramのリンクプレビューはここの設定を表示する。
export const metadata: Metadata = {
  title: "BOOMER'S FIGHT!!! vol.7 | 2027.1.30(土) SSM 9階ホール",
  description:
    '2027.1.30(土) SSM 9階ホール / BOOM DANCE SCHOOL主催ダンスバトル。スペシャルゲスト HIRO(MIDDLE FILTER)。エントリー受付は12/5(土) 19:00から!',
  icons: {
    // vol.6は「B6」の赤いクローム。vol.7は「BF7」の青いクロームにする(TARO 2026-09-25)
    icon: [
      { url: '/bf7/favicon.ico', sizes: '16x16 32x32 48x48' },
      { url: '/bf7/icon.png', type: 'image/png', sizes: '512x512' },
    ],
    apple: '/bf7/apple-icon.png',
  },
  // ホーム画面に追加したとき /bf7 が開くように専用manifest(start_url "/bf7")をサーバーから出す。
  // 共通の main-manifest(start_url "/")だと boomersfight の "/" → BF6 に飛ぶ(2026-12-07)。layout.tsx の起動スクリプトと揃えること。
  manifest: '/bf7-manifest.webmanifest',
  appleWebApp: { capable: true, title: "BOOMER'S FIGHT 7", statusBarStyle: 'black-translucent' },
  openGraph: {
    title: "BOOMER'S FIGHT!!! vol.7",
    description: '2027.1.30(土) SSM 9階ホール / スペシャルゲスト HIRO(MIDDLE FILTER)',
    type: 'website',
  },
  twitter: {
    card: 'summary',
    title: "BOOMER'S FIGHT!!! vol.7",
    description: '2027.1.30(土) SSM 9階ホール / スペシャルゲスト HIRO(MIDDLE FILTER)',
  },
};

export default function Bf7Layout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* ⚠️ アプリ全体のbody下地はBW5オレンジ(globals.cssの --bg-primary)。
          iPhoneの上下セーフエリア・オーバースクロールにその色が帯で見えるため、
          /bf7 配下に限り下地をvol.7の紺へ上書きする。
          /bf6 も同じことをしている(2026-08-05)。theme-colorだけ直しても帯は消えない。 */}
      <style>{'html, body { background: #0b1b36 !important; }'}</style>
      {children}
    </>
  );
}
