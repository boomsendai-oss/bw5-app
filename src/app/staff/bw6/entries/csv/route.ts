// スタッフ：BW6 発表会の申込の一覧の CSV（段階2 Task 11）。?kind=household|person|cast、作品ごとは ?work= で1作品にしぼれる。
// 個人情報を出すので withAuth で本検証する（規約4.5）。?ev= は pickStaffEventKey で決まった3つだけ。
// メール・電話・生年月日・インスタは入れない（entriesCsv）。ファイル名に名前を入れない。
import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/eventAuth';
import { todayJst } from '@/lib/dateJst';
import { pickStaffEventKey } from '@/lib/recital';
import { listCastRows, listEntryRows, listPersonRows } from '@/lib/recitalDb';
import { entriesCsv, type EntriesCsvKind } from '@/lib/recitalCsv';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const KINDS: readonly EntriesCsvKind[] = ['household', 'person', 'cast'];

export const GET = withAuth(async (req: NextRequest) => {
  const sp = req.nextUrl.searchParams;
  const ev = pickStaffEventKey(sp.get('ev'));
  const kindParam = sp.get('kind') ?? 'household';
  const kind: EntriesCsvKind = (KINDS as readonly string[]).includes(kindParam) ? (kindParam as EntriesCsvKind) : 'household';
  let csv: string;
  if (kind === 'person') {
    csv = entriesCsv('person', await listPersonRows(ev));
  } else if (kind === 'cast') {
    const w = Number(sp.get('work'));
    csv = entriesCsv('cast', await listCastRows(ev, Number.isInteger(w) && w > 0 ? w : undefined));
  } else {
    csv = entriesCsv('household', await listEntryRows(ev));
  }
  const ymd = todayJst().replaceAll('-', '');
  // Excel・Numbers で文字化けしないよう BOM を付ける
  return new NextResponse('﻿' + csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="bw6_${kind}_${ymd}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
});
