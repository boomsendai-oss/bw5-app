// src/lib/instagram.ts — Node.js runtime 専用。
//
// インスタストーリーズ(動画)の自動投稿。
// **Instagram API with Instagram Login** 方式を使う(Facebookページ不要・直接Instagramに繋ぐ)。
//   - OAuth認可: https://www.instagram.com/oauth/authorize (Instagram App ID)
//   - 短期トークン交換: POST https://api.instagram.com/oauth/access_token
//   - 長期トークン(60日): GET https://graph.instagram.com/access_token?grant_type=ig_exchange_token
//   - 更新: GET https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token
//   - 投稿: graph.instagram.com/{ig-user-id}/media (media_type=STORIES) → media_publish
//
// 認証情報は settings テーブルに保存(googleCalendar.ts と同じ方式):
//   instagram_access_token / instagram_token_issued_at / instagram_ig_user_id
//   (TARO個人は taro_ を頭に付けた同名キー。settingKeysFor 参照)
//
// 前提(TAROの一度きりの手動セットアップ):
//   1. Meta for Developers でアプリ作成 + Instagram製品追加(済: App ID 1039461798599574)
//   2. Instagramログイン設定でリダイレクトURI登録(済)
//   3. env に INSTAGRAM_APP_ID / INSTAGRAM_APP_SECRET を設定(Vercel環境変数)
//   4. BOOMのInstagramを**プロアカウント(ビジネス/クリエイター)**にしておく(投稿APIの必須要件)
//   5. /staff/instagram の「連携する」でOAuth同意(一度きり)
//
// 未設定の間は configured()=false で全処理をno-op化する。

import { getOne, execute } from './db';

/**
 * つないでいるInstagramアカウント。
 *  - 'boom' = BOOM公式(既定)。settings の instagram_* に保存
 *  - 'taro' = TARO個人(@taro_bsb・2026-12-04追加)。settings の taro_instagram_* に保存
 * 同じMetaアプリ(INSTAGRAM_APP_ID)で2つ目のアカウントとして認可する。
 * 個人アカウントの自動化は「投稿だけ」(自動リプ・フォロー・いいねはしない・2026-07-17の線引き)。
 */
export type IgAccount = 'boom' | 'taro';

export function parseIgAccount(v: string | null | undefined): IgAccount {
  return v === 'taro' ? 'taro' : 'boom';
}

export function settingKeysFor(account: IgAccount) {
  const p = account === 'taro' ? 'taro_' : '';
  return {
    token: `${p}instagram_access_token`,
    issuedAt: `${p}instagram_token_issued_at`,
    igUserId: `${p}instagram_ig_user_id`,
  };
}
const GRAPH = 'https://graph.instagram.com';
const GRAPH_VERSION = 'v21.0';

// Instagramログインで投稿+インサイト取得に必要なスコープ
// manage_insights = リーチ/プロフィールアクセス/フォロワー属性/ストーリー成績の取得用
// (追加後は再認可が必要。旧トークンのままだとインサイトAPIは403)
// manage_messages = DM受信(Webhook)・返信用(2026-10-07追加・instagramDm.ts)。追加後は再認可が必要。
const SCOPES = [
  'instagram_business_basic',
  'instagram_business_content_publish',
  'instagram_business_manage_insights',
  'instagram_business_manage_messages',
];

function getEnv() {
  const appId = process.env.INSTAGRAM_APP_ID;
  const appSecret = process.env.INSTAGRAM_APP_SECRET;
  return { appId, appSecret };
}

/** env が設定済みか (未設定ならcronは全部no-op) */
export function configured(): boolean {
  const { appId, appSecret } = getEnv();
  return !!(appId && appSecret);
}

function requireEnv() {
  const { appId, appSecret } = getEnv();
  if (!appId || !appSecret) {
    throw new Error('INSTAGRAM_APP_ID / INSTAGRAM_APP_SECRET が未設定です');
  }
  return { appId, appSecret };
}

export function getRedirectUri(origin: string): string {
  return `${origin.replace(/\/$/, '')}/api/staff/instagram/callback`;
}

/**
 * 連携(同意)用URLを生成。
 *
 * M20(横展開): Googleカレンダー連携と同一のCSRF対策。stateはコールバック側で
 * httpOnly cookieと照合する。Instagram連携は監査(2026-07-06)より後に追加されたため
 * 設計書のM20には載っていないが、欠陥は完全に同型なので同時に塞ぐ。
 */
export function buildConsentUrl(origin: string, state?: string): string {
  const { appId } = requireEnv();
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: getRedirectUri(origin),
    response_type: 'code',
    scope: SCOPES.join(','),
    ...(state ? { state } : {}),
  });
  return `https://www.instagram.com/oauth/authorize?${params.toString()}`;
}

async function upsertSetting(key: string, value: string): Promise<void> {
  await execute(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value]
  );
}

async function getSetting(key: string): Promise<string | undefined> {
  const row = await getOne('SELECT value FROM settings WHERE key = ?', [key]);
  return (row?.value as string | undefined) || undefined;
}

/**
 * 同意後のcodeを処理:
 *  1. code → 短期トークン(+ user_id)   POST api.instagram.com/oauth/access_token
 *  2. 短期 → 長期トークン(60日)          GET graph.instagram.com/access_token?grant_type=ig_exchange_token
 *  3. settingsに保存
 */
export async function exchangeAndStoreToken(
  code: string,
  origin: string,
  account: IgAccount = 'boom'
): Promise<{ igUserId: string }> {
  const { appId, appSecret } = requireEnv();
  const keys = settingKeysFor(account);

  // 1. 短期トークン (form-urlencoded)
  const form = new URLSearchParams({
    client_id: appId,
    client_secret: appSecret,
    grant_type: 'authorization_code',
    redirect_uri: getRedirectUri(origin),
    code: code.replace(/#_$/, ''), // Instagramは末尾に "#_" を付けることがある
  });
  const shortRes = await fetch('https://api.instagram.com/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const shortJson = await shortRes.json();
  if (!shortRes.ok || shortJson.error_type || shortJson.error) {
    throw new Error(`短期トークン取得失敗: ${JSON.stringify(shortJson)}`);
  }
  const shortToken = shortJson.access_token as string;
  // ⚠️ user_id をここから読むのは**数値で返ってきた場合に危険**。
  // IDは 2^53 を超えるので JSON.parse の時点で丸められることがある
  // (Threadsで実際に ...101 が ...100 になり投稿APIが落ちた)。
  // 文字列で返っている時だけ採用し、それ以外は下の /me で取り直す。
  const rawUserId = shortJson.user_id ?? shortJson.data?.[0]?.user_id;
  const igUserId = typeof rawUserId === 'string' ? rawUserId : '';
  if (!shortToken) throw new Error('短期アクセストークンが取得できませんでした');

  // 2. 長期トークン(60日)
  const longRes = await fetch(
    `${GRAPH}/access_token?grant_type=ig_exchange_token&client_secret=${appSecret}&access_token=${shortToken}`
  );
  const longJson = await longRes.json();
  if (!longRes.ok || longJson.error) {
    throw new Error(`長期トークン取得失敗: ${JSON.stringify(longJson.error ?? longJson)}`);
  }
  const longToken = longJson.access_token as string;
  if (!longToken) throw new Error('長期アクセストークンが取得できませんでした');

  // user_id が空なら /me で補完
  let finalUserId = igUserId;
  if (!finalUserId) {
    const meRes = await fetch(`${GRAPH}/me?fields=user_id&access_token=${longToken}`);
    const meJson = await meRes.json();
    finalUserId = String(meJson.user_id ?? meJson.id ?? '');
  }

  await Promise.all([
    upsertSetting(keys.token, longToken),
    upsertSetting(keys.issuedAt, new Date().toISOString()),
    upsertSetting(keys.igUserId, finalUserId),
  ]);

  return { igUserId: finalUserId };
}

export async function isConnected(account: IgAccount = 'boom'): Promise<boolean> {
  const tok = await getSetting(settingKeysFor(account).token);
  return !!tok;
}

export async function connectionStatus(account: IgAccount = 'boom'): Promise<{
  connected: boolean;
  igUserId?: string;
  tokenIssuedAt?: string;
  tokenAgeDays?: number;
}> {
  const keys = settingKeysFor(account);
  const [tok, igUserId, issuedAt] = await Promise.all([
    getSetting(keys.token),
    getSetting(keys.igUserId),
    getSetting(keys.issuedAt),
  ]);
  if (!tok) return { connected: false };
  const tokenAgeDays = issuedAt ? Math.floor((Date.now() - new Date(issuedAt).getTime()) / 86400000) : undefined;
  return { connected: true, igUserId, tokenIssuedAt: issuedAt, tokenAgeDays };
}

/**
 * 長期トークンは60日で失効。まだ有効なうち(発行から24時間以上経過が更新の必須条件)に
 * refresh_access_token で延長する。45日を超えたら更新する運用(cron経由で呼ぶ)。
 */
export async function refreshTokenIfStale(
  account: IgAccount = 'boom'
): Promise<{ refreshed: boolean; ageDays?: number }> {
  const keys = settingKeysFor(account);
  const status = await connectionStatus(account);
  if (!status.connected) return { refreshed: false };
  if ((status.tokenAgeDays ?? 0) < 45) return { refreshed: false, ageDays: status.tokenAgeDays };

  const currentToken = await getSetting(keys.token);
  const res = await fetch(`${GRAPH}/refresh_access_token?grant_type=ig_refresh_token&access_token=${currentToken}`);
  const json = await res.json();
  if (!res.ok || json.error) throw new Error(`トークン更新失敗: ${JSON.stringify(json.error ?? json)}`);
  const newToken = json.access_token as string;
  if (!newToken) throw new Error('更新後トークンが取得できませんでした');
  await Promise.all([upsertSetting(keys.token, newToken), upsertSetting(keys.issuedAt, new Date().toISOString())]);
  return { refreshed: true, ageDays: 0 };
}

/** DM送受信(instagramDm.ts)用: 保存済みトークンとIGユーザーIDを返す。未連携なら例外。 */
export async function getInstagramAuth(account: IgAccount = 'boom'): Promise<{ token: string; igUserId: string }> {
  return requireConnection(account);
}

export const GRAPH_BASE = `${GRAPH}/${GRAPH_VERSION}`;

async function requireConnection(account: IgAccount = 'boom'): Promise<{ token: string; igUserId: string }> {
  const keys = settingKeysFor(account);
  const token = await getSetting(keys.token);
  const igUserId = (await getSetting(keys.igUserId)) || 'me';
  if (!token) {
    if (account === 'taro') throw new Error('TARO個人のInstagramが未連携です');
    throw new Error('Instagram未連携です。/staff/instagram の「連携する」ボタンから連携してください');
  }
  return { token, igUserId };
}

/**
 * ストーリーズを投稿する(動画/画像共通)。
 *  1. POST /{ig-user-id}/media (video_url|image_url, media_type=STORIES) → creation_id
 *  2. コンテナのstatus_codeがFINISHEDになるまでポーリング(動画処理に数秒〜数十秒。画像はほぼ即時)
 *  3. POST /{ig-user-id}/media_publish (creation_id) → media id
 *
 * mediaUrl は公開URL必須(Metaサーバーがサーバー側で取得しにいく)。
 */
export type PublishStoryResult = {
  mediaId: string;
  mentionsApplied: string[];
  mentionsFailed: string[];
};

/** STORIESコンテナを1つ作成し creation_id を返す(失敗は throw)。指定メンションを user_tags で載せる。 */
async function createStoryContainer(
  base: string,
  token: string,
  mediaUrl: string,
  mediaType: 'video' | 'image',
  mentions: string[]
): Promise<string> {
  const payload: Record<string, unknown> = { media_type: 'STORIES', access_token: token };
  if (mediaType === 'video') payload.video_url = mediaUrl;
  else payload.image_url = mediaUrl;
  if (mentions.length > 0) payload.user_tags = mentions.map((username) => ({ username }));

  const createRes = await fetch(`${base}/media`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const createJson = await createRes.json();
  if (!createRes.ok || createJson.error) {
    throw new Error(`コンテナ作成失敗: ${JSON.stringify(createJson.error ?? createJson)}`);
  }
  return createJson.id as string;
}

async function publishStory(
  mediaUrl: string,
  mediaType: 'video' | 'image',
  mentionUsernames?: string[],
  account: IgAccount = 'boom'
): Promise<PublishStoryResult> {
  const { token, igUserId } = await requireConnection(account);
  const base = `${GRAPH}/${GRAPH_VERSION}/${igUserId}`;
  const requested = (mentionUsernames ?? []).filter((m) => typeof m === 'string' && m.length > 0);

  // ストーリーへのメンション(user_tags)。載せられなかったハンドルで投稿全体を落とさない:
  //   まず全件で試し、コンテナ作成が失敗したら1件ずつ足して「載せられる最大の部分集合」を求める。
  //   これで「不正/非公開ハンドル1件」でも「STORIESのタグ数上限」でも、正当なタグは最大限残し、
  //   落ちたハンドルは mentionsFailed として記録する(無言で全捨てにしない)。
  let creationId: string | null = null;
  let applied: string[] = [];
  const failed: string[] = [];

  try {
    creationId = await createStoryContainer(base, token, mediaUrl, mediaType, requested);
    applied = requested;
  } catch (e) {
    if (requested.length === 0) throw e; // メンション無しでも失敗=本当の障害
    for (const m of requested) {
      try {
        creationId = await createStoryContainer(base, token, mediaUrl, mediaType, [...applied, m]);
        applied.push(m);
      } catch {
        failed.push(m);
      }
    }
    if (creationId === null) {
      // 単独メンションも全滅→メンション無しで最終試行(ここで失敗すれば本当の障害としてthrow)
      creationId = await createStoryContainer(base, token, mediaUrl, mediaType, []);
      applied = [];
    }
  }

  // 動画処理待ち: 最大150秒、3秒間隔でポーリング(画像はほぼ即時FINISHED)。
  // 60秒だと呼び出し元(post-story)の関数寿命と同値になり、タイムアウトのthrowより先に
  // 関数ごと殺されて後始末(claim解放・エラーログ)が走らなかった。関数側を300秒に上げたので
  // ここは余裕を残した150秒にし、超過時は必ず自前のthrow→claim解放→次のcronで再試行に乗せる。
  const deadline = Date.now() + 150_000;
  let statusCode = 'IN_PROGRESS';
  while (Date.now() < deadline) {
    const sres = await fetch(`${GRAPH}/${GRAPH_VERSION}/${creationId}?fields=status_code&access_token=${token}`);
    const sjson = await sres.json();
    if (sjson.error) throw new Error(`コンテナ状態取得失敗: ${JSON.stringify(sjson.error)}`);
    statusCode = sjson.status_code;
    if (statusCode === 'FINISHED') break;
    if (statusCode === 'ERROR') throw new Error('動画コンテナの処理でエラーが発生しました');
    await new Promise((r) => setTimeout(r, 3000));
  }
  if (statusCode !== 'FINISHED') {
    throw new Error(`動画処理がタイムアウトしました(status=${statusCode})`);
  }

  const pubRes = await fetch(`${base}/media_publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ creation_id: creationId, access_token: token }),
  });
  const pubJson = await pubRes.json();
  if (!pubRes.ok || pubJson.error) {
    throw new Error(`公開失敗: ${JSON.stringify(pubJson.error ?? pubJson)}`);
  }
  return { mediaId: pubJson.id as string, mentionsApplied: applied, mentionsFailed: failed };
}

export async function publishStoryVideo(
  videoUrl: string,
  mentions?: string[],
  account: IgAccount = 'boom'
): Promise<PublishStoryResult> {
  return publishStory(videoUrl, 'video', mentions, account);
}

export async function publishStoryImage(
  imageUrl: string,
  mentions?: string[],
  account: IgAccount = 'boom'
): Promise<PublishStoryResult> {
  return publishStory(imageUrl, 'image', mentions, account);
}

export type MediaInsights = {
  reach?: number;
  views?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  saved?: number;
  replies?: number;
  total_interactions?: number;
  raw: string;
};

// メトリクス名はAPIバージョンで変わる(plays→views 等)ため候補セットを順に試し、
// 最初に通ったものを採用する。全滅= 投稿直後で未集計 or 権限不足 → null。
// 2026-07-20 実測: リールは1本目、ストーリーは2本目のセットが通る。
const INSIGHT_METRIC_SETS: Record<'reel' | 'story', string[]> = {
  reel: [
    'reach,views,likes,comments,shares,saved,total_interactions',
    'reach,plays,likes,comments,shares,saved',
    'reach',
  ],
  story: ['reach,replies,total_interactions', 'reach,replies', 'reach'],
};

/** 投稿1件のインサイトを取得(読み取りのみ)。scope=instagram_business_manage_insights が必要。 */
export async function fetchMediaInsights(
  mediaId: string,
  kind: 'reel' | 'story',
  account: IgAccount = 'boom'
): Promise<MediaInsights | null> {
  const { token } = await requireConnection(account);
  for (const metric of INSIGHT_METRIC_SETS[kind]) {
    const res = await fetch(
      `${GRAPH}/${GRAPH_VERSION}/${mediaId}/insights?metric=${metric}&access_token=${token}`
    );
    const json = await res.json();
    if (json.error) continue;
    const data: Array<{ name?: string; values?: Array<{ value?: unknown }> }> = json.data ?? [];
    const out: MediaInsights = { raw: JSON.stringify(data) };
    for (const d of data) {
      const v = d.values?.[0]?.value;
      if (typeof v !== 'number' || !d.name) continue;
      const key = d.name === 'plays' ? 'views' : d.name;
      if (
        key === 'reach' || key === 'views' || key === 'likes' || key === 'comments' ||
        key === 'shares' || key === 'saved' || key === 'replies' || key === 'total_interactions'
      ) {
        out[key] = v;
      }
    }
    return out;
  }
  return null;
}

/**
 * リール公開 (media_type=REELS)。
 *  1. POST /{ig-user-id}/media (video_url, caption, cover_url, share_to_feed)
 *  2. status_code=FINISHED までポーリング(リールはストーリーより処理が長いので最大4分)
 *  3. media_publish → permalink取得
 * 実証済みフロー: scripts/post_reel_once.mjs (2026-07-17 初投稿で検証)
 */
/**
 * 直近に公開されたメディアの一覧(id/permalink/timestamp)。
 * 公開APIが一時エラーを返しても実際は公開済みのことがある(2026-08-11 #72で実証:
 * media_publishがis_transientエラーを返したがIG側では19:02に公開されていた)。
 * 「失敗」と断定する前に、呼び出し側がこの一覧と既知のメディアIDを突き合わせて確認する。
 */
export async function listRecentMedia(
  limit = 5,
  account: IgAccount = 'boom'
): Promise<Array<{ id: string; permalink?: string; timestamp?: string }>> {
  const { token, igUserId } = await requireConnection(account);
  const res = await fetch(
    `${GRAPH}/${GRAPH_VERSION}/${igUserId}/media?fields=id,permalink,timestamp&limit=${limit}&access_token=${encodeURIComponent(token)}`
  );
  const json = await res.json();
  if (!res.ok || json.error) throw new Error(`メディア一覧取得失敗: ${JSON.stringify(json.error ?? json)}`);
  return (json.data ?? []) as Array<{ id: string; permalink?: string; timestamp?: string }>;
}

/** 共同投稿者の指定文字列(スペース/カンマ区切り)を、@を落とした最大3件の配列にする。 */
export function parseCollaborators(raw: string | null | undefined): string[] {
  return String(raw ?? '')
    .split(/[\s,、，]+/)
    .map((s) => s.replace(/^@+/, '').trim())
    .filter(Boolean)
    .slice(0, 3); // Instagram仕様: 共同投稿者は最大3人
}

export async function publishReel(
  videoUrl: string,
  caption: string,
  coverUrl?: string,
  collaborators?: string[],
  account: IgAccount = 'boom'
): Promise<{ mediaId: string; permalink?: string; collaboratorsApplied: string[]; collaboratorsDropped: string[] }> {
  const { token, igUserId } = await requireConnection(account);
  const base = `${GRAPH}/${GRAPH_VERSION}/${igUserId}`;
  const wanted = (collaborators ?? []).slice(0, 3);

  const buildPayload = (withCollab: boolean): Record<string, unknown> => {
    const p: Record<string, unknown> = {
      media_type: 'REELS',
      video_url: videoUrl,
      caption,
      share_to_feed: 'true',
      access_token: token,
    };
    if (coverUrl) p.cover_url = coverUrl;
    if (withCollab && wanted.length > 0) p.collaborators = JSON.stringify(wanted);
    return p;
  };

  const createContainer = async (withCollab: boolean) => {
    const res = await fetch(`${base}/media`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildPayload(withCollab)),
    });
    const json = await res.json();
    return { ok: res.ok && !json.error, json };
  };

  // 共同投稿の指定で弾かれても(非公開アカウント・ハンドル変更など)、リール自体は必ず出す。
  // 相手が非公開だとAPIが受け付けないため、失敗したら共同投稿なしで作り直す(TARO 2026-08-10)。
  // ストーリーのメンションと同じ「落ちた分だけ諦めて本体は出す」方針。
  let attempt = await createContainer(wanted.length > 0);
  let collaboratorsApplied = wanted;
  let collaboratorsDropped: string[] = [];
  if (!attempt.ok && wanted.length > 0) {
    console.warn(`共同投稿の指定でコンテナ作成に失敗→共同投稿なしで再試行: ${JSON.stringify(attempt.json.error ?? attempt.json)}`);
    attempt = await createContainer(false);
    collaboratorsApplied = [];
    collaboratorsDropped = wanted;
  }
  if (!attempt.ok) {
    throw new Error(`リールコンテナ作成失敗: ${JSON.stringify(attempt.json.error ?? attempt.json)}`);
  }
  const creationId = attempt.json.id as string;

  const deadline = Date.now() + 240_000;
  let statusCode = 'IN_PROGRESS';
  while (Date.now() < deadline) {
    const sres = await fetch(`${GRAPH}/${GRAPH_VERSION}/${creationId}?fields=status_code&access_token=${token}`);
    const sjson = await sres.json();
    if (sjson.error) throw new Error(`リールコンテナ状態取得失敗: ${JSON.stringify(sjson.error)}`);
    statusCode = sjson.status_code;
    if (statusCode === 'FINISHED') break;
    if (statusCode === 'ERROR') throw new Error('リール動画の処理でエラーが発生しました');
    await new Promise((r) => setTimeout(r, 5000));
  }
  if (statusCode !== 'FINISHED') {
    throw new Error(`リール動画処理がタイムアウトしました(status=${statusCode})`);
  }

  const pubRes = await fetch(`${base}/media_publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ creation_id: creationId, access_token: token }),
  });
  const pubJson = await pubRes.json();
  if (!pubRes.ok || pubJson.error) {
    throw new Error(`リール公開失敗: ${JSON.stringify(pubJson.error ?? pubJson)}`);
  }
  const mediaId = pubJson.id as string;

  let permalink: string | undefined;
  try {
    const pres = await fetch(`${GRAPH}/${GRAPH_VERSION}/${mediaId}?fields=permalink&access_token=${token}`);
    const pjson = await pres.json();
    if (!pjson.error) permalink = pjson.permalink as string;
  } catch {
    // permalinkは表示用なので失敗しても公開自体は成功扱い
  }
  return { mediaId, permalink, collaboratorsApplied, collaboratorsDropped };
}

// ── TARO個人アカウントの連携リンク(2026-12-04) ──────────────────────────────
// TAROがスマホで1回押すだけで連携できるよう、スタッフのログイン無しで開ける
// 使い捨ての合言葉(ticket)を settings に置く。期限つき・連携が済んだら消す。
// 発行はClaudeがDBに直接書く(scripts/issue_taro_ig_connect_ticket.mjs)。
const TARO_CONNECT_TICKET_KEY = 'taro_instagram_connect_ticket';

/** 保存済みの合言葉と照合する。値は "<ランダム文字列>|<期限ISO>"。 */
export async function verifyTaroConnectTicket(ticket: string | null | undefined): Promise<boolean> {
  if (!ticket || ticket.length < 20) return false;
  const saved = await getSetting(TARO_CONNECT_TICKET_KEY);
  if (!saved) return false;
  const [value, expiresAt] = saved.split('|');
  if (!value || !expiresAt) return false;
  if (Date.now() > new Date(expiresAt).getTime()) return false;
  const { timingSafeEqual } = await import('crypto');
  const a = Buffer.from(value);
  const b = Buffer.from(ticket);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function clearTaroConnectTicket(): Promise<void> {
  await execute('DELETE FROM settings WHERE key = ?', [TARO_CONNECT_TICKET_KEY]);
}

/** OAuthのstateにアカウントを載せる("taro.<uuid>")。cookieと丸ごと照合するので書き換えられない。 */
export function encodeOAuthState(account: IgAccount, nonce: string): string {
  return account === 'taro' ? `taro.${nonce}` : nonce;
}

export function accountFromOAuthState(state: string): IgAccount {
  return state.startsWith('taro.') ? 'taro' : 'boom';
}
