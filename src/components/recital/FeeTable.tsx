// BW6 発表会の料金の早見（表だけ。04 4-2「料金の早見に書くこと」）。数は feeTableFromRules（料金の規則）から。
// 12/3 TARO：料金のページでは「くわしい料金表」として たたんで出す（上は「金額を調べる」）。
// 12/3 TARO「文字が多い」→ 表の上に協力チケットの絵と1行。お支払いの説明は短い箇条に。
import { Bw6IconRow } from '@/components/recital/Bw6Look';
import { jpDate, yenJa, type FeeTableData } from '@/lib/recitalPublic';

const thCls = 'border border-sand-200 bg-sand-100 px-3 py-2 text-left font-bold';
const tdCls = 'border border-sand-200 px-3 py-2';

// cardOn=false（設定 pay_methods=bank。12/11）の時は、払い方を「銀行振込」だけにし、カードの手数料の1行を出さない。
export function FeeTable({ table, payDue, extraCostsText, cardOn = true }: { table: FeeTableData; payDue: string; extraCostsText: string; cardOn?: boolean }) {
  const n = table.first.length;
  return (
    <section className="space-y-5 text-sm leading-relaxed text-navy-700">
      <Bw6IconRow name="tickets" title="協力チケットを、1家族に3枚お渡しします。">
        発表会に入場いただけるチケットです。ご家族の入場にお使いいただけるほか、ご友人などへの販売も可能です。
      </Bw6IconRow>
      <div>
        <h3 className="mb-2 text-base font-bold">1人目</h3>
        <table className="w-full border-collapse bg-white">
          <thead>
            <tr>
              <th className={thCls}>作品の数</th>
              <th className={`${thCls} text-right`}>金額</th>
            </tr>
          </thead>
          <tbody>
            {table.first.map((yen, i) => (
              <tr key={i}>
                <td className={tdCls}>{i + 1}作品</td>
                <td className={`${tdCls} text-right tabular-nums`}>{yenJa(yen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2">
          ご家族の2人目以降は、1作品 {yenJa(table.familyFirst)}、2作品目から1作品ごとに +{yenJa(table.familyAdd)}です。お1人 {n} 作品までお申し込みいただけます。
        </p>
      </div>

      <div>
        <h3 className="mb-2 text-base font-bold">ご家族の料金例</h3>
        <table className="w-full border-collapse bg-white">
          <tbody>
            {table.examples.map((e) => (
              <tr key={e.label}>
                <td className={tdCls}>{e.label}</td>
                <td className={`${tdCls} text-right tabular-nums`}>{yenJa(e.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2">ご家族の中で、最もお得になる組み合わせで計算しています。</p>
      </div>

      <div className="space-y-1">
        <h3 className="mb-2 text-base font-bold">お支払いについて</h3>
        <ul className="list-disc space-y-1 pl-5">
          <li>お申し込みを先に済ませていただいて大丈夫です</li>
          <li>お支払い期限：<span className="font-bold">{jpDate(payDue)}</span></li>
          <li>お支払いの確認をもって、お申し込み完了となります</li>
          <li>{cardOn ? 'クレジットカードまたは銀行振込' : '銀行振込'}（振込手数料はお客様のご負担）</li>
          {/* 手数料の分け方（D5 2-6）。この1文はこちらで決めた仮の文。12/8 に TARO が見る */}
          {cardOn && <li>クレジットカードの決済手数料は、スクールが負担いたします</li>}
          <li className="font-bold">お支払い後のご返金はいたしかねます</li>
        </ul>
      </div>

      {extraCostsText.trim() !== '' && (
        <div>
          <h3 className="mb-2 text-base font-bold">そのほかの費用</h3>
          <p className="whitespace-pre-wrap">{extraCostsText}</p>
        </div>
      )}
    </section>
  );
}
