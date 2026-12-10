// vol.7 受付開始後(とスタッフの下見)のページ本体。
// 構成はBOOM DOJOの申込ページと同じ型(TARO 2026-11-27「DOJOのページは見やすい・スイスイ読める」):
//   ヒーロー(ロゴ・日付・会場・申込ボタン) → 同じ形のカードを縦に並べる
//   案内は「項目名｜短い答え」の表、長い説明は畳む、カード1枚に話は1つ
// 色はvol.7の青と黒のまま。受付前(ウェイトリスト)の表示は page.tsx の従来の並びを使う。
// ⚠️ 金額と定員は bf7_settings から取り、ここに直書きしない。
import type { CSSProperties, ReactNode } from 'react';
import Link from 'next/link';
import { BF7_DIVISIONS, formatJpDate, type Bf7Settings } from '@/lib/bf7Entry';
import { BF7_TIMES } from '@/lib/bf7';
import Bf7CastList from './CastList';
import Bf7StickyBar from './StickyBar';
import Bf7NjsHero, { Bf7NjsWideBtn, NJS, NjsArrow, NjsMark, bungee, njsLineBtnCls, njsLineBtnStyle } from './NjsHero';
import { plateBlueCls, plateDarkCls, plateTicketCls, plateListCls, bf7PlateVars } from './ui';

const yen = (n: number) => `¥${n.toLocaleString()}`;

function Card({ title, en, children, id }: { title: string; en?: string; children: ReactNode; id?: string }) {
  return (
    <section
      id={id}
      className="scroll-mt-4 rounded-lg px-4 pb-4 pt-3.5"
      style={{ background: '#0d1330', border: `2px solid #1f2d6e`, boxShadow: '5px 5px 0 #000' }}
    >
      <h2 className="flex items-center gap-2.5 border-b-2 border-dashed border-[#1f2d6e] pb-2.5">
        <NjsMark />
        <span className="min-w-0">
          {en && (
            <span className={`block text-[10px] leading-none tracking-[0.12em] ${bungee.className}`} style={{ color: NJS.L }}>
              {en}
            </span>
          )}
          <span className="block text-base font-black leading-snug text-white">{title}</span>
        </span>
      </h2>
      <div className="pt-3">{children}</div>
    </section>
  );
}

function Row({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_1fr] gap-2 border-b border-[#1f2d6e] py-2.5 text-sm last:border-b-0">
      <p className="font-black" style={{ color: NJS.L }}>{k}</p>
      <div className="font-bold leading-relaxed text-neutral-100">{children}</div>
    </div>
  );
}

const Sub = ({ children }: { children: ReactNode }) => (
  <span className="block text-xs font-normal leading-relaxed text-neutral-400">{children}</span>
);

export default function Bf7StartedView({
  settings,
  entryOpen,
  ticketOpen,
  remaining,
  countOf,
  faqs,
  showCast,
  heroBg,
  btn,
  njs = false,
  countdown = null,
}: {
  settings: Bf7Settings;
  entryOpen: boolean;
  ticketOpen: boolean;
  remaining: Record<string, number> | null;
  countOf: (key: string) => number;
  faqs: { q: string; a: string }[];
  /** 審査員・DJ・MCの欄を出すか(未公開の間はスタッフのログイン中だけ) */
  showCast: boolean;
  /** トップの背景画像(縦長)。null なら今までの黒地 */
  heroBg: string | null;
  /** ボタンの素材の候補(a〜d) */
  btn: string;
  /** ニュージャックスイング版のトップ(NjsHero)で出すか(2026-12-03 TARO 案1) */
  njs?: boolean;
  /** 受付開始前なら開始日時('YYYY-MM-DDTHH:MM')。トップにカウントダウンを出す */
  countdown?: string | null;
}) {
  const p = settings.pricing;
  return (
    <div style={bf7PlateVars(btn) as CSSProperties}>
      {njs ? (
        <Bf7NjsHero entryOpen={entryOpen} ticketOpen={ticketOpen} countdown={countdown} />
      ) : (
        <>
      {/* ヒーロー(背景画像があれば、ロゴの後ろに敷いて下を黒へなじませる) */}
      <div className="relative overflow-hidden px-4 pb-2 pt-10">
        {heroBg && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- 静的な背景画像 */}
            <img src={heroBg} alt="" aria-hidden className="pointer-events-none absolute inset-0 h-full w-full object-cover object-top" />
            <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/45 via-black/20 to-neutral-950" />
          </>
        )}
        <div className="relative">
        <p className="text-[11px] font-bold tracking-[0.25em] text-neutral-300">BOOM DANCE SCHOOL PRESENTS</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/bf7/title.png" alt="BOOMER'S FIGHT!!! vol.7" className="mt-3 w-full drop-shadow-[0_6px_18px_rgba(0,0,0,0.7)]" />
        {/* 日付は背景の床の光のあたりまで下げて、背景を見せる(TARO 2026-12-02) */}
        <div className={`flex flex-wrap items-baseline gap-x-4 gap-y-1 ${heroBg ? 'mt-64' : 'mt-5'}`}>
          <p className="text-4xl font-black leading-none text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
            2027.1.30<span className="ml-2 text-lg text-sky-300">SAT</span>
          </p>
          <p className="text-sm font-bold text-neutral-200 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">SSM 9階ホール</p>
        </div>
        <p className="mt-2 text-sm font-bold text-neutral-300 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">仙台のフリースタイル1on1ダンスバトル</p>

        {/* スペシャルゲストのHIROさんを、ひと目でわかる小さな帯で(長い紹介は下の審査員欄) */}
        <a
          href="#cast"
          className="mt-4 flex items-center gap-3 rounded-2xl border border-sky-400/40 bg-black/55 p-2.5 pr-4 backdrop-blur"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- 本人提供の静的画像 */}
          <img src="/bf7/judge-hiro-sq.webp" alt="HIRO" className="h-14 w-14 shrink-0 rounded-xl object-cover object-top" />
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-black tracking-[0.2em] text-sky-300">SPECIAL GUEST JUDGE</p>
            <p className="text-xl font-black italic leading-tight text-white">HIRO</p>
            <p className="text-[11px] font-bold text-neutral-300">MIDDLE FILTER / 大阪</p>
          </div>
          <span className="text-sky-300" aria-hidden>→</span>
        </a>

        <div className="mt-5 space-y-2.5">
          {entryOpen ? (
            <Link href="/bf7/entry" className={`flex h-[96px] w-full items-center justify-center text-2xl font-black italic tracking-wide active:scale-[0.98] ${plateBlueCls}`}>
              バトルエントリー
            </Link>
          ) : (
            <p className="rounded-2xl border border-neutral-800 bg-neutral-900 p-4 text-center text-sm font-bold text-neutral-300">エントリーの受付は終了しました</p>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            {ticketOpen ? (
              <Link href="/bf7/ticket" className={`flex h-14 items-center justify-center text-sm font-black active:scale-[0.98] ${plateTicketCls}`}>
                観覧チケット
              </Link>
            ) : (
              <p className="flex h-14 items-center justify-center rounded-2xl border border-neutral-800 bg-neutral-900 text-xs font-bold text-neutral-400">観覧 受付終了</p>
            )}
            <Link href="/bf7/entries" className={`flex h-14 items-center justify-center text-sm font-black active:scale-[0.98] ${plateListCls}`}>
              出場者一覧
            </Link>
          </div>
          {/* オンライン配信は bf7_settings の stream_open で出す(売っていないときは出さない) */}
          {settings.streamOpen && (
            <Link
              href="/bf7/stream"
              className="flex h-12 w-full items-center justify-center rounded-2xl border-2 border-sky-500/60 bg-neutral-900 text-sm font-black text-sky-300 active:scale-[0.98]"
            >
              📡 オンライン配信チケット(遠方の方向け)
            </Link>
          )}
        </div>
        </div>
      </div>
        </>
      )}

      <div className="space-y-4 px-4 pt-6">
        <Card title="開催案内" en="INFORMATION">
          <Row k="日時">
            <span className="text-base">2027年1月30日(土)</span>
            {/* 時刻は3つの箱に分けて読みやすく(2026-12-04 TARO「日時が見づらい」) */}
            <span className="mt-2 grid grid-cols-3 gap-1.5">
              {[
                ['受付', BF7_TIMES.entry],
                ['開場', BF7_TIMES.open],
                ['開演', BF7_TIMES.start],
              ].map(([k, t]) => (
                <span key={k} className="rounded-md px-1 py-1.5 text-center" style={{ background: NJS.N, border: `2px solid ${NJS.K}` }}>
                  <span className="block text-[10px] font-bold text-neutral-300">{k}</span>
                  <span className={`block text-lg leading-tight ${bungee.className}`} style={{ color: NJS.Y }}>{t}</span>
                </span>
              ))}
            </span>
          </Row>
          <Row k="会場">
            <span className="text-base">SSM 9階ホール</span>
            <span className="block whitespace-nowrap text-[10px] font-normal tracking-tight text-neutral-400">仙台スクールオブミュージック&amp;ダンス専門学校</span>
            <Sub>JR仙台駅 東口から徒歩5分</Sub>
            <a
              href="https://www.google.com/maps/search/?api=1&query=%E4%BB%99%E5%8F%B0%E5%B8%82%E8%8B%A5%E6%9E%97%E5%8C%BA%E6%96%B0%E5%AF%BA2-1-11%20%E4%BB%99%E5%8F%B0%E3%82%B9%E3%82%AF%E3%83%BC%E3%83%AB%E3%82%AA%E3%83%96%E3%83%9F%E3%83%A5%E3%83%BC%E3%82%B8%E3%83%83%E3%82%AF"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-block text-xs font-bold underline" style={{ color: NJS.L }}
            >
              地図を開く ↗
            </a>
          </Row>
          <Row k="エントリー">
            1部門 事前{yen(p.entryBase - p.prepaidDiscount)} / 当日{yen(p.entryBase)}
            <Sub>2部門目から +{yen(p.entryPerExtraDivision)}。事前はカード決済。</Sub>
          </Row>
          <Row k="観覧">
            大人 事前{yen(p.ticketAdultPrepaid)} / 当日{yen(p.ticketAdultOnsite)}
            <Sub>小学生{yen(p.ticketChild)}。未就学児と出場者本人は無料。</Sub>
          </Row>
          {settings.streamOpen && (
            <Row k="配信">
              {yen(p.stream)}
              <Sub>当日のライブ配信と、終了後のアーカイブ(1週間)。事前カード決済。</Sub>
            </Row>
          )}
          <Row k="締切">事前エントリー {formatJpDate(settings.entryDeadline)}まで</Row>
        </Card>

        <Card title="部門" en="DIVISION">
          <div className="space-y-2">
            {BF7_DIVISIONS.map((d) => {
              const left = remaining ? remaining[d.key] : null;
              return (
                <div key={d.key} className="flex items-center justify-between rounded-md px-3.5 py-3" style={{ background: NJS.N, border: `1.5px solid #2a3a85` }}>
                  <div>
                    <p className="text-[11px] font-black tracking-wide" style={{ color: NJS.L }}>オールスタイル</p>
                    <p className="text-base font-black text-white">{d.label}</p>
                    <p className="text-xs font-bold text-neutral-400">{d.note}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-bold text-neutral-400">{settings.capacity[d.key]}名限定</p>
                    <p className="text-sm font-black" style={{ color: NJS.Y }}>
                      {/* 人数は出さない(2026-12-05 TARO「何名埋まったかまで見えると面白くない」) */}
                      {countdown ? '受付開始前' : left !== null && left <= 0 ? '満員' : '受付中'}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-3 rounded-md px-3 py-2 text-xs font-bold leading-relaxed text-neutral-200" style={{ background: '#16235e80' }}>
            <span style={{ color: NJS.Y }}>ダブルエントリーOK！</span> U15の人はOPEN部門にも出られます(2部門目 +{yen(p.entryPerExtraDivision)})。
          </p>
          <Link
            href="/bf7/entries"
            className={`mt-4 ${njsLineBtnCls}`}
            style={njsLineBtnStyle}
          >
            エントリーリストを見る <NjsArrow />
          </Link>
        </Card>

        {showCast && (
          <Card title="審査員・DJ・MC" en="JUDGE / DJ / MC" id="cast">
            <Bf7CastList />
          </Card>
        )}

        <Card title="HIROスペシャルワークショップ" en="SPECIAL WORKSHOP 1/31 SUN" id="workshop">
          {/* HIROさんのWSだとひと目でわかるように写真を大きく(2026-12-04 TARO) */}
          <div className="relative overflow-hidden rounded-md" style={{ background: `linear-gradient(160deg, ${NJS.B} 0%, ${NJS.N} 70%)`, border: `2px solid ${NJS.K}` }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- 本人提供の切り抜き写真 */}
            <img src="/bf7/guest-hiro.webp" alt="HIRO" className="absolute bottom-0 right-0 h-[96%] w-auto object-contain object-bottom" />
            <div className="relative w-[62%] px-3.5 py-4">
              <p className={`text-[10px] tracking-[0.1em] ${bungee.className}`} style={{ color: NJS.Y }}>THE NEXT DAY</p>
              <p className={`text-[34px] leading-none text-white ${bungee.className}`} style={{ textShadow: `2px 2px 0 ${NJS.K}, 3px 3px 0 ${NJS.K}` }}>HIRO</p>
              <p className="mt-1 text-[11px] font-bold text-neutral-200">MIDDLE FILTER from 大阪</p>
              <p className="mt-3 text-sm font-black leading-snug text-white">バトルの翌日、<br />HIROさんの<br />ワークショップ開催！</p>
            </div>
          </div>
          <div className="mt-2">
            <Row k="日時">
              1月31日(日)
              <Sub>1st 13:30〜15:00</Sub>
              <Sub>2nd 15:15〜16:45</Sub>
            </Row>
            <Row k="会場">エル・パーク仙台<Sub>フィットネススタジオ</Sub></Row>
          </div>
          {njs ? (
            <Bf7NjsWideBtn href="/bf7/workshop" en="WORKSHOP" ja="内容・料金・申込はこちら" className="mt-3" />
          ) : (
            <Link
              href="/bf7/workshop"
              className={`mt-3 flex h-14 w-full items-center justify-center text-sm font-black ${plateDarkCls}`}
            >
              内容・料金・申込はこちら →
            </Link>
          )}
        </Card>

        {faqs.length > 0 && (
          <Card title="よくある質問" en="Q & A">
            <div className="divide-y divide-[#1f2d6e]">
              {faqs.map((item) => (
                <details key={item.q} className="group py-3">
                  <summary className="flex cursor-pointer items-start gap-2 text-sm font-bold text-neutral-100">
                    <span className={bungee.className} style={{ color: NJS.Y }}>Q</span>
                    <span className="flex-1">{item.q}</span>
                    <span className="text-neutral-500 transition-transform group-open:rotate-180">▾</span>
                  </summary>
                  <p className="mt-2 whitespace-pre-line pl-6 text-xs leading-relaxed text-neutral-300">{item.a}</p>
                </details>
              ))}
            </div>
          </Card>
        )}

        <p className="text-center text-xs text-neutral-400">
          お申込みの前に
          <Link href="/bf7/legal" className="mx-1 underline">
            注意事項・キャンセルポリシー
          </Link>
          をご確認ください
        </p>

        <Card title="主催" en="PRESENTED BY">
          <p className="text-sm font-bold text-white">BOOM DANCE SCHOOL</p>
          <p className="mt-1 text-xs leading-relaxed text-neutral-400">
            仙台のストリートダンススクール。初心者から現役バトラーまで、幅広いクラスがあります。
          </p>
          <a
            href="https://boom-sendai.com/trial/"
            target="_blank"
            rel="noopener noreferrer"
            className={`mt-4 ${njsLineBtnCls}`}
            style={njsLineBtnStyle}
          >
            体験レッスンを見る <NjsArrow />
          </a>
        </Card>
      </div>
      <div className="h-20" aria-hidden />
      <Bf7StickyBar entryOpen={entryOpen} ticketOpen={ticketOpen} />
    </div>
  );
}
