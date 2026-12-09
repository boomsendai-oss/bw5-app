// ⚠️ 公開ページ(認証なし)。理由: インスタのプロフィールに置く「リンク集」。
// インスタは投稿の本文・ストーリー(API投稿)にリンクを付けられないため、申込への入口はプロフィールのリンク1本だけになる。
// そこを1つのイベントに固定すると、ほかのイベントの告知から申し込めなくなる(2026-12-09 TARO「申込の動線が整ってないとやばい」)。
// → 今受け付けているイベントを全部ここに並べ、終わったものは日付で自動的に消す(差し替え忘れでも古い案内が残らない)。
// BOOM DOJO は回の設定(battle_events)から日付と受付中/満員を読む(残り枠の数は出さない・2026-12-09 TARO)。ほかは終わる日時だけ持つ。
import type { Metadata } from 'next';
import { formatJpDateLong, isBattleAccepting, nowJstMinute } from '@/lib/battle';
import { getBattleRemaining, getCurrentBattleEvent } from '@/lib/battleDb';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'BOOMダンススクール | お申し込み・ご案内',
  description: 'BOOMダンススクール(仙台)のイベントのお申し込みと、体験レッスンのご予約はこちらから。',
  openGraph: { title: 'BOOMダンススクール | お申し込み・ご案内', description: 'イベントのお申し込みと、体験レッスンのご予約はこちらから。' },
  twitter: { title: 'BOOMダンススクール | お申し込み・ご案内', description: 'イベントのお申し込みと、体験レッスンのご予約はこちらから。' },
};

/** インスタのプロフィールから来た人用の公式LINE(友だち追加の経路=インスタグラム・2026-10-19) */
const LINE_FROM_IG = 'https://lin.ee/YROVp9r';

type LinkItem = {
  key: string;
  /** この日時(JST・YYYY-MM-DDTHH:MM)を過ぎたら出さない */
  until: string;
  label: string;
  title: string;
  lines: string[];
  href: string;
  button: string;
  accent: string;
  /** フライヤー(public/links/・4:5)。告知と同じ絵を見せて、何のイベントかひと目でわかるようにする(2026-12-09 TARO) */
  image?: string;
};

/** 固定のイベント。終わる日時を過ぎると自動で消える。新しいイベントはここに足す。 */
const FIXED: LinkItem[] = [
  {
    key: 'xmas',
    until: '2026-12-19T23:59',
    label: 'EVENT',
    title: 'BOOM クリスマスパーティー 2026',
    lines: ['12月19日(土)', '前売は12月16日(水) 20:00まで'],
    href: '/xmas',
    image: '/links/xmas.jpg',
    button: 'チケット・詳細',
    accent: '#e0453a',
  },
  {
    key: 'bf7',
    until: '2027-01-30T23:59',
    label: 'BATTLE',
    title: "BOOMER'S FIGHT!!! vol.7",
    lines: ['2027年1月30日(土) SSM 9階ホール', '事前エントリーは1月28日(木)まで'],
    href: '/bf7',
    image: '/links/bf7.jpg',
    button: 'エントリー・観覧チケット',
    accent: '#ffd23f',
  },
  {
    // HIROさんWS(2026-12-09 TARO「WSもプロフィールのリンクから申し込めるように」)。ストーリーの画像は「プロフィールのリンクから」と案内する
    key: 'bf7-ws',
    until: '2027-01-29T23:59',
    label: 'WORKSHOP',
    title: 'HIRO WORKSHOP(MIDDLE FILTER / FROM OSAKA)',
    lines: ['2027年1月31日(日) エル・パーク仙台', '1本目 13:30〜 / 2本目 15:15〜', '申込は1月29日(金)まで'],
    href: '/bf7/workshop',
    image: '/links/bf7-ws.jpg',
    button: 'ワークショップに申し込む',
    accent: '#38bdf8',
  },
  {
    key: 'ws-my',
    until: '2026-12-21T23:59',
    label: 'WORKSHOP',
    title: 'My SPECIAL WORKSHOP(FROM KOREA)',
    lines: ['12月22日(火) 19:30〜21:00 仙台ウォーキングスタジオ', '誰でも参加OK・申込は12月21日(月)まで'],
    href: '/ws/my',
    button: 'ワークショップに申し込む',
    accent: '#a78bfa',
    image: '/links/my.jpg',
  },
];

/** DOJOの回ごとのフライヤー(無い回は画像なしで出す) */
const DOJO_FLYER: Record<string, string> = { '2026-12-26': '/links/dojo-2026-12-26.jpg' };

async function dojoItem(now: string): Promise<LinkItem | null> {
  const ev = await getCurrentBattleEvent(now.slice(0, 10)).catch(() => null);
  if (!ev || !isBattleAccepting(ev, now)) return null;
  const remaining = await getBattleRemaining(ev).catch(() => ({}) as Record<string, number>);
  const left = ev.divisions.map((d) => {
    const n = remaining[d.key] ?? 0;
    const short = d.key === 'u12' ? 'U12' : d.key === 'open' ? 'ALL AGE' : d.name;
    return `${short} ${n > 0 ? '受付中' : '満員(キャンセル待ち受付中)'}`;
  });
  return {
    key: 'dojo',
    until: ev.entryDeadline || `${ev.eventDate}T23:59`,
    label: 'BATTLE',
    title: `${ev.title}`,
    lines: [`${formatJpDateLong(ev.eventDate)} ${ev.venue}`, '優勝未経験者限定 1on1 バトル', left.join(' ／ ')],
    href: '/dojo',
    image: DOJO_FLYER[ev.eventDate],
    button: 'エントリー・詳細',
    accent: '#c8352a',
  };
}

export default async function LinksPage() {
  const now = nowJstMinute();
  const dojo = await dojoItem(now);
  const events = [...FIXED.filter((i) => now < i.until), ...(dojo ? [dojo] : [])].sort((a, b) => a.until.localeCompare(b.until));

  return (
    <main style={{ minHeight: '100vh', background: '#111', color: '#f5f5f5' }} className="px-4 pb-12 pt-8">
      {/* 上下に引っ張ったとき(iPhoneのはね返り)に、サイト共通のオレンジの地が見えないようにする(2026-12-09 TARO) */}
      <style>{'html,body{background:#111 !important;overscroll-behavior-y:none}'}</style>
      <div className="mx-auto max-w-md">
        <p className="text-center text-xs tracking-[0.3em] text-neutral-400">BOOM DANCE SCHOOL</p>
        <h1 className="mt-1 text-center text-xl font-black">お申し込み・ご案内</h1>

        <div className="mt-6 space-y-4">
          {events.map((i) => (
            <a
              key={i.key}
              href={i.href}
              className="block overflow-hidden rounded-xl active:opacity-80"
              style={{ background: '#1c1c1c', border: `2px solid ${i.accent}` }}
            >
              {i.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={i.image} alt={i.title} width={720} height={900} className="block h-auto w-full" loading="lazy" />
              ) : null}
              <div className="px-4 py-4">
              <p className="text-[11px] font-bold tracking-[0.2em]" style={{ color: i.accent }}>
                {i.label}
              </p>
              <p className="mt-0.5 text-lg font-black leading-snug">{i.title}</p>
              {i.lines.map((l) => (
                <p key={l} className="mt-0.5 text-sm text-neutral-300">
                  {l}
                </p>
              ))}
              <span
                className="mt-3 block rounded-lg py-2.5 text-center text-base font-black"
                style={{ background: i.accent, color: ['#ffd23f', '#38bdf8', '#a78bfa'].includes(i.accent) ? '#111' : '#fff' }}
              >
                {i.button} ›
              </span>
              </div>
            </a>
          ))}

          <a
            href={LINE_FROM_IG}
            className="block rounded-xl px-4 py-4 active:opacity-80"
            style={{ background: '#1c1c1c', border: '2px solid #06c755' }}
          >
            <p className="text-[11px] font-bold tracking-[0.2em]" style={{ color: '#06c755' }}>
              LESSON
            </p>
            <p className="mt-0.5 text-lg font-black leading-snug">体験レッスン(無料)</p>
            <p className="mt-0.5 text-sm text-neutral-300">仙台・長町・七ヶ浜・多賀城 / 幼稚園児から大人まで</p>
            <span className="mt-3 block rounded-lg py-2.5 text-center text-base font-black" style={{ background: '#06c755', color: '#fff' }}>
              公式LINEで予約する ›
            </span>
          </a>
        </div>
      </div>
    </main>
  );
}
