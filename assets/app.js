/* 画面制御 — ファイル取込・抽出・一覧・印刷プレビュー */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var state = { roster: null, deps: null, result: null, selected: {} };

  var reading = false;
  var revision = 0;

  function step(id, move) {
    document.querySelectorAll('#flow button').forEach(function (b) {
      b.disabled = $(b.dataset.target).classList.contains('hidden');
      if (b.dataset.target === id) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });
    if (move) {
      var title = $(id).querySelector('h2');
      title.tabIndex = -1;
      title.focus({preventScroll: true});
      $(id).scrollIntoView({block: 'start'});
    }
  }

  /* ===== 取込 ===== */

  function readSheet(file, sheetName) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onerror = function () { reject(new Error(file.name + ' を読み込めませんでした')); };
      fr.onload = function () {
        try {
          // 日付はシリアル値のまま受け取る（理由は core.js の XLSX_READ_OPTIONS を参照）
          var opts = { type: 'array' };
          Object.keys(Core.XLSX_READ_OPTIONS).forEach(function (k) { opts[k] = Core.XLSX_READ_OPTIONS[k]; });
          var wb = XLSX.read(new Uint8Array(fr.result), opts);
          var name = sheetName || wb.SheetNames[0];
          var ws = wb.Sheets[name];
          if (!ws) throw new Error('シート「' + name + '」が見つかりません（' + file.name + '）');
          resolve({
            rows: XLSX.utils.sheet_to_json(ws, { defval: null, raw: true }),
            sheetName: name
          });
        } catch (e) { reject(e); }
      };
      fr.readAsArrayBuffer(file);
    });
  }

  /** 見出し行に必須列が揃っているか確認する */
  function checkColumns(rows, needed, label) {
    if (!rows.length) throw new Error(label + 'にデータ行がありません');
    var have = Object.keys(rows[0]).map(function (k) { return Core.normalizeKey(k); });
    var missing = needed.filter(function (c) { return have.indexOf(Core.normalizeKey(c)) < 0; });
    if (missing.length) {
      throw new Error(label + 'に必要な列が見つかりません: ' + missing.join(' / ') +
        '\n先頭シートの1行目に見出しがあるか確認し、正しいファイルを選び直してください。');
    }
  }

  /* ===== 表示 ===== */

  function renderStats(r) {
    var s = r.stats;
    var items = [
      ['対象職員', s.staffWithTarget, '選択前の人数', 'accent'],
      ['対象扶養親族', s.targetDeps, '', 'accent'],
      ['在職者', s.activeStaff, '名簿 ' + s.rosterRows + ' 行中', ''],
      ['身分により除外', s.excludedByStatus, '', ''],
      ['エラー', r.errors.length, '', r.errors.length ? 'err' : ''],
      ['警告', r.warnings.length, '', r.warnings.length ? 'warn' : '']
    ];
    $('stats').innerHTML = items.map(function (i) {
      return '<div class="stat' + (i[3] ? ' stat--' + i[3] : '') + '"><b>' + i[1] + '</b><span>' + i[0] +
             (i[2] ? '<br>' + i[2] : '') + '</span></div>';
    }).join('');
  }

  function renderMsgs(r) {
    var groups = [
      ['err',  'エラー（印刷対象から除外しました）', r.errors],
      ['warn', '警告（確認してください）',            r.warnings],
      ['info', 'お知らせ',                            r.infos]
    ];
    $('msgs').innerHTML = groups.filter(function (g) { return g[2].length; }).map(function (g) {
      var lis = g[2].map(function (m) {
        var where = m.src + (m.row ? ' ' + m.row + '行目' : '');
        return '<li>［' + Render.esc(where) + '］' + Render.esc(m.msg) + '</li>';
      }).join('');
      return '<div class="msg ' + g[0] + '"><h3>' + g[1] + '（' + g[2].length + '件）</h3><ul>' + lis + '</ul></div>';
    }).join('') || '<div class="msg info"><h3>エラー・警告はありません</h3></div>';
  }

  function renderList() {
    var r = state.result;
    var sel = $('filterShozoku');
    var cur = sel.value;
    var names = [];
    r.sheets.forEach(function (s) { if (names.indexOf(s.shozokuName) < 0) names.push(s.shozokuName); });
    sel.innerHTML = '<option value="">すべて</option>' +
      names.map(function (n) { return '<option>' + Render.esc(n) + '</option>'; }).join('');
    sel.value = cur;
    drawRows();
  }

  /** 画面で選ばれている並び順を適用した全件。一覧・印刷・CSVはすべてこれを通す */
  function orderedSheets() {
    return Core.sortSheets(state.result.sheets, $('sortOrder').value);
  }

  /** 一覧に表示中（所属の絞り込み後）。CSV出力の範囲でもある */
  function visibleSheets() {
    var f = $('filterShozoku').value;
    return orderedSheets().filter(function (s) { return !f || s.shozokuName === f; });
  }

  function drawRows() {
    var tb = $('list').tBodies[0];
    tb.innerHTML = visibleSheets().map(function (s) {
      var on = state.selected[s.no] !== false;
      return '<tr class="' + (on ? '' : 'off') + '" data-no="' + s.no + '">' +
        '<td class="w1"><input type="checkbox" aria-label="' + Render.esc(s.name).replace(/"/g, '&quot;') + ' を印刷" data-no="' + s.no + '"' + (on ? ' checked' : '') + '></td>' +
        '<td>' + Render.esc(s.shozokuName) + '</td>' +
        '<td>' + Render.esc(s.no) + '</td>' +
        '<td>' + Render.esc(s.name) + '</td>' +
        '<td>' + s.deps.map(function (d) {
            return Render.esc(d.name) + '（' + Render.esc(d.birthWareki) + '・' + d.age + '才）';
          }).join('、') + '</td>' +
        '<td class="w1">' + s.deps.length + '</td>' +
      '</tr>';
    }).join('');
    updateCount();
  }

  /** 印刷対象（チェックが入っている職員）。所属の絞り込みとは無関係 */
  function chosen() {
    return orderedSheets().filter(function (s) { return state.selected[s.no] !== false; });
  }

  function updateCount() {
    var total = chosen().length;
    // 見出しのチェックを、表示中の行の状態に合わせる（全部＝オン／一部＝「－」／なし＝オフ）
    var vis = visibleSheets();
    var on = vis.filter(function (s) { return state.selected[s.no] !== false; }).length;
    var hidden = total - on;
    var filtered = !!$('filterShozoku').value;
    $('selCount').textContent = '印刷 ' + total + ' 枚 ／ 全 ' + state.result.sheets.length + ' 人';
    $('scopeText').textContent = (filtered ? '表示中 ' + vis.length + ' 人のうち ' + on + ' 人を選択。' : '') +
      (hidden ? 'ほかの所属の ' + hidden + ' 人も印刷されます。' :
       !total ? '印刷したい職員にチェックを入れてください。' :
       filtered ? 'ほかの所属は印刷されません。' : 'チェックした職員ごとに1枚ずつ印刷します。');
    $('scopeText').parentNode.parentNode.classList.toggle('caution', hidden > 0);
    $('onlyHere').classList.toggle('hidden', !filtered);
    $('onlyHere').disabled = !vis.length || (!hidden && on === vis.length);
    $('btnPreview').disabled = !total;
    $('btnPreview').textContent = total ? total + ' 枚の印刷プレビューを作る' : '印刷プレビューを作る';
    $('chkAll').checked = vis.length > 0 && on === vis.length;
    $('chkAll').indeterminate = on > 0 && on < vis.length;
  }

  /* ===== イベント ===== */

  function ready() {
    var roster = $('fRoster').files[0], deps = $('fDeps').files[0];
    var message = !roster && !deps ? '名簿データと扶養データを選んでください。' :
      !roster ? 'あと1つ、人事システムの名簿データを選んでください。' :
      !deps ? 'あと1つ、給与システムの扶養データを選んでください。' :
      !/\.xlsx?$/i.test(roster.name) || !/\.xlsx?$/i.test(deps.name) ?
      'Excel ファイル（.xlsx または .xls）を選んでください。' : '';
    $('june').textContent = $('fy').value + '年6月';
    [['rosterMark',roster], ['depsMark',deps]].forEach(function (entry) {
      var mark = $(entry[0]);
      mark.textContent = entry[1] ? '選択済み' : '未選択';
      mark.classList.toggle('picked', !!entry[1]);
    });
    $('btnRun').disabled = !!message || reading || !$('fy').value;
    $('loadStatus').textContent = reading ? 'Excel を読み込んでいます…' :
      (message || (state.result ? '抽出済みです。再抽出すると印刷対象の選択はリセットされます。' :
      '2つ選択できました。ファイル名を確かめて抽出してください。'));
  }

  function fail(e) {
    $('secResult').classList.remove('hidden');
    $('stats').innerHTML = '';
    $('outcome').textContent = 'ファイルを確認して、もう一度抽出してください。';
    $('msgs').innerHTML = '<div class="msg err"><h3>読み込みに失敗しました</h3>' +
      Render.esc(e.message || e).replace(/\n/g, '<br>') + '</div>';
    $('toList').classList.add('hidden');
    step('secResult', true);
  }

  function readInput(file, sheet, label) {
    return readSheet(file, sheet).catch(function () {
      throw new Error(label + '「' + file.name + '」を開けません。Excel で開けることを確認し、.xlsx で保存して選び直してください。');
    });
  }

  function run() {
    if (reading || $('btnRun').disabled) return;
    var fy = parseInt($('fy').value, 10);
    var C = Config.columns;
    invalidateResult();
    var token = revision;
    reading = true;
    $('staleNote').classList.add('hidden');
    ready();
    Promise.all([
      readInput($('fRoster').files[0], Config.sheetNames.roster, '名簿データ'),
      readInput($('fDeps').files[0], Config.sheetNames.deps, '扶養データ')
    ]).then(function (res) {
      if (revision !== token) return;
      function has(index, column) {
        return Object.keys(res[index].rows[0] || {}).some(function (k) {
          return Core.normalizeKey(k) === Core.normalizeKey(column);
        });
      }
      if (!has(0, C.rosterNo) && has(0, C.depNo) && has(1, C.rosterNo) && !has(1, C.depNo)) {
        throw new Error('名簿と扶養のファイルが逆のようです。名簿には人事システム、扶養には給与システムの Excel を選んでください。');
      }
      checkColumns(res[0].rows, [C.rosterNo, C.rosterName, C.zaishoku, C.shibun, C.shozokuName], '名簿データ');
      checkColumns(res[1].rows, [C.depNo, C.depYear, C.depName, C.birthday, C.teate, C.kingaku], '扶養データ');
      state.roster = res[0].rows;
      state.deps = res[1].rows;
      state.result = Core.extract({ roster: state.roster, deps: state.deps, fy: fy, config: Config });
      var r = state.result;
      var count = r.sheets.length;
      $('filterShozoku').value = '';
      renderStats(r);
      renderMsgs(r);
      $('secResult').classList.remove('hidden');
      $('toList').classList.toggle('hidden', !count);
      $('outcome').textContent = Core.fiscalYearLabel(fy) + '　印刷対象は ' + count + ' 人です。' +
        (!count ? '対象年度と給与システムの出力月（' + fy + '年6月）、下のメッセージを確認してください。' :
         r.errors.length || r.warnings.length || r.infos.length ? '下のメッセージを確認してから、印刷対象を選んでください。' :
         '人数を確認して「印刷する職員を選ぶ」へ進んでください。');
      if (count) {
        renderList();
        $('secList').classList.remove('hidden');
      }
      step('secResult', true);
    }).catch(function (e) {
      if (revision === token) fail(e);
    }).finally(function () {
      if (revision === token) { reading = false; ready(); }
    });
  }

  function preview() {
    var list = chosen();
    if (!list.length) { alert('印刷対象が選択されていません。'); return; }
    renderPreview(list);
    $('secPrint').classList.remove('hidden');
    step('secPrint', true);
  }

  // 同じ抽出結果内でのチェック変更は、変更された帳票だけを追加・削除する。
  // 取込や年度の変更時には closePreview で対応表も破棄する。
  var previewItems = [];
  function renderPreview(list) {
    var root = $('sheets');
    var fiscal = state.result.fiscal;
    if (!previewItems.length || previewItems.length !== root.childElementCount) {
      root.innerHTML = Render.sheets(list, fiscal);
    } else {
      var keep = new Set(list);
      var existing = new Map();
      Array.from(root.children).forEach(function (node, i) {
        var item = previewItems[i];
        if (keep.has(item)) existing.set(item, node);
        else node.remove();
      });
      var next = root.firstElementChild;
      list.forEach(function (item) {
        var node = existing.get(item);
        if (node === next) next = next.nextElementSibling;
        else if (node) root.insertBefore(node, next);
        else if (next) next.insertAdjacentHTML('beforebegin', Render.sheet(item, fiscal));
        else root.insertAdjacentHTML('beforeend', Render.sheet(item, fiscal));
      });
    }
    previewItems = list;
    $('printCount').textContent = 'A4 縦　' + list.length + ' 枚';
    var units = Array.from(new Set(list.map(function (s) { return s.shozokuName || '所属未設定'; })));
    $('printScope').textContent = Core.fiscalYearLabel(state.result.fiscal.fy) + '　' +
      (units.length <= 3 ? units.join('・') : units.length + ' 所属') + '　合計 ' + list.length + ' 枚。' +
      ($('filterShozoku').value && list.some(function (s) { return s.shozokuName !== $('filterShozoku').value; }) ?
        '絞り込みで非表示の職員も含みます。' : '');
  }

  function closePreview() {
    previewItems = [];
    $('sheets').innerHTML = '';
    $('secPrint').classList.add('hidden');
  }

  function previewOpen() { return !$('secPrint').classList.contains('hidden'); }

  /**
   * 印刷対象（チェック・並び順）が変わったときに呼ぶ。
   * プレビューが開いていれば、その場で作り直す。古いプレビューのまま印刷されるのを防ぐため。
   * （以前はチェックを変えてもプレビューが残り、外したはずの人まで印刷できてしまった）
   */
  function refreshPreview() {
    if (!previewOpen()) return;
    var list = chosen();
    if (list.length) renderPreview(list);
    else { closePreview(); step('secList', false); }
  }

  /**
   * 年度・ファイルが変わったときに呼ぶ。抽出結果はもう画面の条件と一致しないので、
   * 一覧・プレビューごと片付ける（年度を変えても前の年度の結果を印刷できてしまう事故を防ぐ。
   * 調査書の見出しには年度が入らないため、紙を見ても気づけない）。
   */
  function invalidateResult() {
    revision++;
    reading = false;
    var hadResult = !!state.result;
    state.result = state.roster = state.deps = null;
    state.selected = {};
    closePreview();
    $('secResult').classList.add('hidden');
    $('secList').classList.add('hidden');
    $('staleNote').classList.toggle('hidden', !hadResult);
    $('list').tBodies[0].textContent = '';
    $('msgs').textContent = '';
    step('secLoad', false);
  }

  /** 一覧に表示中（所属フィルタ・並び順を反映）の対象扶養親族をCSVで書き出す。印刷用チェックとは独立。 */
  function exportCsv() {
    var list = visibleSheets();
    if (!list.length) { alert('CSVに出力する対象がありません。'); return; }
    var csv = Csv.build(list);
    // 並び順をファイル名に入れ、所属順と職員番号順を両方保存しても上書きされないようにする
    var order = $('sortOrder').value === 'number' ? '職員番号順' : '所属順';
    var filename = '対象扶養親族一覧_' + state.result.fiscal.fy + '年度_' + order + '.csv';
    Csv.download(csv, filename);
  }

  /** 年度hintの本文（例:「令和8年度：基準日 2026/6/1、2008/4/1 以前の出生者が対象」）*/
  function fyHintText(v) {
    return isFinite(v)
      ? Core.fiscalYearLabel(v) + '：基準日 ' + v + '/6/1、' + (v - 18) + '/4/1 以前の出生者が対象'
      : '';
  }

  /** 対象年度プルダウンに選択肢を並べる（当年度を基準に前後の年度を表示。docs/spec.md 6章） */
  function populateFyOptions() {
    var fy0 = Core.currentFy();
    var range = Config.fiscalYearRange || { before: 2, after: 3 };
    var opts = [];
    for (var y = fy0 - range.before; y <= fy0 + range.after; y++) {
      opts.push('<option value="' + y + '"' + (y === fy0 ? ' selected' : '') + '>' +
        Render.esc(Core.fiscalYearLabel(y)) + '（' + y + '）</option>');
    }
    $('fy').innerHTML = opts.join('');
  }

  /** 画面右上・最下部にバージョンを表示する（assets/version.js が値を持つ）。
      別のPCと見た目や動作が食い違ったとき、どちらが新しい版かを一目で確認できるようにするためのもの。 */
  function showVersion() {
    var v = (typeof window !== 'undefined' && window.APP_VERSION) || '不明';
    var d = (typeof window !== 'undefined' && window.APP_VERSION_DATE) || '';
    var badge = $('verBadge');
    if (badge) { badge.textContent = 'Ver ' + v; badge.title = d ? d + ' 更新' : ''; }
    var foot = $('verFoot');
    if (foot) { foot.textContent = 'Ver ' + v + (d ? '（' + d + '）' : ''); }
  }

  document.addEventListener('DOMContentLoaded', function () {
    showVersion();
    populateFyOptions();
    $('fyHint').textContent = fyHintText(parseInt($('fy').value, 10));
    $('fy').addEventListener('change', function () {
      $('fyHint').textContent = fyHintText(parseInt($('fy').value, 10));
      invalidateResult();
      ready();
    });
    $('fRoster').addEventListener('change', function () { invalidateResult(); ready(); });
    $('fDeps').addEventListener('change', function () { invalidateResult(); ready(); });
    $('btnRun').addEventListener('click', run);
    $('filterShozoku').addEventListener('change', function () { drawRows(); refreshPreview(); });
    $('onlyHere').addEventListener('click', function () {
      var unit = $('filterShozoku').value;
      if (!unit || !visibleSheets().length) return;
      state.result.sheets.forEach(function (s) { state.selected[s.no] = s.shozokuName === unit; });
      drawRows();
      refreshPreview();
    });
    $('toList').onclick = function () { step('secList', true); };
    $('toLoad').onclick = function () { step('secLoad', true); };
    document.querySelectorAll('#flow button').forEach(function (b) {
      b.onclick = function () { step(b.dataset.target, true); };
    });
    step('secLoad', false);

    // 既定の並び順を設定から反映（未設定・未知の値なら所属順のまま）
    if (Config.defaultSortOrder === 'number') $('sortOrder').value = 'number';
    // 並び順を変えたら一覧を引き直し、プレビューが開いていれば新しい並びで作り直す
    $('sortOrder').addEventListener('change', function () { drawRows(); refreshPreview(); });

    $('list').addEventListener('change', function (e) {
      var cb = e.target;
      if (cb.tagName !== 'INPUT' || !cb.hasAttribute('data-no')) return;
      state.selected[cb.dataset.no] = cb.checked;
      cb.closest('tr').classList.toggle('off', !cb.checked);
      updateCount();
      refreshPreview();
    });
    function selectVisible(on) {
      visibleSheets().forEach(function (s) { state.selected[s.no] = on; });
      drawRows();
      refreshPreview();
    }
    $('chkAll').addEventListener('change', function () { selectVisible($('chkAll').checked); });
    $('btnAll').addEventListener('click', function () { selectVisible(true); });
    $('btnNone').addEventListener('click', function () { selectVisible(false); });
    $('btnPreview').addEventListener('click', preview);
    $('btnCsv').addEventListener('click', exportCsv);
    $('btnPrint').addEventListener('click', function () { window.print(); });
    $('btnBack').addEventListener('click', function () {
      closePreview();
      step('secList', true);
    });
    ready();
  });
})();
