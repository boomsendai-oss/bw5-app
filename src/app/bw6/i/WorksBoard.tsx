// BW6 イントラのページの「全作品の曲と衣装」（12/11 TARO）。
// かぶりたくない人が、ほかの作品の使う曲と衣装の案を自分で見て決められるように（バランスを取れと求めるものではない）。
// 出すのは作品名・担当の名前・使う曲・衣装の案だけ。鍵の確かめは page.tsx（loadWorksBoard が生きている鍵の時だけ中身を返す）。
// スマホで読みやすいよう、表ではなく作品ごとのカードの並びにする。
import type { WorkBoardRow } from '@/lib/recitalInstructorAnswers';
import { Bw6Heading } from '@/components/recital/Bw6Look';

type Row = WorkBoardRow & { songDup: boolean; mine: boolean };

function Value({ text }: { text: string }) {
  return text === '' ? <span className="text-navy-700/50">未入力</span> : <span className="break-words">{text}</span>;
}

export function WorksBoard({ works }: { works: Row[] }) {
  return (
    <section className="space-y-3">
      <Bw6Heading sub="発表会の全作品で使う曲と、衣装の案の一覧です。ほかの作品と重なるのを避けたいときの参考にしてください。入力されていない項目は「未入力」と表示されます。">
        全作品の曲と衣装
      </Bw6Heading>
      {works.length === 0 ? (
        <p className="rounded-2xl bg-white p-5 text-navy-700 shadow-[0_2px_12px_rgba(16,16,64,0.08)]">作品は、まだありません。</p>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-2xl bg-white px-4 text-navy-700 shadow-[0_2px_12px_rgba(16,16,64,0.08)]">
          {works.map((w) => (
            <li key={w.workId} className={`space-y-1 py-3 ${w.mine ? '-mx-4 bg-brand-50 px-4' : ''}`}>
              <p className="text-base font-black leading-snug">
                <span className="mr-2 font-mono text-sm text-brand-700">{w.workCode}</span>
                {w.title}
                {w.mine && <span className="ml-2 inline-block rounded bg-brand-600 px-1.5 py-0.5 align-middle text-xs font-bold text-white">自分の作品</span>}
              </p>
              {w.instructors.length > 0 && <p className="text-sm text-navy-700/70">担当：{w.instructors.join('・')}</p>}
              <dl className="grid grid-cols-[4.5em_1fr] gap-x-2 gap-y-1 text-sm">
                <dt className="font-bold text-navy-700/70">使う曲</dt>
                <dd>
                  <Value text={w.song} />
                  {w.songDup && <span className="ml-2 inline-block rounded bg-amber-100 px-1.5 text-xs font-bold text-amber-800">同じ曲あり</span>}
                </dd>
                <dt className="font-bold text-navy-700/70">衣装の案</dt>
                <dd><Value text={w.costume} /></dd>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
