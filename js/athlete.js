// ページ② 選手。athlete.html?id=<athlete_id>
// キャリア年表（系列をまたいで新しい順）、得点の推移、自己ベスト、ジャンプ構成。
import * as data from './data.js';
import {
  el, clear, num, mountNav, errorBox, eventShortName, genderLabel, roundLabel, tierBadge, TIER_SHORT, athleteMatches,
  athleteHref, eventHref, queryParam, statusBadge, isNarrow, onWidthChange, videoLink,
} from './ui.js';

let athletes = [];
let runs = [];
let rounds = new Map();   // round_id → { event, round }
let manifest = null;
let videos = new Map();   // run_id → 映像の URL（映像のあるランだけ）

function renderSearch(query) {
  const box = clear(document.getElementById('results'));
  const list = query ? athletes.filter((a) => athleteMatches(a, query)) : athletes.filter((a) => a.mic);
  if (!query) box.append(el('p', { class: 'meta', text: list.length ? 'MIC の選手' : '選手名を入力してください（部分一致）。' }));
  // かな・ローマ字の別名は、その表記で印字された大会に出た選手にしか無い（ローマ字は FIS 様式の大会、かなはごく一部）。
  // 見つからないときは漢字を案内する
  if (query && !list.length) { box.append(el('p', { class: 'meta', text: '該当する選手がいません。漢字で試してください（かな・ローマ字では見つからない選手がいます）。' })); return; }
  if (query) box.append(el('p', { class: 'meta', text: list.length + ' 名' }));
  const tbody = el('tbody');
  for (const a of list.slice(0, 200)) {
    tbody.append(el('tr', {}, [
      el('td', {}, [el('a', { href: athleteHref(a.athlete_id), text: a.name })]),
      el('td', { text: [a.affiliation, a.club].filter(Boolean).join(' ') }),
      el('td', { text: (a.aliases || []).join('、') }),
      el('td', { class: 'num', text: a.n_results }),
      el('td', { class: 'num', text: a.best ? num(a.best.run_score) : '—' }),
      el('td', { text: (a.seasons || []).slice(-1)[0] || '' }),
    ]));
  }
  box.append(el('div', { class: 'table-wrap' }, el('table', {}, [
    el('thead', {}, el('tr', {}, ['選手', '所属', '別名', '記録', '自己ベスト', '最新シーズン'].map((t) => el('th', { class: 'no-sort', text: t })))),
    tbody,
  ])));
}

function renderProfile(a) {
  const box = clear(document.getElementById('profile'));
  box.append(el('h2', { text: a.name }));
  const kv = el('div', { class: 'kv' });
  const add = (k, v) => { if (v) kv.append(el('div', {}, [el('strong', { text: k + '：' }), v])); };
  add('所属', [a.affiliation, a.club].filter(Boolean).join(' '));
  add('別名', (a.aliases || []).join('、'));
  add('FIS コード', a.fis_code);
  add('SAJ 番号', a.saj_no);
  add('生年', a.yb ? String(a.yb) : null);
  add('出場シーズン', (a.seasons || []).join('、'));
  if (a.best) {
    // 自己ベストの走りからラウンドを引く。run_id の末尾を削って round_id を作ると、選手 ID に '-' がある選手（saj-…・x-…）と
    // 2 本の良い方の走り（…-R1）で大会名が出なかった
    const bestRun = runs.find((r) => r.run_id === a.best.run_id);
    const ctx = bestRun ? rounds.get(bestRun.round_id) : null;
    add('自己ベスト', num(a.best.run_score) + ' 点' + (ctx ? '（' + eventShortName(ctx.event) + ' ' + genderLabel(ctx.round.gender) + ' ' + roundLabel(ctx.round) + '）' : ''));
  }
  const hist = (a.affiliation_history || []);
  if (hist.length > 1) add('所属の履歴', hist.map((h) => [h.affiliation, h.club].filter(Boolean).join(' ') + '（' + h.from + (h.to !== h.from ? '〜' + h.to : '') + '）').join('、'));
  box.append(kv);
}

// 年表に出す場所。会場の印字が無い大会（国内の旧様式など）は大会名を出す（「B級公認大会 2012-13」だけではどの大会か分からない）
const placeOf = (ev) => ev.venue || ev.name_ja || '';

// 年表・推移は 1 ラウンド 1 本（採用の走り）。allRuns: true なら、2 本の良い方の決勝のもう 1 本（q_block R1・R2 の採用外。
// 正式な走り）も含める（Q2 報告の Q1 参考は Q1 のラウンドと同じ走りなので含めない）
function myRuns(a, allRuns = false) {
  return runs.filter((r) => r.athlete_id === a.athlete_id
      && (r.counting !== false || (allRuns && (r.q_block === 'R1' || r.q_block === 'R2'))))
    .map((r) => ({ run: r, ctx: rounds.get(r.round_id) }))
    .filter((x) => x.ctx)
    .sort((x, y) => (y.run.date || '').localeCompare(x.run.date || '') || (y.ctx.event.event_id).localeCompare(x.ctx.event.event_id)
      || ['Q', 'Q1', 'Q2', 'F1', 'F2', 'F3'].indexOf(y.run.round) - ['Q', 'Q1', 'Q2', 'F1', 'F2', 'F3'].indexOf(x.run.round));
}

function renderHistory(a) {
  const box = clear(document.getElementById('history'));
  const list = myRuns(a);
  if (!list.length) { box.append(el('p', { class: 'meta', text: '記録がありません。' })); return; }
  if (isNarrow()) { box.append(historyCards(list)); return; }
  let season = null;
  const tbody = el('tbody');
  for (const { run, ctx } of list) {
    if (run.season !== season) {
      season = run.season;
      tbody.append(el('tr', { class: 'season-row' }, el('td', { colspan: 9, text: season + ' シーズン' })));
    }
    const n = ctx.roundSize || '';
    tbody.append(el('tr', {}, [
      el('td', { text: run.date || '' }),
      el('td', {}, el('a', { href: eventHref(ctx.event.event_id, run.round_id), text: eventShortName(ctx.event) + (ctx.event.name_ja ? '' : '') })),
      el('td', { class: 'place', text: placeOf(ctx.event), title: placeOf(ctx.event) || null }),
      el('td', {}, [genderLabel(run.gender) + ' ' + roundLabel(ctx.round), videoLink(videos.get(run.run_id), run)]),
      el('td', { class: 'num' }, [run.rank ? run.rank + ' / ' + n : '—', ...statusBadge(run)]),
      el('td', { class: 'num', text: run.run_score !== null && run.run_score !== undefined ? num(run.run_score) : '—' }),
      el('td', { class: 'num', text: run.tier === 'detail' && run.status === 'OK' ? num(run.turns_total) + ' / ' + num(run.air_total) + ' / ' + num(run.time_points) : '' }),
      el('td', { text: (run.air || []).map((x) => x.jump).join('・') }),
      el('td', {}, el('span', { class: 'badge tier tier-' + run.tier, text: TIER_SHORT[run.tier] || run.tier })),
    ]));
  }
  box.append(el('div', { class: 'table-wrap' }, el('table', { class: 'timeline' }, [
    el('thead', {}, el('tr', {}, ['日付', '大会', '会場・大会名', 'ラウンド', '順位 / 人数', '得点', 'ターン / エア / タイム点', 'ジャンプ', '記録'].map((t) => el('th', { class: 'no-sort', text: t })))),
    tbody,
  ])));
}

// ---- スマホ：年表をシーズンごとに折りたためるカードにする（9 列の表は横スクロールになるため） ----
// 1 枚 = 1 本の滑走。日付・大会名（結果表へ）／ラウンド・順位・得点／ターン・エア・タイム点とジャンプ。最新シーズンだけ開く。
function historyCard(run, ctx) {
  const detail = run.tier === 'detail' && run.status === 'OK';
  const jumps = (run.air || []).map((x) => x.jump).filter(Boolean).join('・');
  const card = el('a', { class: 'hist-card', href: eventHref(ctx.event.event_id, run.round_id) }, [
    el('div', { class: 'hc-top' }, [
      el('span', { class: 'hc-date', text: run.date || '' }),
      el('span', { class: 'hc-event', text: eventShortName(ctx.event) }),
      el('span', { class: 'badge tier tier-' + run.tier + ' hc-tier', text: TIER_SHORT[run.tier] || run.tier }),
    ]),
    placeOf(ctx.event) ? el('div', { class: 'hc-place', text: placeOf(ctx.event) }) : null,
    el('div', { class: 'hc-main' }, [
      el('span', { class: 'hc-round', text: genderLabel(run.gender) + ' ' + roundLabel(ctx.round) }),
      el('span', { class: 'hc-rank' }, [run.rank ? run.rank + '位' : '', el('small', { text: run.rank ? ' / ' + (ctx.roundSize || '') + '人' : '' }), ...statusBadge(run)]),
      el('span', { class: 'hc-score', text: run.run_score !== null && run.run_score !== undefined ? num(run.run_score) : '' }),
    ]),
    detail || jumps ? el('div', { class: 'hc-sub' }, [
      detail ? 'ターン ' + num(run.turns_total) + '　エア ' + num(run.air_total) + '　タイム ' + num(run.time_points) : null,
      jumps ? el('span', { class: 'hc-jumps', text: jumps }) : null,
    ]) : null,
  ]);
  // カード全体が結果表へのリンクなので、映像のリンクは中に入れず右に並べる
  const video = videoLink(videos.get(run.run_id), run);
  return video ? el('div', { class: 'hist-item' }, [card, video]) : card;
}

function historyCards(list) {
  const bySeason = new Map();
  for (const x of list) {
    if (!bySeason.has(x.run.season)) bySeason.set(x.run.season, []);
    bySeason.get(x.run.season).push(x);
  }
  const out = el('div', { class: 'hist-seasons' });
  let first = true;
  for (const [season, items] of bySeason) {
    out.append(el('details', { class: 'hist-season', open: first ? '' : null }, [
      el('summary', {}, [el('span', { text: season + ' シーズン' }), el('span', { class: 'meta', text: items.length + ' 本' })]),
      el('div', { class: 'hist-list' }, items.map(({ run, ctx }) => historyCard(run, ctx))),
    ]));
    first = false;
  }
  return out;
}

// 得点の推移。SVG を手で描く（ライブラリなし）。系列グループで色を分ける。
function renderChart(a) {
  const box = clear(document.getElementById('chart'));
  const pts = myRuns(a).filter(({ run }) => run.status === 'OK' && run.run_score !== null && run.run_score !== undefined && run.tier !== 'rank')
    .map(({ run, ctx }) => ({ date: run.date, score: run.run_score, group: ctx.event.series_group, label: eventShortName(ctx.event) + ' ' + roundLabel(ctx.round), href: eventHref(ctx.event.event_id, run.round_id) }))
    .sort((x, y) => (x.date || '').localeCompare(y.date || ''));
  if (pts.length < 2) { box.append(el('p', { class: 'meta', text: '得点の記録が2本以上になるとグラフを出します。' })); return; }
  const W = 720, H = 240, L = 44, R = 12, T = 12, B = 36;
  const t0 = new Date(pts[0].date).getTime(), t1 = new Date(pts[pts.length - 1].date).getTime() || t0 + 1;
  const ys = pts.map((p) => p.score);
  const y0 = Math.floor(Math.min(...ys) / 10) * 10, y1 = Math.ceil(Math.max(...ys) / 10) * 10 || y0 + 10;
  const sx = (t) => L + ((t - t0) / Math.max(1, t1 - t0)) * (W - L - R);
  const sy = (v) => T + (1 - (v - y0) / Math.max(1, y1 - y0)) * (H - T - B);
  const color = { 'W杯系': '#b45309', 'FIS系': '#0f7b4f', '国内': '#1f6feb' };
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'chart');
  const mk = (tag, attrs, text) => { const n = document.createElementNS(svgNS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (text !== undefined) n.textContent = text; return n; };
  for (let v = y0; v <= y1; v += 10) {
    svg.append(mk('line', { x1: L, x2: W - R, y1: sy(v), y2: sy(v), class: 'grid' }));
    svg.append(mk('text', { x: L - 6, y: sy(v) + 4, class: 'axis', 'text-anchor': 'end' }, String(v)));
  }
  const years = [...new Set(pts.map((p) => (p.date || '').slice(0, 4)))];
  for (const y of years) {
    const t = new Date(y + '-01-01').getTime();
    if (t >= t0 && t <= t1) svg.append(mk('text', { x: sx(t), y: H - 12, class: 'axis', 'text-anchor': 'middle' }, y));
  }
  svg.append(mk('polyline', { points: pts.map((p) => sx(new Date(p.date).getTime()) + ',' + sy(p.score)).join(' '), class: 'line' }));
  for (const p of pts) {
    const c = mk('circle', { cx: sx(new Date(p.date).getTime()), cy: sy(p.score), r: 4, fill: color[p.group] || '#1f6feb' });
    c.append(mk('title', {}, p.date + ' ' + p.label + '　' + num(p.score)));
    const a = mk('a', { href: p.href });
    a.append(c);
    svg.append(a);
  }
  box.append(svg);
  box.append(el('p', { class: 'meta', text: '点は1本の滑走。色：青＝国内、緑＝FIS系、橙＝W杯系。点を押すとその大会へ移動します。' }));
}

function renderJumps(a) {
  const box = clear(document.getElementById('jumps'));
  const list = myRuns(a, true).filter(({ run }) => run.tier === 'detail' && run.status === 'OK' && (run.air || []).length);
  if (!list.length) { box.append(el('p', { class: 'meta', text: 'ジャッジ明細のある記録がまだありません。' })); return; }
  if (isNarrow()) { box.append(jumpCards(list)); return; }
  const tbody = el('tbody');
  for (const { run, ctx } of list) {
    tbody.append(el('tr', {}, [
      el('td', { text: run.date || '' }),
      el('td', {}, el('a', { href: eventHref(ctx.event.event_id, run.round_id), text: eventShortName(ctx.event) + ' ' + roundLabel(ctx.round) + slideLabel(run) })),
      ...[0, 1].flatMap((k) => { const j = run.air[k]; return [el('td', { text: j ? j.jump : '' }), el('td', { class: 'num', text: j ? num(j.dd, 2) : '' }), el('td', { class: 'num', text: j ? execScore(j) : '' })]; }),
      el('td', { class: 'num', text: num(run.air_total) }),
    ]));
  }
  box.append(el('div', { class: 'table-wrap' }, el('table', {}, [
    el('thead', {}, el('tr', {}, ['日付', '大会', '1本目', 'DD', '実施点', '2本目', 'DD', '実施点', 'エア合計'].map((t) => el('th', { class: 'no-sort', text: t })))),
    tbody,
  ])));
  box.append(el('p', { class: 'meta', text: '実施点はエアジャッジ2人の平均（DD を掛ける前）。' }));
}

// ---- スマホ：ジャンプ構成を 1 本 1 枚のカードにする（9 列の表は、肝心のジャンプが横スクロールの先になるため） ----
// 新しい 8 本を出し、それより前は折りたたむ
// 実施点＝エアジャッジ 2 人の平均（DD を掛ける前）。表とカードで同じ式を使う
const execScore = (j) => num((j.J6 + j.J7) / 2, 2);
// 2 本の良い方で順位が付くラウンドは、同じラウンドに 2 本の滑走が並ぶ。どちらの滑走かを添える
const slideLabel = (run) => (run.q_block === 'R1' ? '（滑走 1 本目）' : run.q_block === 'R2' ? '（滑走 2 本目）' : '');
function jumpCard(run, ctx) {
  return el('a', { class: 'hist-card jump-card', href: eventHref(ctx.event.event_id, run.round_id) }, [
    el('div', { class: 'hc-top' }, [
      el('span', { class: 'hc-date', text: run.date || '' }),
      el('span', { class: 'hc-event', text: eventShortName(ctx.event) + ' ' + roundLabel(ctx.round) }),
    ]),
    el('div', { class: 'jc-jumps' }, [0, 1].map((k) => {
      const j = run.air[k];
      return j ? el('div', { class: 'jc-jump' }, [
        el('span', { class: 'jc-no', text: (k + 1) + '本目' }), el('b', { text: j.jump }),
        el('span', { class: 'jc-num', text: 'DD ' + num(j.dd, 2) + '　実施点 ' + execScore(j) }),
      ]) : null;
    })),
    el('div', { class: 'hc-sub', text: 'エア合計 ' + num(run.air_total) + slideLabel(run) }),
  ]);
}
function jumpCards(list) {
  const FIRST = 8;
  const cards = list.map(({ run, ctx }) => jumpCard(run, ctx));
  return el('div', {}, [
    el('div', { class: 'hist-list' }, cards.slice(0, FIRST)),
    cards.length > FIRST ? el('details', { class: 'jump-more' }, [
      el('summary', { text: 'それより前の ' + (cards.length - FIRST) + ' 本を表示' }),
      el('div', { class: 'hist-list' }, cards.slice(FIRST)),
    ]) : null,
    el('p', { class: 'meta', text: '実施点はエアジャッジ2人の平均（DD を掛ける前）。' }),
  ]);
}

async function main() {
  mountNav('athlete.html');
  const videosLoading = data.videos();   // 待たない。届いたら下で描き直す
  try {
    manifest = await data.manifest();
    athletes = await data.athletes();
  } catch (e) {
    document.getElementById('results').append(errorBox(e.message));
    return;
  }
  const id = queryParam('id');
  if (!id) {
    const q = document.getElementById('q');
    q.addEventListener('input', () => renderSearch(q.value.trim()));
    renderSearch('');
    return;
  }
  const a = athletes.find((x) => x.athlete_id === id);
  if (!a) { document.getElementById('results').append(errorBox('選手 ' + id + ' がありません')); return; }
  document.getElementById('search-card').hidden = true;
  try {
    const [events, shard] = await Promise.all([data.eventsIndex(), data.athleteRuns(a)]);
    runs = shard.runs.filter((r) => r.athlete_id === a.athlete_id);
    const sizes = shard.round_sizes || {};
    for (const ev of events) for (const r of ev.rounds || []) rounds.set(r.round_id, { event: ev, round: r, roundSize: sizes[r.round_id] || 0 });
  } catch (e) {
    document.getElementById('profile').append(errorBox(e.message));
    return;
  }
  document.title = a.name + ' | MIC モーグル リザルト';
  for (const idc of ['athlete-card', 'history-card', 'chart-card', 'jumps-card']) document.getElementById(idc).hidden = false;
  renderProfile(a);
  renderHistory(a);
  renderChart(a);
  renderJumps(a);
  videosLoading.then((v) => {
    videos = v;
    if (!runs.some((r) => v.has(r.run_id))) return;
    // 描き直しても、見ている人が開け閉めしたシーズンはそのままにする
    const seasons = () => [...document.querySelectorAll('#history details.hist-season')];
    const open = seasons().map((d) => d.open);
    renderHistory(a);
    seasons().forEach((d, i) => { d.open = open[i]; });
  });
  onWidthChange(() => { renderHistory(a); renderJumps(a); });
}

main();
