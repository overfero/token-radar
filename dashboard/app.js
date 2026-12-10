/* Token Radar 3.0 dashboard.
   Reads window.RADAR from ../data.js. No network requests, no runtime ranking: the board
   is the fitted model's output. The evidence panel repeats the fit coefficients, the
   peer-odds validation and the bootstrap settings so a reader can audit the page. */
(function () {
  'use strict';

  var R = window.RADAR;
  var host = document.getElementById('board');
  if (!R || !Array.isArray(R.rows)) {
    host.removeAttribute('aria-busy');
    host.innerHTML = '<div class="shell"><div class="panel empty"><h1>data.js did not load</h1><p>Run <b>node main.ts</b> from the entry root, then open <b>dashboard/index.html</b>.</p></div></div>';
    return;
  }
  var E = R.evidence || {};
  var SORTS = ['rank', 'value', 'odds', 'tvl', 'growth', 'age'];
  var VIEWS = ['radar', 'excluded', 'live'];
  var TIERS = ['all', 'watchlist', 'above', 'early'];
  var S = { q: '', cat: 'all', chain: 'all', tier: 'all', sort: 'rank', view: 'radar', p: '' };

  function esc(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function usd(value) {
    if (typeof value !== 'number' || !isFinite(value)) return 'n/a';
    var abs = Math.abs(value);
    if (abs >= 1e9) return '$' + (value / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
    if (abs >= 1e6) return '$' + (value / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (abs >= 1e3) return '$' + (value / 1e3).toFixed(0) + 'K';
    return '$' + Math.round(value);
  }
  function pct(value) {
    return typeof value === 'number' && isFinite(value) ? (value * 100).toFixed(1) + '%' : 'n/a';
  }
  function chg(value) {
    if (typeof value !== 'number' || !isFinite(value)) return '<span class="muted">n/a</span>';
    return '<span class="' + (value >= 0 ? 'pos' : 'neg') + '">' + (value >= 0 ? '↑ ' : '↓ ') + value.toFixed(1) + '%</span>';
  }
  function age(value) {
    if (typeof value !== 'number' || !isFinite(value)) return '<span class="muted">n/a</span>';
    return value < 365 ? value + 'd' : (value / 365).toFixed(1) + 'y';
  }
  function tier(t) {
    return t === 'watchlist' ? 'Watchlist' : t === 'above' ? 'Above floor' : 'Early';
  }
  function chainSummary(chains) {
    if (!chains || chains.length === 0) return 'chain unknown';
    return chains.length <= 2 ? chains.join(' · ') : chains.slice(0, 2).join(' · ') + ' +' + (chains.length - 2);
  }
  function sortedCounts(rows, pick) {
    var counts = {};
    rows.forEach(function (row) {
      var values = pick(row);
      (Array.isArray(values) ? values : [values]).forEach(function (value) {
        var key = value || 'Uncategorised';
        counts[key] = (counts[key] || 0) + 1;
      });
    });
    return Object.keys(counts).sort().map(function (key) { return { name: key, count: counts[key] }; });
  }

  var allRows = R.rows.concat(R.excluded || [], R.live || []);
  var categoryCounts = sortedCounts(allRows, function (row) { return row.category; });
  var chainCounts = sortedCounts(allRows, function (row) { return row.chains || []; });
  var topDirect = R.rows.filter(function (row) { return row.structure === 'direct'; }).slice(0, 3);

  function readHash() {
    var params = new URLSearchParams(location.hash.replace(/^#/, ''));
    S.q = params.get('q') || '';
    S.cat = params.get('category') || 'all';
    S.chain = params.get('chain') || 'all';
    S.tier = TIERS.indexOf(params.get('tier')) >= 0 ? params.get('tier') : 'all';
    S.sort = SORTS.indexOf(params.get('sort')) >= 0 ? params.get('sort') : 'rank';
    S.view = VIEWS.indexOf(params.get('view')) >= 0 ? params.get('view') : 'radar';
    S.p = params.get('p') || '';
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (S.q) params.set('q', S.q);
    if (S.cat !== 'all') params.set('category', S.cat);
    if (S.chain !== 'all') params.set('chain', S.chain);
    if (S.tier !== 'all' && S.view === 'radar') params.set('tier', S.tier);
    if (S.sort !== 'rank') params.set('sort', S.sort);
    if (S.view !== 'radar') params.set('view', S.view);
    if (S.p) params.set('p', S.p);
    var hash = params.toString();
    try { history.replaceState(null, '', hash ? '#' + hash : location.pathname + location.search); } catch (err) { /* file:// can refuse */ }
  }

  function rowsForView() { return S.view === 'live' ? R.live || [] : S.view === 'excluded' ? R.excluded || [] : R.rows; }
  function visibleRows() {
    var query = S.q.trim().toLowerCase();
    var rows = rowsForView().filter(function (row) {
      if (S.cat !== 'all' && (row.category || 'Uncategorised') !== S.cat) return false;
      if (S.chain !== 'all' && (row.chains || []).indexOf(S.chain) < 0) return false;
      if (S.view === 'radar' && S.tier !== 'all' && row.tier !== S.tier) return false;
      if (query) {
        var haystack = [row.name, row.slug, row.category, row.symbol, (row.chains || []).join(' '), row.structure, row.tier].join(' ').toLowerCase();
        if (haystack.indexOf(query) < 0) return false;
      }
      return true;
    });
    return sortRows(rows);
  }
  function sortRows(rows) {
    var copy = rows.slice();
    if (S.view === 'excluded') {
      if (S.sort === 'growth') return copy.sort(function (a, b) { return (b.change_7d || -Infinity) - (a.change_7d || -Infinity); });
      return copy.sort(function (a, b) { return b.tvl_usd - a.tvl_usd; });
    }
    if (S.view === 'live') {
      if (S.sort === 'tvl') return copy.sort(function (a, b) { return b.tvl_usd - a.tvl_usd; });
      if (S.sort === 'growth') return copy.sort(function (a, b) { return (b.change_7d || -Infinity) - (a.change_7d || -Infinity); });
      return copy.sort(function (a, b) { return (b.mcap_usd || 0) - (a.mcap_usd || 0) || b.tvl_usd - a.tvl_usd; });
    }
    if (S.sort === 'value') return copy.sort(function (a, b) { return b.implied_value_usd - a.implied_value_usd || a.rank - b.rank; });
    if (S.sort === 'odds') return copy.sort(function (a, b) { return b.odds.above_floor - a.odds.above_floor || b.implied_value_usd - a.implied_value_usd; });
    if (S.sort === 'tvl') return copy.sort(function (a, b) { return b.tvl_usd - a.tvl_usd; });
    if (S.sort === 'growth') return copy.sort(function (a, b) { return (b.change_7d || -Infinity) - (a.change_7d || -Infinity); });
    if (S.sort === 'age') return copy.sort(function (a, b) { return (a.age_days === null ? Infinity : a.age_days) - (b.age_days === null ? Infinity : b.age_days) || a.rank - b.rank; });
    return copy.sort(function (a, b) { return a.rank - b.rank; });
  }

  function optionTags(items, allLabel) {
    return '<option value="all">' + esc(allLabel) + '</option>' + items.map(function (item) {
      return '<option value="' + esc(item.name) + '">' + esc(item.name) + ' (' + item.count + ')</option>';
    }).join('');
  }
  function arrow(key) { return S.sort === key ? ' <span class="arrow">▼</span>' : ''; }

  function shell() {
    var f = E.fit || {};
    var o = E.odds || {};
    var b = E.bootstrap || {};
    var h = f.holdout || {};
    var acct = R.accounting || {};
    var ledger = [
      [String(R.scanned), 'protocols scanned'],
      [String(R.pre_token_size), 'pre-token'],
      [String(R.live_total), 'live token'],
      [String(R.ranked_size), 'ranked'],
      [String(R.excluded_size), 'set aside'],
      [String(R.unranked_size), 'unranked']
    ];
    var checked = acct.reconciles && acct.scanned_reconciles;
    var integrity = '<div class="integrity' + (checked ? '' : ' bad') + '">' +
      '<span>' + (checked ? '✓' : '!') + ' <b>' + R.pre_token_size + '</b> pre-token = <b>' + R.ranked_size + '</b> ranked + <b>' + R.excluded_size + '</b> set aside + <b>' + R.unranked_size + '</b> unranked</span>' +
      '<span>' + (checked ? '✓' : '!') + ' <b>' + R.scanned + '</b> scanned = <b>' + R.pre_token_size + '</b> pre-token + <b>' + R.live_total + '</b> live</span>' +
      '</div>';
    return '<div class="shell">' +
      '<header class="topbar"><div class="brand"><span class="radar-mark" aria-hidden="true"></span><div><span class="brand-name">Token Radar</span><span class="brand-sub">Evidence-first launch intelligence</span></div></div>' +
      '<div class="top-meta"><span class="meta-pill"><span class="dot"></span> sealed snapshot</span><span class="meta-pill">as of <b>' + esc(R.as_of) + '</b></span><span class="meta-pill">model <b>' + esc(R.model_version) + '</b></span><span class="meta-pill"><b>' + R.ranked_size + '</b> ranked</span></div></header>' +
      '<section class="cover">' +
        '<div class="cover-copy"><div class="kicker">Evidence first / ' + esc(R.as_of) + '</div>' +
          '<h1>' + R.ranked_size + ' launch candidates, ranked by a fitted size curve and peer odds.</h1>' +
          '<p class="lede">The board learns its value curve on <b>' + (f.sample || 0) + ' live tokens</b> with a Huber loss, tests it on a <b>four-fold holdout</b> (R² ' + (h.r2 || 0).toFixed(2) + ', MAE ' + (h.mae || 0).toFixed(2) + '), fits a <b>category effect</b> from live-peer residuals, and finds <b>' + (o.k || 0) + ' nearest peers</b> for every candidate. It boots <b>' + (b.draws || 0) + ' rank bands</b> from the residual distribution. Every figure comes from the sealed ' + esc(R.as_of) + ' snapshot; the accounting below adds up.</p>' +
          '<div class="hero-actions"><a class="button primary" href="#table">Open the board</a><a class="button" href="#model">Read the method</a></div>' +
          '<div class="ledger">' + ledger.map(function (item) { return '<span><b>' + esc(item[0]) + '</b> ' + esc(item[1]) + '</span>'; }).join('') + '</div>' +
          integrity +
        '</div>' +
        '<aside class="cover-side">' +
          '<div class="side-head"><span>Top direct picks</span><span class="muted">by fitted value</span></div>' +
          topDirect.map(function (row) {
            return '<button type="button" class="pick" data-open="' + esc(row.slug) + '"><span class="pick-rank">#' + row.rank + '</span><span class="pick-main"><b>' + esc(row.name) + '</b><span>' + esc(row.category || 'Uncategorised') + ' · ' + usd(row.implied_value_usd) + '</span></span><span class="pick-odds"><b>' + pct(row.odds.watchlist) + '</b><span>watch</span></span></button>';
          }).join('') +
          '<div class="evidence">' +
            '<div class="e-card"><span>Huber size curve</span><b>R² ' + (f.r2 || 0).toFixed(2) + '</b><small>n=' + (f.sample || 0) + ' live peers · σ ' + (f.huber_scale || 0).toFixed(2) + '</small></div>' +
            '<div class="e-card"><span>Held-out R²</span><b>' + (h.r2 || 0).toFixed(2) + '</b><small>MAE ' + (h.mae || 0).toFixed(2) + ' · ' + (h.folds || 0) + ' folds</small></div>' +
            '<div class="e-card"><span>Peer odds</span><b>' + (o.watchlist_auc || 0).toFixed(2) + ' / ' + (o.above_floor_auc || 0).toFixed(2) + '</b><small>AUC watchlist / above floor · k=' + (o.k || 0) + '</small></div>' +
            '<div class="e-card"><span>Bootstrap rank</span><b>' + (b.draws || 0) + ' draws</b><small>' + Math.round((b.low || 0) * 100) + '–' + Math.round((b.high || 0) * 100) + '% residual band</small></div>' +
          '</div>' +
        '</aside>' +
      '</section>' +
      '<section class="stats" aria-label="Radar evidence">' +
        stat('Launch candidates', String(R.ranked_size), R.watchlist_size + ' watchlist + ' + R.above_size + ' above floor + ' + R.early_size + ' early', 'cyan') +
        stat('In-sample R²', 'R² ' + (f.r2 || 0).toFixed(2), 'Huber fit on ' + (f.sample || 0) + ' live tokens', 'gold') +
        stat('Held-out R²', 'R² ' + (h.r2 || 0).toFixed(2), (h.folds || 0) + '-fold cross-validation · MAE ' + (h.mae || 0).toFixed(2), '') +
        stat('Peer odds', (o.watchlist_auc || 0).toFixed(2) + ' / ' + (o.above_floor_auc || 0).toFixed(2), 'AUC watchlist / above floor · k=' + (o.k || 0), '') +
        stat('80% rank band', (b.draws || 0) + ' draws', '10th–90th percentile of the residual bootstrap', '') +
        stat('Combined implied', usd(R.total_implied_usd), 'relative value, not a forecast', '') +
      '</section>' +
      '<div class="controls"><div class="field grow"><label for="q">Search</label><input id="q" class="input" type="search" autocomplete="off" spellcheck="false" placeholder="Protocol, category or chain"></div>' +
        '<div class="field"><label for="cat">Category</label><select id="cat" class="select">' + optionTags(categoryCounts, 'All categories') + '</select></div>' +
        '<div class="field"><label for="chain">Chain</label><select id="chain" class="select">' + optionTags(chainCounts, 'All chains') + '</select></div>' +
        '<div class="field"><label for="sort">Sort</label><select id="sort" class="select"><option value="rank">Rank</option><option value="value">Implied value</option><option value="odds">Peer odds</option><option value="tvl">TVL</option><option value="growth">7d growth</option><option value="age">Age (youngest)</option></select></div>' +
        '<div class="field"><label>View</label><div class="seg" id="view"><button type="button" data-view="radar">Radar ' + R.ranked_size + '</button><button type="button" data-view="excluded">Set aside ' + R.excluded_size + '</button><button type="button" data-view="live">Live ' + R.live_size + '</button></div></div>' +
        '<div class="field" id="tierField"><label>Tier</label><div class="seg" id="tier"><button type="button" data-tier="all">All</button><button type="button" data-tier="watchlist">Watchlist</button><button type="button" data-tier="above">Above floor</button><button type="button" data-tier="early">Early</button></div></div>' +
        '<span class="count" id="count"></span></div>' +
      '<div class="chips" id="chips"></div><div id="table"></div>' + modelPanel() +
      '<footer class="foot"><span>Built from the ' + esc(R.source) + ' snapshot dated ' + esc(R.as_of) + '. No network requests: the page reads one local data file. Implied value is a relative score, not a price forecast or investment advice.</span><span>' + R.ranked_size + ' rows · ' + esc(R.model_version) + '</span></footer>' +
      '</div><dialog class="drawer" id="detail" aria-label="Protocol detail"></dialog>';
  }
  function stat(label, value, note, tone) {
    return '<div class="stat ' + (tone || '') + '"><div class="label">' + esc(label) + '</div><div class="value">' + value + '</div><div class="note">' + esc(note) + '</div></div>';
  }
  function modelPanel() {
    var f = E.fit || {};
    var h = f.holdout || {};
    var o = E.odds || {};
    var b = E.bootstrap || {};
    var p = E.pro_rata || {};
    var acct = R.accounting || {};
    var coefs = (f.coefficients || []).map(function (c) {
      return '<div class="model-cell"><span>' + esc(c.name) + '</span><b>' + (c.value >= 0 ? '+' : '') + c.value.toFixed(4) + '</b></div>';
    }).join('');
    var effects = (f.category_effects || []).slice(0, 14).map(function (c) {
      return '<div class="effect"><span>' + esc(c.category) + ' <i>' + c.peers + ' peers</i></span><b>' + (c.effect >= 0 ? '+' : '') + c.effect.toFixed(3) + '</b></div>';
    }).join('');
    return '<section class="panel model" id="model"><div class="model-head"><div><h2>The model, in the open</h2><p>Every row uses the same fitted function. No protocol name is special-cased; the only hand-set numbers are the Huber tuning, the ridge stabiliser and the category shrink.</p></div><span class="meta-pill">' + esc(R.model_version) + '</span></div>' +
      '<div class="formula">log<sub>10</sub> multiple = <b>b<sub>0</sub></b> + <b>b<sub>1</sub>z</b> + <b>b<sub>2</sub>z²</b> + <b>b<sub>3</sub>growth</b> + <b>b<sub>4</sub>log age</b> + <b>b<sub>5</sub>chains</b> + <b>category effect</b><br><span class="muted">z = log<sub>10</sub>(TVL) − ' + (f.center_log10_tvl || 0) + '; implied = TVL × 10<sup>log multiple</sup>; the category effect is the shrunk median residual of live peers.</span></div>' +
      '<div class="model-grid">' + coefs + '<div class="model-cell"><span>in-sample R²</span><b>' + (f.r2 || 0).toFixed(3) + '</b></div><div class="model-cell"><span>Huber σ</span><b>' + (f.huber_scale || 0).toFixed(3) + '</b></div></div>' +
      '<h3>Out-of-sample check</h3><p>' + esc(h.method || 'Four-fold cross-validation of the value curve.') + '. Splitting the ' + (h.sample || f.sample || 0) + ' live tokens and refitting each time is a test of generalisation, not a time split: the snapshot has one market-cap reading per live token, so a chronological split would still test on the same observation. The in-sample R² of <b>' + (f.r2 || 0).toFixed(3) + '</b> falls to <b>' + (h.r2 || 0).toFixed(3) + '</b> held out, with an MAE of <b>' + (h.mae || 0).toFixed(2) + '</b> log units. That gap is the real uncertainty; the page shows both rather than quoting only the better number.</p>' +
      '<div class="model-grid"><div class="model-cell"><span>held-out R²</span><b>' + (h.r2 || 0).toFixed(3) + '</b></div><div class="model-cell"><span>held-out MAE</span><b>' + (h.mae || 0).toFixed(2) + '</b></div><div class="model-cell"><span>folds</span><b>' + (h.folds || 0) + '</b></div><div class="model-cell"><span>validation sample</span><b>' + (h.sample || 0) + '</b></div></div>' +
      '<h3>Learned category effects</h3><p class="small">Positive means live peers in the category trade at a richer market-cap / TVL than the size curve predicts. Small categories are shrunk toward zero.</p><div class="effects">' + effects + '</div>' +
      '<h3>Peer odds and validation</h3><p>The second signal is a nearest-peer frequency, not a hand-set score. Every pre-token candidate is compared with k=' + (o.k || 0) + ' peers on peer-relative TVL and age, growth, chain breadth, category effect and product flag. The displayed odds are leave-one-out shares; the AUC is computed on the same leave-one-out scores.</p><div class="model-grid"><div class="model-cell"><span>watchlist AUC</span><b>' + (o.watchlist_auc || 0).toFixed(3) + '</b></div><div class="model-cell"><span>above-floor AUC</span><b>' + (o.above_floor_auc || 0).toFixed(3) + '</b></div><div class="model-cell"><span>watchlist Brier</span><b>' + (o.watchlist_brier || 0).toFixed(3) + '</b></div><div class="model-cell"><span>above-floor Brier</span><b>' + (o.above_floor_brier || 0).toFixed(3) + '</b></div><div class="model-cell"><span>watchlist positives</span><b>' + (o.watchlist_positive || 0) + '</b></div><div class="model-cell"><span>above-floor positives</span><b>' + (o.above_floor_positive || 0) + '</b></div></div>' +
      '<h3>Bootstrap rank bands</h3><p>' + esc(b.method || '') + '. The point rank is the fitted value; the band describes how much the rank would move if the live-peer residual distribution repeated. It is a robustness interval for the ranking, not a confidence interval for a price.</p>' +
      '<h3>Pro-rata farm economics</h3><p>' + esc(p.formula || '') + '. The assumed launch pool is <b>' + Math.round((p.pool_share || 0) * 100) + '% of the fitted implied value</b>. A clip is shared by capital / (TVL + capital), then multiplied by the peer odds; gas and a small opportunity cost are subtracted. Each detail row reports net value, net ROI, annualised net ROI and a verdict, so a thin or negative plan is visible rather than hidden. The note is illustrative, not a promise of a token or an airdrop.</p>' +
      '<h3>The accounting</h3><p><b>The watchlist is a floor, never a ceiling.</b> The ranked board carries all ' + R.watchlist_size + ' watchlist names, ' + R.above_size + ' direct pre-token records above the floor, and all ' + R.early_size + ' rankable below-floor pre-token records. ' + R.excluded_size + ' above-floor records that are product-like or exchange-branded are shown in the <b>Set aside</b> tab and never ranked; ' + R.unranked_size + ' further exchange or versioned records are not launch candidates. The arithmetic is closed in the cover: <b>' + acct.pre_token + ' = ' + acct.ranked + ' + ' + acct.set_aside + ' + ' + acct.unranked + '</b> and <b>' + acct.scanned + ' = ' + acct.pre_token + ' + ' + acct.live + '</b>. ' + R.live_total + ' protocols record a live token; the largest ' + R.live_size + ' are reference rows in the <b>Live</b> tab. That accounts for all ' + R.scanned + ' scanned records.</p></section>';
  }
  function renderTable() {
    var hostTable = document.getElementById('table');
    var rows = visibleRows();
    if (rows.length === 0) {
      hostTable.innerHTML = '<div class="panel"><div class="empty"><h2>No rows match this cut.</h2><p>Try a wider category, chain or tier. Clearing the fields restores all ' + R.ranked_size + ' ranked candidates.</p><button type="button" class="button primary" data-reset>Clear filters</button></div></div>';
      hostTable.querySelector('[data-reset]').addEventListener('click', clearFilters);
      return;
    }
    if (S.view === 'excluded') {
      hostTable.innerHTML = '<div class="panel"><div class="table-wrap"><table aria-label="Above-floor records set aside"><thead><tr><th>#</th><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">7d</th><th>Why it is set aside</th></tr></thead><tbody>' + rows.map(function (row, index) {
        return '<tr><td class="rank">' + String(index + 1).padStart(2, '0') + '</td><td><div class="proto"><b>' + esc(row.name) + '</b><span class="sub">' + esc(chainSummary(row.chains)) + '</span></div></td><td>' + esc(row.category || 'Uncategorised') + '</td><td class="num">' + usd(row.tvl_usd) + '</td><td class="num">' + chg(row.change_7d) + '</td><td class="reason">' + esc(row.reason) + '</td></tr>';
      }).join('') + '</tbody></table></div><div class="caption">These records have no token in the snapshot but sit above the floor and look like a wrapped, staked, bridged or exchange-branded product of an asset that already trades. Their TVL belongs to the underlying asset, so ranking them as launch candidates would double-count it. They are shown for completeness, never ranked. A blank token field is not proof that no token exists; it is the snapshot saying it records none.</div></div>';
      return;
    }
    if (S.view === 'live') {
      hostTable.innerHTML = '<div class="panel"><div class="table-wrap"><table aria-label="Live tokens"><thead><tr><th>#</th><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">7d</th></tr></thead><tbody>' + rows.map(function (row, index) {
        return '<tr><td class="rank">' + String(index + 1).padStart(2, '0') + '</td><td><div class="proto"><b>' + esc(row.name) + '</b><span class="sub">' + esc(row.symbol || 'token trades') + ' · ' + esc(chainSummary(row.chains)) + '</span></div></td><td>' + esc(row.category || 'Uncategorised') + '</td><td class="num">' + usd(row.tvl_usd) + '</td><td class="num">' + usd(row.mcap_usd) + '</td><td class="num">' + chg(row.change_7d) + '</td></tr>';
      }).join('') + '</tbody></table></div><div class="caption">Live tokens are reference points for what a comparable protocol is worth. They are never launch candidates.</div></div>';
      return;
    }
    var max = rows.reduce(function (value, row) { return Math.max(value, row.implied_value_usd); }, 1);
    var body = rows.map(function (row) {
      var width = Math.max(4, Math.round((row.implied_value_usd / max) * 100));
      var structure = row.structure === 'product-like' ? '<span class="tier product">Product-like</span>' : '';
      return '<tr data-slug="' + esc(row.slug) + '" tabindex="0" aria-label="' + esc(row.name) + ', rank ' + row.rank + '"><td class="rank' + (row.rank <= 3 ? ' top' : '') + '"><b>' + String(row.rank).padStart(2, '0') + '</b><span class="band">' + row.rank_low + '–' + row.rank_high + '</span></td><td><div class="proto"><b>' + esc(row.name) + '</b><span class="sub">' + esc(row.category || 'Uncategorised') + ' · ' + esc(chainSummary(row.chains)) + '</span><span class="chips-inline"><span class="tier ' + row.tier + '">' + tier(row.tier) + '</span>' + structure + '</span></div></td><td class="num">' + usd(row.tvl_usd) + '</td><td class="num">' + chg(row.change_7d) + '</td><td><div class="implied"><span class="amount">' + usd(row.implied_value_usd) + '</span><span class="bar"><i style="width:' + width + '%"></i></span></div></td><td class="num"><span class="multiple">' + row.multiple_of_tvl.toFixed(2) + '×</span></td><td><div class="odds"><span class="odds-bar"><i style="width:' + Math.round(row.odds.watchlist * 100) + '%"></i></span><b>' + pct(row.odds.watchlist) + '</b><span class="muted">/ ' + pct(row.odds.above_floor) + '</span></div><div class="odds-note">watch / above floor</div></td><td class="num">' + age(row.age_days) + '</td></tr>';
    }).join('');
    hostTable.innerHTML = '<div class="panel"><div class="table-wrap"><table aria-label="Pre-token protocols ranked by fitted launch value"><thead><tr><th><button type="button" data-sort="rank">Rank' + arrow('rank') + '</button></th><th>Protocol</th><th class="num"><button type="button" data-sort="tvl">TVL' + arrow('tvl') + '</button></th><th class="num"><button type="button" data-sort="growth">7d' + arrow('growth') + '</button></th><th><button type="button" data-sort="value">Implied value' + arrow('value') + '</button></th><th class="num">×TVL</th><th><button type="button" data-sort="odds">Peer odds' + arrow('odds') + '</button></th><th class="num"><button type="button" data-sort="age">Age' + arrow('age') + '</button></th></tr></thead><tbody>' + body + '</tbody></table></div><div class="caption">Click a row for the fitted equation, peer odds, the 80% bootstrap rank band and a pro-rata farm plan. The first number under <b>Peer odds</b> is the leave-one-out watchlist share; the second is the above-floor share. Products that are only a wrapper, stake or bridge of an existing token live in <b>Set aside</b>, not here.</div></div>';
    hostTable.querySelectorAll('[data-sort]').forEach(function (button) {
      button.addEventListener('click', function () { S.sort = button.getAttribute('data-sort'); writeHash(); sync(); renderTable(); });
    });
    hostTable.querySelectorAll('tr[data-slug]').forEach(function (tr) {
      tr.addEventListener('click', function () { openDetail(tr.getAttribute('data-slug')); });
      tr.addEventListener('keydown', function (event) { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openDetail(tr.getAttribute('data-slug')); } });
    });
  }

  function renderChips() {
    var hostChips = document.getElementById('chips');
    var chips = [];
    function chip(text, key) { return '<span class="chip">' + esc(text) + ' <button type="button" data-clear="' + key + '" aria-label="Clear ' + esc(text) + '">×</button></span>'; }
    if (S.q) chips.push(chip('Search: ' + S.q, 'q'));
    if (S.cat !== 'all') chips.push(chip('Category: ' + S.cat, 'cat'));
    if (S.chain !== 'all') chips.push(chip('Chain: ' + S.chain, 'chain'));
    if (S.view === 'radar' && S.tier !== 'all') chips.push(chip('Tier: ' + tier(S.tier), 'tier'));
    if (S.sort !== 'rank') chips.push('<span class="chip neutral">Sort: ' + esc(S.sort) + '</span>');
    if (chips.length) chips.push('<button type="button" class="chip neutral" data-clear="all">Clear all</button>');
    hostChips.innerHTML = chips.join('');
  }
  function sync() {
    var q = document.getElementById('q');
    if (q && document.activeElement !== q) q.value = S.q;
    ['cat', 'chain', 'sort'].forEach(function (id) { var el = document.getElementById(id); if (el) el.value = id === 'cat' ? S.cat : id === 'chain' ? S.chain : S.sort; });
    var tierField = document.getElementById('tierField');
    if (tierField) tierField.style.display = S.view === 'radar' ? '' : 'none';
    document.querySelectorAll('#view button').forEach(function (button) { button.setAttribute('aria-pressed', String(button.getAttribute('data-view') === S.view)); });
    document.querySelectorAll('#tier button').forEach(function (button) { button.setAttribute('aria-pressed', String(button.getAttribute('data-tier') === S.tier)); });
    var count = document.getElementById('count');
    if (count) { var noun = S.view === 'radar' ? 'candidates' : S.view === 'excluded' ? 'set aside' : 'live tokens'; count.textContent = visibleRows().length + ' of ' + rowsForView().length + ' ' + noun; }
  }
  function clearFilters() {
    S.q = ''; S.cat = 'all'; S.chain = 'all'; S.tier = 'all'; S.sort = 'rank';
    writeHash(); sync(); renderTable(); renderChips();
  }

  function detail(row) {
    var e = row.economics;
    var base = row.fit.log10_multiple - row.fit.category_effect;
    var eq = [
      ['TVL', usd(row.tvl_usd), 'snapshot figure'],
      ['size z = log10(TVL) − ' + (E.fit.center_log10_tvl || 0), row.fit.size_z.toFixed(3), 'centred on live peers'],
      ['base log10 multiple', (base >= 0 ? '+' : '') + base.toFixed(3), 'Huber size curve'],
      ['category effect (' + (row.category || 'Uncategorised') + ')', (row.fit.category_effect >= 0 ? '+' : '') + row.fit.category_effect.toFixed(3), 'shrunk live-peer residual'],
      ['= log10 multiple', (row.fit.log10_multiple >= 0 ? '+' : '') + row.fit.log10_multiple.toFixed(3), 'clamped to the model range'],
      ['= implied value', usd(row.implied_value_usd), 'relative score, not a forecast']
    ].map(function (line, index) {
      return '<div class="eqline' + (index === 5 ? ' total' : '') + '"><span>' + esc(line[0]) + '</span><b title="' + esc(line[2]) + '">' + line[1] + '</b></div>';
    }).join('');
    var odds = '<div class="odds-card"><span>Watchlist odds</span><b>' + pct(row.odds.watchlist) + '</b><small>leave-one-out peer share</small></div><div class="odds-card"><span>Above-floor odds</span><b>' + pct(row.odds.above_floor) + '</b><small>leave-one-out peer share</small></div>';
    var verdict = e.verdict || 'thin';
    var econ = [
      ['Capital clip', usd(e.capital), ''],
      ['Assumed launch pool (' + Math.round((E.pro_rata.pool_share || 0) * 100) + '% of implied)', usd(e.pool), ''],
      ['Your pro-rata share', (e.share * 100).toFixed(5) + '%', ''],
      ['Expected value before gas', usd(e.expected_value), ''],
      ['Gas + opportunity cost', usd(e.cost), ''],
      ['Net value after cost', usd(e.net_value), e.net_value >= 0 ? 'pos' : 'neg'],
      ['Net ROI on the clip', (e.roi * 100).toFixed(2) + '%', e.roi >= 0 ? 'pos' : 'neg'],
      ['Annualised net ROI', (e.annualized_roi * 100).toFixed(2) + '%', e.annualized_roi >= 0 ? 'pos' : 'neg'],
      ['Break-even odds', pct(e.break_even_odds), ''],
      ['Suggested hold', e.hold_days + ' days', ''],
      ['Verdict', verdict, 'verdict ' + verdict]
    ].map(function (line) {
      return '<div class="econ-row"><span>' + esc(line[0]) + '</span><b class="' + line[2] + '">' + line[1] + '</b></div>';
    }).join('');
    var steps = (row.farm_steps || []).map(function (step, index) {
      var match = step.match(/^(.*?) Cost: (.*?)\. Time: (.*?)\.$/);
      var text = match ? match[1] : step;
      var meta = match ? '<div class="step-meta"><span>Cost: ' + esc(match[2]) + '</span><span>Time: ' + esc(match[3]) + '</span></div>' : '';
      return '<li class="step"><span class="n">' + (index + 1) + '</span><div class="step-text"><b>' + esc(text) + '</b>' + meta + '</div></li>';
    }).join('');
    return '<div class="detail-head"><div><div class="rankline">#' + row.rank + ' · ' + tier(row.tier) + ' · ' + esc(row.structure) + ' · 80% band #' + row.rank_low + '–#' + row.rank_high + '</div><h2>' + esc(row.name) + '</h2><div class="sub">' + esc(row.category || 'Uncategorised') + ' · ' + esc((row.chains || []).join(' · ') || 'chain unknown') + '</div></div><button type="button" class="close" data-close aria-label="Close detail">Close</button></div>' +
      '<div class="detail-grid"><div class="detail-left"><div class="big-value"><div class="label">Fitted launch value</div><div class="amount">' + usd(row.implied_value_usd) + '</div><div class="note">' + (row.multiple_of_tvl * 100).toFixed(1) + '% of TVL · 80% rank band #' + row.rank_low + '–#' + row.rank_high + ' · farm verdict <span class="verdict ' + verdict + '">' + verdict + '</span></div></div>' +
      '<section class="section"><h3>The fitted equation</h3><div class="equation">' + eq + '</div><p class="small">The multiplier is 10<sup>log multiple</sup>. The size curve is fitted with a Huber loss on ' + (E.fit.sample || 0) + ' live tokens; the category effect is the shrunk median residual of live peers in ' + esc(row.category || 'Uncategorised') + '. The same curve scores ' + ((E.fit.holdout || {}).r2 || 0).toFixed(2) + ' R² when four-fold held out (MAE ' + ((E.fit.holdout || {}).mae || 0).toFixed(2) + '), so the point value is a relative rank, not a precision price. No protocol name enters the fit.</p></section>' +
      '<section class="section"><h3>Peer odds</h3><div class="odds-grid">' + odds + '</div><p class="small">k=' + (E.odds.k || 0) + ' nearest pre-token neighbours on peer-relative TVL and age, growth, chain breadth, category effect and product flag. Validation: AUC ' + (E.odds.watchlist_auc || 0).toFixed(2) + ' watchlist / ' + (E.odds.above_floor_auc || 0).toFixed(2) + ' above floor; Brier ' + (E.odds.watchlist_brier || 0).toFixed(2) + ' / ' + (E.odds.above_floor_brier || 0).toFixed(2) + '.</p></section>' +
      '<section class="section"><h3>Bootstrap rank</h3><div class="equation"><div class="eqline"><span>point rank</span><b>#' + row.rank + ' of ' + R.ranked_size + '</b></div><div class="eqline"><span>80% rank band</span><b>#' + row.rank_low + '–#' + row.rank_high + '</b></div><div class="eqline"><span>median bootstrap rank</span><b>#' + row.rank_median + '</b></div><div class="eqline"><span>draws / seed</span><b>' + (E.bootstrap.draws || 0) + ' / ' + (E.bootstrap.seed || 0) + '</b></div></div></section></div>' +
      '<div class="detail-right"><section class="section"><h3>Pro-rata farm economics</h3><div class="econ">' + econ + '</div><p class="small">' + esc(E.pro_rata.note || '') + '</p></section>' +
      '<section class="section"><h3>Farm plan</h3><p class="small">A costed, time-bounded plan. The capital is a suggested clip; never bridge more than you can leave for the full hold.</p><ol class="steps">' + steps + '</ol></section>' +
      '<div class="risk"><b>Read this first.</b> The snapshot records no token for this protocol; that is not a claim that none exists. A farm plan is not an endorsement. Check the contract on the protocol\'s own site, keep the position small, and never pay anyone to claim a token.</div></div></div>';
  }
  function openDetail(slug) {
    var row = R.rows.filter(function (candidate) { return candidate.slug === slug; })[0];
    if (!row) return;
    S.p = slug;
    writeHash();
    var dialog = document.getElementById('detail');
    dialog.innerHTML = detail(row);
    if (!dialog.open) dialog.showModal();
    document.body.classList.add('drawer-open');
  }
  function closeDetail() {
    S.p = '';
    var dialog = document.getElementById('detail');
    if (dialog && dialog.open) dialog.close();
    document.body.classList.remove('drawer-open');
    writeHash();
  }

  function bind() {
    document.getElementById('q').addEventListener('input', function (event) { S.q = event.target.value; writeHash(); renderTable(); renderChips(); sync(); });
    document.getElementById('cat').addEventListener('change', function (event) { S.cat = event.target.value; writeHash(); renderTable(); renderChips(); sync(); });
    document.getElementById('chain').addEventListener('change', function (event) { S.chain = event.target.value; writeHash(); renderTable(); renderChips(); sync(); });
    document.getElementById('sort').addEventListener('change', function (event) { S.sort = event.target.value; writeHash(); renderTable(); renderChips(); sync(); });
    document.getElementById('view').addEventListener('click', function (event) {
      var button = event.target.closest('button[data-view]'); if (!button) return;
      S.view = button.getAttribute('data-view'); if (S.view !== 'radar') S.tier = 'all';
      writeHash(); renderTable(); renderChips(); sync();
    });
    document.getElementById('tier').addEventListener('click', function (event) {
      var button = event.target.closest('button[data-tier]'); if (!button) return;
      S.tier = button.getAttribute('data-tier'); writeHash(); renderTable(); renderChips(); sync();
    });
    document.getElementById('chips').addEventListener('click', function (event) {
      var button = event.target.closest('[data-clear]'); if (!button) return;
      var key = button.getAttribute('data-clear');
      if (key === 'all') { clearFilters(); return; }
      if (key === 'cat') S.cat = 'all'; else if (key === 'chain') S.chain = 'all'; else if (key === 'tier') S.tier = 'all'; else if (key === 'q') S.q = ''; else S.sort = 'rank';
      writeHash(); renderTable(); renderChips(); sync();
    });
    var dialog = document.getElementById('detail');
    dialog.addEventListener('click', function (event) { if (event.target === dialog || event.target.closest('[data-close]')) closeDetail(); });
    dialog.addEventListener('close', function () { S.p = ''; writeHash(); document.body.classList.remove('drawer-open'); });
    window.addEventListener('hashchange', function () {
      readHash(); sync(); renderTable(); renderChips();
      if (S.p) { var row = R.rows.filter(function (candidate) { return candidate.slug === S.p; })[0]; if (row) { var d = document.getElementById('detail'); d.innerHTML = detail(row); if (!d.open) d.showModal(); } }
    });
  }

  readHash();
  host.innerHTML = shell();
  bind();
  renderTable();
  renderChips();
  sync();
  if (S.p) {
    var first = R.rows.filter(function (row) { return row.slug === S.p; })[0];
    if (first) { var d = document.getElementById('detail'); d.innerHTML = detail(first); d.showModal(); document.body.classList.add('drawer-open'); }
  }
  host.removeAttribute('aria-busy');
  window.__RADAR_READY__ = true;
})();
