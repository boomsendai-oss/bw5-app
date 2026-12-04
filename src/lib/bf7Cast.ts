// BF7(vol.7)のジャッジ・DJ・MC。表記・経歴は本人からLINEでもらったもの(2026-11-24 Friday / 11-27 YUKA)。
// ⚠️ announced=false の間は公開ページに出さない(スタッフのログイン中の下見だけに出す)。
//    公開してよいかはTAROが決める。出すときは announced を true にするだけ。
// 並べ方はvol.6と同じ(TARO 2026-11-27「HIROさんとFriday・YUKAで見せ方に差がある」)
//   審査員=3人を同じ大きさで横に並べる(大手のバトルと同じ型・TARO 2026-11-27)。紹介文は下で畳む
//   DJ・MC=小さいカードを横に並べる
export const BF7_CAST_ANNOUNCED = true; // 2026-12-02 TARO「審査員の欄は外に出した方がいい」

export type Bf7CastMember = {
  role: 'JUDGE' | 'BATTLE DJ' | 'FLOOR DJ' | 'MC';
  name: string;
  /** 審査員カードの上に付ける印(HIROさんの SPECIAL GUEST) */
  badge?: string;
  /** 所属チーム(本人の書いた表記のまま) */
  team?: string;
  /** ジャンル / 拠点 の1行 */
  meta?: string;
  /** public/bf7/ 以下の写真。どれも正方形。無ければ名前だけ */
  photo?: string;
  /** 切り抜き写真(背景が透明)は背景にグラデーションを敷く */
  cutout?: boolean;
  bio?: string;
  /** 「主な戦績を見る」で開く行 */
  records?: string[];
  /** 見出しごとに分けた経歴(HIROさん: CONTEST / BATTLE など)。records より先に出す */
  recordGroups?: { head: string; items: string[] }[];
  /** まだ決まっていない枠(「ブッキング中」と出し、押してもプロフィールは開かない) */
  booking?: boolean;
  /** プロフィールからワークショップへ飛ぶ入口(HIROさん・TARO 2026-12-03) */
  workshop?: { href: string; when: string };
};

export const BF7_JUDGES: Bf7CastMember[] = [
  {
    role: 'JUDGE',
    badge: 'SPECIAL GUEST',
    name: 'HIRO',
    team: 'MIDDLE FILTER',
    meta: 'HIPHOP / 大阪', // ジャンル表記は TARO 2026-12-04
    photo: '/bf7/judge-hiro-sq.webp',
    workshop: { href: '/bf7/workshop', when: '1/31(日)' },
    // 戦績は第一弾の告知文(10/26 HIROさん本人が確認・訂正済み)と同じ表記。大文字小文字・スペースは本人指定のまま
    recordGroups: [
      { head: 'CONTEST', items: ['JAPAN DANCE DELIGHT vol.16 final 3rd place', 'JAPAN DANCE DELIGHT FINALIST vol.11 / 16 / 17 / 19 / 20 / 30'] },
      { head: 'BATTLE', items: ['LIVING LARGE hiphop solo 優勝', 'ULTIMATE 1000 house solo 優勝', 'THE GAME 2005 hiphop solo 2nd place'] },
      { head: 'CHOREOGRAPHY', items: ['F.O.H / MASAYA from L L brother s / THE RAMPAGE / PSYCHIC FEVER from EXILE TRIBE'] },
      { head: 'OVERSEAS', items: ['シンガポール・台湾・中国・韓国'] },
    ],
    // ⚠️表記は本人の指定で「HIRO」・「牽引し広めつづける」(2026-10-21)
    bio:
      '90年代より大阪を拠点に活動。MIDDLE SCHOOL(new jack swing / 90s HIPHOP)を牽引し広めつづける、唯一無二の伝道師的存在。国内・海外のイベント、SHOW、WORKSHOP、振付、コンテスト審査まで幅広く活動している。',
  },
  {
    role: 'JUDGE',
    name: 'Friday',
    team: 'flying beats / marvel zom bboyz',
    meta: 'BREAK / 山形', // ジャンルはTAROが12/4に「このままでOK」と決定
    photo: '/bf7/judge-friday-sq.webp',
    bio:
      '山形を代表する老舗crew flying beatsの3代目リーダー。宮城・福島・秋田・山形のメンバーで構成されるmarvel zom bboyzに所属し、東北・全国での受賞歴も有り。現在は若手育成に力を入れながら、自分の踊りも継続して活動中。',
  },
  {
    role: 'JUDGE',
    name: 'YUKA',
    team: 'Stanza',
    meta: 'POP / 仙台',
    photo: '/bf7/judge-yuka-sq.webp',
    records: [
      'WDC 東北予選 優勝(2014・2015・2016・2017・2018)',
      "FreeStyle Session JAPAN 2016 POPPIN' SOLO BATTLE 優勝",
      'SHIROFES. 2017 ALL STYLE 2ON2 DEADLY DUO 準優勝',
      'JAPAN DANCE DELIGHT VOL.26 FINALIST',
    ],
  },
];

export const BF7_CREW: Bf7CastMember[] = [
  // 本人のプロフィール(2026-12-01 LINE)：DJネーム「太郎マック」・仙台・YURERU / 剛田タヒチ / MINT JAMS・経歴なし
  // ページの表記はTARO決定の「DJ 太郎MAC」(2026-11-27)。写真は12/2に受領
  {
    role: 'BATTLE DJ',
    name: 'DJ 太郎MAC',
    team: 'YURERU / 剛田タヒチ / MINT JAMS',
    meta: '仙台',
    photo: '/bf7/dj-taromac-sq.webp',
  },
  // MCは「ブッキング中」と出す(2026-12-03 TARO「MCを自分がやるかはまだ伏せておきたい」)。
  // MCはTAROで決まっている(2026-11-27)が、公表するまでは名前と写真を出さない。
  // 公表するときは下の行を、TAROの行(role 'MC'・name 'TARO'・team 'TARO&TAKE / BSB'・meta '仙台'・photo '/bf7/mc-taro-sq.webp')に戻す
  // フロアDJは前回に続きayumi。12/4 本人承諾→TARO「今出す」(2026-12-04)。写真はvol.6と同じ
  {
    role: 'FLOOR DJ',
    name: 'DJ ayumi',
    meta: '宮城',
    photo: '/bf7/dj-ayumi.jpg',
  },
  { role: 'MC', name: 'BOOKING...', booking: true },
];
