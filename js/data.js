// データの読み込み。
// manifest.json を最初に読み、そこに書かれたハッシュ付きファイル名を読む。
// 各ファイルには manifest の dataVersion をクエリに付ける。付けないと、更新したのに
// ブラウザが古い JSON を使い続けて「反映されない」事故が起きる。
//
// このアプリは表示するだけで、正しさの判断（列ずれ・名寄せ・切り捨て・欠測処理）は
// すべて ETL 側（Python）で済ませてある。ここに条件分岐を増やさないこと。

// js/ の1つ上（リポジトリのルート）を基準にする。GitHub Pages のサブパスでも動く。
const BASE = new URL('../', import.meta.url).href;
const cache = new Map();

let manifestPromise = null;

export function manifest() {
  if (!manifestPromise) {
    manifestPromise = fetch(BASE + 'data/manifest.json', { cache: 'no-cache' })
      .then((r) => {
        if (!r.ok) throw new Error('manifest.json が読めません (' + r.status + ')');
        return r.json();
      });
  }
  return manifestPromise;
}

async function load(path) {
  if (cache.has(path)) return cache.get(path);
  const m = await manifest();
  const p = fetch(BASE + 'data/' + path + '?v=' + encodeURIComponent(m.dataVersion))
    .then((r) => {
      if (!r.ok) throw new Error(path + ' が読めません (' + r.status + ')');
      return r.json();
    });
  cache.set(path, p);
  return p;
}

async function fileOf(key) {
  const m = await manifest();
  const f = m.files && m.files[key];
  if (!f) throw new Error('manifest.json に ' + key + ' がありません');
  return f;
}

export const events = async () => load(await fileOf('events'));
// 一覧用の軽い大会データ（出典・進行・ラウンドの審判などを除いたもの）。トップ・選手ページ・大会ページの最初の読み込みに使う。
// events（約 5MB）はどのページも全部読んでいた。古い manifest（events_index が無い）では events を読む
export async function eventsIndex() {
  const m = await manifest();
  return load((m.files && m.files.events_index) || await fileOf('events'));
}
// その大会のシーズンの大会データ（events と同じ中身をシーズンごとに分けたもの）。大会ページが使う
export async function eventsOfSeason(season) {
  const m = await manifest();
  const f = m.files && m.files.events_season && m.files.events_season[season];
  return load(f || await fileOf('events'));
}
export const athletes = async () => load(await fileOf('athletes'));
export const lines = async () => load(await fileOf('lines'));
export const rules = async () => load(await fileOf('rules'));

export async function seasons() {
  const m = await manifest();
  return Object.keys((m.files && m.files.runs) || {}).sort();
}

export async function runs(season) {
  const m = await manifest();
  const f = m.files && m.files.runs && m.files.runs[season];
  if (!f) throw new Error('シーズン ' + season + ' のランファイルがありません');
  return load(f);
}

// 選手ページ用: その選手の記録が入ったファイルだけを読む（athletes の runs_shard。全シーズンの記録 約 60MB は読まない）。
// 戻り値 { runs: 同じファイルに入った選手たちの記録, round_sizes: { round_id: 人数 } }
export async function athleteRuns(athlete) {
  const m = await manifest();
  const f = m.files && m.files.athlete_runs && m.files.athlete_runs[athlete.runs_shard];
  if (!f) throw new Error('選手 ' + athlete.athlete_id + ' の記録のファイルがありません');
  return load(f);
}

// round_id → { event, round } の索引。ラン側からラウンド情報（ペースタイム・審判）を引く。
export async function roundIndex() {
  const map = new Map();
  for (const ev of await events()) {
    for (const r of ev.rounds || []) map.set(r.round_id, { event: ev, round: r });
  }
  return map;
}

// ランごとの映像。run_id → 映像を開く URL の Map。
// 映像は付け足しなので、videos/videos.json が無い・壊れているときも空の Map を返し、
// 1大会ぶんの書き間違いはその大会だけを飛ばす。遅いときに結果を待たせないよう、
// 画面側は結果を先に描き、これが届いてから描き直す。
// dataVersion とは別に更新されるため、毎回サーバーに確かめる。
export async function videos() {
  const map = new Map();
  try {
    const r = await fetch(BASE + 'videos/videos.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('videos.json が読めません (' + r.status + ')');
    for (const set of (await r.json()).sets) {
      try {
        const urls = Object.entries(set.files).map(([runId, file]) => [runId, videoUrl(set.folder_url, file, (set.file_ids || {})[file])]);
        for (const [runId, url] of urls) if (url) map.set(runId, url);
        const missing = set.file_ids ? Object.values(set.files).filter((f) => !set.file_ids[f]) : [];
        if (missing.length) console.warn('file_ids に無い映像があります（' + set.label + '）：' + missing.join(', '));
      } catch (err) {
        console.warn('映像のリンクを表示しません（' + (set && set.label) + '）：' + err.message);
      }
    }
  } catch (err) {
    console.warn('映像のリンクを表示しません：' + err.message);
  }
  return map;
}

// 共有フォルダの URL とファイル名から、その映像を開く URL を作る。フォルダの URL が空なら null。
// ファイルの番号（file_ids）があれば動画そのものの URL にする。www.dropbox.com の URL は、Dropbox アプリの入った
// スマホではアプリに渡り、その映像ではなくフォルダの一覧が開いてしまうため。番号が無い映像は Dropbox の画面で開く。
function videoUrl(folderUrl, file, fileId) {
  if (!folderUrl) return null;
  const u = new URL(folderUrl);
  if (u.protocol !== 'https:') throw new Error('https でない URL です');
  const folder = u.pathname.match(/^\/scl\/fo\/[^/]+\//);
  const rlkey = u.searchParams.get('rlkey');
  if (typeof fileId === 'string' && fileId && folder && rlkey) {
    return 'https://dl.dropboxusercontent.com' + folder[0] + encodeURIComponent(fileId) + '/' + encodeURIComponent(file)
      + '?' + new URLSearchParams({ rlkey, raw: '1' });
  }
  u.searchParams.set('preview', file);
  return u.href;
}

export async function athleteMap() {
  const list = await athletes();
  return new Map(list.map((a) => [a.athlete_id, a]));
}

export async function lineMap() {
  const list = await lines();
  return new Map(list.map((l) => [l.round_id, l]));
}
