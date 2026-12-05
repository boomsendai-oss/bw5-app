'use client';

// 決済から戻った直後、Stripeからの知らせが届くまでの数秒だけ、画面を自動で読み込み直す。
import { useEffect } from 'react';

export default function AutoReload({ seconds = 3 }: { seconds?: number }) {
  useEffect(() => {
    const id = setTimeout(() => window.location.reload(), seconds * 1000);
    return () => clearTimeout(id);
  }, [seconds]);
  return null;
}
