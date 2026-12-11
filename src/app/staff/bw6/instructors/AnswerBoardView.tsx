// BW6 発表会のスタッフ画面：イントラが自分のページで入れた答え（11/22 TARO の答え）を見るだけの所。
// 使う曲の一覧（同じ曲が2つ以上の作品にあれば印）・衣装の案の一覧（12/11）・Tシャツのサイズの数とまだの人・リハに出られる日の表（イントラ × 日）。
import { weekdayJst } from '@/lib/dateJst';
import { rehearsalCellText } from '@/lib/recitalInstructorAnswers';
import type { AnswerBoard } from '@/lib/recitalInstructorAnswersDb';

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
const box = 'rounded-xl border border-sand-200 bg-white p-4 text-navy-700';

function dayLabel(d: string): string {
  const [, m, day] = d.split('-').map(Number);
  return `${m}/${day}（${WEEK[weekdayJst(d)]}）`;
}

export default function AnswerBoardView({ board }: { board: AnswerBoard }) {
  const dupCount = board.songs.filter((s) => s.dup).length;
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold text-navy-800">イントラが入れた答え</h2>

      <section className={box}>
        <h3 className="font-bold text-navy-800">使う曲 {board.songs.length}作品</h3>
        {dupCount > 0 && <p className="mt-1 text-sm font-bold text-red-700">同じ曲が {dupCount}作品にあります（印の行）。</p>}
        {board.songs.length === 0 ? (
          <p className="mt-1 text-sm text-sand-800">まだ入っていません。</p>
        ) : (
          <ul className="mt-2 divide-y divide-sand-100 text-sm">
            {board.songs.map((s) => (
              <li key={s.workId} className={`flex flex-wrap gap-x-3 py-1.5 ${s.dup ? 'bg-red-50' : ''}`}>
                <span className="font-mono font-bold text-brand-700">{s.workCode}</span>
                <span className="min-w-0 flex-1 break-words">{s.workTitle}<span className="ml-2 text-xs text-sand-800">{s.instructor}</span></span>
                <span className="break-words">{s.dup && <span className="mr-1 rounded bg-red-100 px-1.5 text-xs font-bold text-red-700">同じ曲</span>}{s.song}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={box}>
        <h3 className="font-bold text-navy-800">衣装の案 {board.costumes.length}作品</h3>
        {board.costumes.length === 0 ? (
          <p className="mt-1 text-sm text-sand-800">まだ入っていません。</p>
        ) : (
          <ul className="mt-2 divide-y divide-sand-100 text-sm">
            {board.costumes.map((c) => (
              <li key={c.workId} className="flex flex-wrap gap-x-3 py-1.5">
                <span className="font-mono font-bold text-brand-700">{c.workCode}</span>
                <span className="min-w-0 flex-1 break-words">{c.workTitle}<span className="ml-2 text-xs text-sand-800">{c.instructor}</span></span>
                <span className="break-words">{c.costume}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={box}>
        <h3 className="font-bold text-navy-800">Tシャツのサイズ</h3>
        <ul className="mt-2 flex flex-wrap gap-2 text-sm">
          {board.tshirt.counts.map((c) => (
            <li key={c.size} className="rounded border border-sand-200 px-2 py-1">{c.size} <span className="font-bold">{c.n}人</span></li>
          ))}
        </ul>
        <p className="mt-2 text-sm">
          まだの人 {board.tshirt.missing.length}人{board.tshirt.missing.length > 0 ? `：${board.tshirt.missing.join('、')}` : ''}
        </p>
      </section>

      <section className={box}>
        <h3 className="font-bold text-navy-800">リハに出られる日</h3>
        {board.rehearsal.dates.length === 0 ? (
          <p className="mt-1 text-sm text-sand-800">リハの日が、まだ入っていません（設定の画面の「リハの日」）。</p>
        ) : (
          <>
          <p className="mt-1 text-xs text-sand-800">空のます目は、まだ答えていない日です（日を足したあとも、ここが空になります）。</p>
          <div className="mt-2 overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-sand-200 text-left">
                  <th className="py-1 pr-3">イントラ</th>
                  {board.rehearsal.dates.map((d) => <th key={d} className="whitespace-nowrap py-1 pr-3">{dayLabel(d)}</th>)}
                </tr>
              </thead>
              <tbody>
                {board.rehearsal.rows.map((r, i) => (
                  <tr key={`${r.name}:${i}`} className="border-b border-sand-100 align-top">
                    <td className="whitespace-nowrap py-1 pr-3 font-bold">{r.name}</td>
                    {r.cells.map((c, j) => (
                      <td key={j} className={`py-1 pr-3 ${c != null && c.can === 'no' ? 'text-red-700' : ''}`}>{c == null ? '' : rehearsalCellText(c)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>
    </div>
  );
}
