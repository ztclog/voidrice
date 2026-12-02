/* HG 工具箱核心逻辑：备份 / 统一字体 / 数字转文本
 * 同时被功能区页面（index.html）和任务窗格（taskpane.html）加载。
 * 依赖 WPS JSAPI：wps.EtApplication()、wps.PluginStorage。
 */
var HG = (function () {
    'use strict';

    var _APP = null;
    var DEFAULTS = { mode: 'display', decimals: null, skipFormula: true, skipDate: true };

    // 取 WPS 表格 Application；任务窗格和加载项页面都适用。
    function app() {
        if (_APP) { return _APP; }
        try {
            if (typeof wps !== 'undefined' && wps && typeof wps.EtApplication === 'function') {
                var a1 = wps.EtApplication();
                if (a1) { _APP = a1; return _APP; }
            }
        } catch (e) {}
        try { if (typeof window !== 'undefined' && window.Application) { _APP = window.Application; return _APP; } } catch (e) {}
        try { if (typeof Application !== 'undefined' && Application) { _APP = Application; return _APP; } } catch (e) {}
        throw new Error('未连接到 WPS 表格，请在 WPS 表格中使用本面板。');
    }

    // 优先从活动窗口取「工作表选区」，而不是 Application.Selection。
    // 某些 WPS 版本/加载项宿主里，从功能区回调读 Application.Selection 会拿到整张已用区域，
    // 导致只选一个单元格却处理整表；ActiveWindow.RangeSelection 是窗口级选区，更可靠。
    function selectionOf(a) {
        var sel = null;
        try {
            var win = a.ActiveWindow;
            if (win) {
                try { sel = win.RangeSelection; } catch (e) { sel = null; }
                if (!sel) { try { sel = win.Selection; } catch (e) { sel = null; } }
            }
        } catch (e) {}
        if (!sel) { try { sel = a.Selection; } catch (e) { sel = null; } }
        return sel;
    }

    function currentSelection() { return selectionOf(app()); }

    function addressOf(rng) {
        try {
            if (!rng) { return ''; }
            if (typeof rng.Address === 'function') { return String(rng.Address()); }
            return String(rng.Address || '');
        } catch (e) { return ''; }
    }

    function describeSelection(rng) {
        if (!rng) { return '未选中'; }
        var addr = addressOf(rng);
        var n = 0, areas = 1, rows = 0, cols = 0;
        try { n = rng.Count; } catch (e) {}
        try { areas = rng.Areas.Count; } catch (e) {}
        try {
            var ar = rng.Areas.Item(1);
            rows = ar.Rows.Count; cols = ar.Columns.Count;
        } catch (e) {}
        var s = addr || '选区';
        if (n) { s += '（' + n + ' 格'; }
        if (rows && cols) { s += (n ? '，' : '（') + rows + ' 行 × ' + cols + ' 列'; }
        if (areas > 1) { s += (n || rows) ? '，' : '（'; s += areas + ' 个区域'; }
        if (n || rows || areas > 1) { s += '）'; }
        return s;
    }

    // 判断 inner 是否完全落在 outer 内；读不到边界时返回 true，避免误伤正常路径。
    function isRangeWithin(inner, outer) {
        try {
            if (!inner || !outer) { return false; }
            var ir = inner.Row, ic = inner.Column;
            var ih = inner.Rows.Count, iw = inner.Columns.Count;
            var orr = outer.Row, oc = outer.Column;
            var oh = outer.Rows.Count, ow = outer.Columns.Count;
            return ir >= orr && ic >= oc && ir + ih <= orr + oh && ic + iw <= oc + ow;
        } catch (e) { return true; }
    }

    function isSingleCell(rng) {
        try {
            return rng.Areas.Count === 1 && rng.Rows.Count === 1 && rng.Columns.Count === 1;
        } catch (e) { return false; }
    }

    // 设置要跨 WPS 重启保留：优先 localStorage（持久、同源页面共享）；
    // PluginStorage 官方文档写明“不持久化”，只作同一会话内跨页面的补充通道。
    function storageGet(key) {
        try {
            if (typeof localStorage !== 'undefined') {
                var lv = localStorage.getItem(key);
                if (lv !== null && lv !== undefined && lv !== '') { return lv; }
            }
        } catch (e) {}
        try {
            if (typeof wps !== 'undefined' && wps && wps.PluginStorage) {
                var v = wps.PluginStorage.getItem(key);
                if (v !== null && v !== undefined && v !== '') { return v; }
            }
        } catch (e) {}
        return null;
    }

    function storageSet(key, value) {
        var ok = false;
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(key, String(value));
                ok = true;
            }
        } catch (e) {}
        try {
            if (typeof wps !== 'undefined' && wps && wps.PluginStorage) {
                wps.PluginStorage.setItem(key, String(value));
                ok = true;
            }
        } catch (e) {}
        return ok;
    }

    function normalizeOptions(src) {
        src = src || {};
        var out = {};
        out.mode = (src.mode === 'raw') ? 'raw' : 'display';
        var d = src.decimals;
        if (d === '' || d === null || d === undefined) {
            out.decimals = null;
        } else {
            d = Number(d);
            out.decimals = (isFinite(d) && d >= 0 && d <= 20) ? Math.floor(d) : null;
        }
        out.skipFormula = src.skipFormula !== false;
        out.skipDate = src.skipDate !== false;
        return out;
    }

    function loadOptions() {
        var raw = storageGet('HG_OPTIONS');
        var src = null;
        if (raw) { try { src = JSON.parse(raw); } catch (e) { src = null; } }
        return normalizeOptions(src || {});
    }

    function saveOptions(o) {
        var normalized = normalizeOptions(o);
        storageSet('HG_OPTIONS', JSON.stringify(normalized));
        return normalized;
    }

    // 默认启动时自动打开面板；用户可在面板底部关闭。
    function autoOpenEnabled() {
        var v = storageGet('HG_AUTO_OPEN');
        if (v === null || v === undefined || v === '') { return true; }
        return String(v) === '1';
    }

    function setAutoOpen(on) { storageSet('HG_AUTO_OPEN', on ? '1' : '0'); }

    function msg(text) {
        try { if (typeof alert === 'function') { alert(String(text)); return; } } catch (e) {}
        try { var a = app(); if (a && a.MsgBox) { a.MsgBox(String(text), 0, 'HG 工具箱'); } } catch (e) {}
    }

    function fileExists(p) {
        try {
            if (typeof wps !== 'undefined' && wps && wps.FileSystem && wps.FileSystem.Exists) {
                return !!wps.FileSystem.Exists(p);
            }
        } catch (e) {}
        return false;
    }

    // 备份当前工作簿；同名副本已存在时自动加 (2)、(3)…，不覆盖旧备份。
    function backup() {
        var a = app();
        var wb = a.ActiveWorkbook;
        if (!wb) { throw new Error('没有打开的工作簿。'); }
        var full = '';
        try { full = String(wb.FullName || ''); } catch (e) { full = ''; }
        if (!full) { throw new Error('当前工作簿尚未保存，请先保存再备份。'); }
        var slash = Math.max(full.lastIndexOf('/'), full.lastIndexOf('\\'));
        var dot = full.lastIndexOf('.');
        var base = full;
        var ext = '.xlsx';
        if (dot > slash) { base = full.substring(0, dot); ext = full.substring(dot); }
        var dst = base + ' - 副本' + ext;
        var i = 2;
        while (fileExists(dst) && i < 1000) {
            dst = base + ' - 副本(' + i + ')' + ext;
            i++;
        }
        wb.SaveCopyAs(dst);
        return dst;
    }

    // 全工作簿统一字体：中文宋体，西文 Times New Roman。
    function unifyFont() {
        var a = app();
        var wb = a.ActiveWorkbook;
        if (!wb) { throw new Error('没有打开的工作簿。'); }
        var sheets = wb.Worksheets;
        var ok = 0;
        var fail = 0;
        for (var i = 1; i <= sheets.Count; i++) {
            try {
                var cells = sheets.Item(i).Cells;
                cells.Font.Name = '宋体';
                cells.Font.Name = 'Times New Roman';
                ok++;
            } catch (e) {
                fail++;
            }
        }
        return { sheets: sheets.Count, ok: ok, fail: fail };
    }
    function convert(options) {
    var opt = normalizeOptions(options);


    var t0 = Date.now();
    var a = app();
    var sheet = null;
        var sel = null;
        try {
            sheet = a.ActiveSheet;
            sel = selectionOf(a);
    } catch (e) {
        sheet = null;
        sel = null;
    }
    if (!sheet || !sel) {
        throw new Error('请先打开一个表格文件，并选中要转换的单元格区域。');
    }

    var cellCount = 0;
    try { cellCount = sel.Count; } catch (e) { cellCount = 0; }
    if (cellCount > 200000) {
        throw new Error('选区内有 ' + cellCount + ' 个单元格，数量太多，请分批处理。');
    }

        var stat = { num: 0, done: 0, formula: 0, date: 0, text: 0, empty: 0, bad: 0, fail: 0 };
        var fails = [];
        var selDesc = describeSelection(sel);
        // 只选一个单元格时，直接按这一个格处理，绕开 SpecialCells。
        // 某些 WPS 版本对单格调用 SpecialCells 会扩大到整表，这是本 bug 的根因之一。
        var single = (cellCount === 1) || isSingleCell(sel);
        // SpecialCells(2,1) 只返回常量数字，公式会被排除；单独统计一下公式数量。
        if (opt.skipFormula && !single) {
        try {
            var formulaSel = sel.SpecialCells(-4123);
            if (formulaSel && formulaSel.Count) { stat.formula = formulaSel.Count; }
        } catch (e) {}
    }
    var cells = null;
    try { cells = sheet.Cells; } catch (e) { cells = null; }

    var oldScreen = null;
    var oldEvents = null;
    try { oldScreen = a.ScreenUpdating; a.ScreenUpdating = false; } catch (e) {}
    try { oldEvents = a.EnableEvents; a.EnableEvents = false; } catch (e) {}

    try {
        var areas = collectAreas(sel);
        // 要连公式一起转，就不能用「数字常量」批量筛选，退回逐格
        var batch = true;
        try { batch = opt.skipFormula; } catch (e) { batch = true; }

        for (var ai = 0; ai < areas.length; ai++) {
            var area = areas[ai];
            if (!batch || single) { slowArea(area); continue; }

            var nums = null;
            try { nums = area.SpecialCells(2, 1); } catch (e) { nums = null; }
            if (!nums) {
                // 可能没有数字常量，也可能这个版本的 SpecialCells 不支持；退回逐格，保证能转
                slowArea(area);
                continue;
            }

            // 防御：个别 WPS 版本会把单格 SpecialCells 扩到整表；越界就退回逐格。
            if (!isRangeWithin(nums, area)) {
                slowArea(area);
                continue;
            }

            var subs = collectAreas(nums);
            for (var si = 0; si < subs.length; si++) {
                if (!isRangeWithin(subs[si], area)) { slowArea(area); break; }
                mixedArea(subs[si]);
            }
        }
    } finally {
        try { if (oldScreen !== null) { a.ScreenUpdating = oldScreen; } } catch (e) {}
        try { if (oldEvents !== null) { a.EnableEvents = oldEvents; } } catch (e) {}
    }

    var seconds = ((Date.now() - t0) / 1000).toFixed(1);
    var msg = '处理完成（耗时 ' + seconds + ' 秒）：\n';
    msg += '· 选区：' + selDesc + '\n';
    msg += '· 数字单元格 ' + stat.num + ' 个，成功转为文本 ' + stat.done + ' 个\n';
    if (stat.formula > 0) { msg += '· 跳过公式单元格 ' + stat.formula + ' 个\n'; }
    if (stat.date > 0) { msg += '· 跳过日期/时间单元格 ' + stat.date + ' 个\n'; }
    if (stat.text > 0) { msg += '· 非数字（文本/布尔/错误等）' + stat.text + ' 个，未改动\n'; }
    if (stat.empty > 0) { msg += '· 空白单元格 ' + stat.empty + ' 个\n'; }
    if (stat.bad > 0) { msg += '· 错误值或无法识别 ' + stat.bad + ' 个，未改动\n'; }
    if (stat.fail > 0) {
        msg += '· 写入失败 ' + stat.fail + ' 个';
        if (fails.length > 0) { msg += '（' + fails.join('、') + '）'; }
        msg += '\n';
    }
    return { stat: stat, seconds: seconds, message: msg, selection: selDesc };

    // ---------- 批量路径：Text-first，一次整块写回 ----------
    function mixedArea(na) {
        var rows = 0, cols = 0;
        try { rows = na.Rows.Count; cols = na.Columns.Count; } catch (e) { return; }
        if (!rows || !cols) { return; }
        var vals = null;
        try { vals = readMatrix(na.Value2, rows, cols); } catch (e) { vals = null; }
        if (!vals) { slowArea(na); return; }

        var display = (opt.mode === 'display' && (opt.decimals === null || opt.decimals === undefined));
        var texts = [];
        var fmts = [];
        var dates = [];
        var nums = 0;
        var bad = false;

        for (var r = 0; r < rows && !bad; r++) {
            var line = [];
            for (var c = 0; c < cols; c++) {
                var v = vals[r][c];
                if (typeof v !== 'number' || !isFinite(v)) { bad = true; break; }
                var cell = null;
                var fmt = '';
                try {
                    cell = getCell(na.Row + r, na.Column + c);
                    fmt = cell.NumberFormat;
                    fmt = (fmt === null || fmt === undefined) ? '' : String(fmt);
                } catch (e) { fmt = ''; }
                if (!fmts[r]) { fmts[r] = []; }
                fmts[r][c] = fmt;

                if (opt.skipDate && isDateFormat(fmt)) {
                    dates.push({ r: r, c: c, fmt: fmt, val: v });
                    line.push(String(v));  // 占位，写完马上还原
                    continue;
                }

                var t = null;
                if (display && cell) {
                    // 直接取屏幕上看到的文本：格式再怪也不会算偏
                    try {
                        t = cell.Text;
                        t = (t === null || t === undefined) ? null : String(t);
                    } catch (e) { t = null; }
                }
                var invalid = (t === null || t === '' || /^#+$/.test(t) || isErrorText(t) || isSciText(t));
                if (invalid) {
                    // ### / 科学计数法 / 空文本：用值和格式本地算
                    var alt = makeText(v, fmt);
                    if (alt === null || alt === '' || /^#+$/.test(alt) || isErrorText(alt)) {
                        alt = displayFallback(v, fmt);
                    }
                    t = alt;
                }
                line.push(t);
                nums++;
            }
            if (!bad) { texts.push(line); }
        }
        if (bad) { slowArea(na); return; }

        try {
            na.NumberFormat = '@';
            na.Value2 = (rows === 1 && cols === 1) ? texts[0][0] : texts;
        } catch (e) {
            // 整块写失败：先还原日期，再逐格处理
            for (var d0 = 0; d0 < dates.length; d0++) { restoreDate(na, dates[d0]); }
            try { na.Value2 = vals; } catch (e2) {}
            slowArea(na);
            return;
        }

        // 日期单元格刚才被写成了占位文本，这里还原成原来的日期值+格式
        for (var d = 0; d < dates.length; d++) { restoreDate(na, dates[d]); }

        stat.num += nums;
        stat.date += dates.length;
        var back = null;
        try { back = readMatrix(na.Value2, rows, cols); } catch (e5) { back = null; }
        for (var r2 = 0; r2 < rows; r2++) {
            for (var c2 = 0; c2 < cols; c2++) {
                if (isSkipped(dates, r2, c2)) { continue; }
                if (back && typeof back[r2][c2] === 'string') {
                    stat.done++;
                } else {
                    verifyOne(na.Row + r2, na.Column + c2, texts[r2][c2], fmts[r2][c2] || '', vals[r2][c2]);
                }
            }
        }
    }

    function restoreDate(na, dc) {
        try {
            var cell = getCell(na.Row + dc.r, na.Column + dc.c);
            cell.NumberFormat = dc.fmt === '' ? 'General' : dc.fmt;
            cell.Value2 = dc.val;
        } catch (e) {}
    }

    function isSkipped(list, r, c) {
        for (var i = 0; i < list.length; i++) {
            if (list[i].r === r && list[i].c === c) { return true; }
        }
        return false;
    }

    // 单格兜底校验/写入（批量失败时用）
    function verifyOne(row, col, text, oldFmt, oldVal) {
        try {
            var cell = getCell(row, col);
            cell.NumberFormat = '@';
            cell.Value2 = text;
            if (typeof cell.Value2 === 'string') {
                stat.done++;
            } else {
                stat.fail++;
                if (fails.length < 8) { fails.push(row + '行' + col + '列'); }
                try {
                    cell.NumberFormat = oldFmt === '' ? 'General' : oldFmt;
                    cell.Value2 = oldVal;
                } catch (e2) {}
            }
        } catch (e3) {
            stat.fail++;
            if (fails.length < 8) { fails.push(row + '行' + col + '列'); }
        }
    }

    // ---------- 逐格路径：格式混杂 / 特殊格式 / 要连公式一起转 ----------
    function slowArea(area) {
        var r0 = 0, c0 = 0, nRows = 0, nCols = 0;
        try {
            r0 = area.Row;
            c0 = area.Column;
            nRows = area.Rows.Count;
            nCols = area.Columns.Count;
        } catch (e) { return; }

        for (var r = 0; r < nRows; r++) {
            for (var c = 0; c < nCols; c++) {
                var row = r0 + r;
                var col = c0 + c;
                var cell = null;
                var v = null;
                try {
                    cell = getCell(row, col);
                    v = cell.Value2;
                } catch (e) { continue; }

                if (v === null || v === undefined || v === '') { stat.empty++; continue; }
                if (typeof v !== 'number') { stat.text++; continue; }
                if (!isFinite(v)) { stat.bad++; continue; }

                var fmt = '';
                try {
                    fmt = cell.NumberFormat;
                    fmt = (fmt === null || fmt === undefined) ? '' : String(fmt);
                } catch (e) { fmt = ''; }

                var hasFormula = false;
                try { hasFormula = !!cell.HasFormula; } catch (e) { hasFormula = false; }
                if (hasFormula && opt.skipFormula) { stat.formula++; continue; }
                if (opt.skipDate && isDateFormat(fmt)) { stat.date++; continue; }

                var shown = '';
                try {
                    shown = cell.Text;
                    shown = (shown === null || shown === undefined) ? '' : String(shown);
                } catch (e) { shown = ''; }
                if (isErrorText(shown)) { stat.bad++; continue; }

                var out = '';
                if (opt.decimals !== null && opt.decimals !== undefined) {
                    out = v.toFixed(opt.decimals);
                } else if (opt.mode === 'display') {
                    out = shown;
                    if (out === '' || /^#+$/.test(out) || isSciText(out)) {
                        out = displayFallback(v, fmt);
                    }
                } else {
                    out = plainNumber(v);
                }

                stat.num++;
                try {
                    cell.NumberFormat = '@';
                    cell.Value2 = out;
                    if (typeof cell.Value2 === 'string') {
                        stat.done++;
                    } else {
                        stat.fail++;
                        if (fails.length < 8) { fails.push(row + '行' + col + '列'); }
                        try { cell.NumberFormat = fmt === '' ? 'General' : fmt; } catch (e2) {}
                    }
                } catch (e3) {
                    stat.fail++;
                    if (fails.length < 8) { fails.push(row + '行' + col + '列'); }
                }
            }
        }
    }

    function makeText(v, fmt) {
        if (opt.decimals !== null && opt.decimals !== undefined) { return v.toFixed(opt.decimals); }
        if (opt.mode === 'display') { return formatDisplay(v, fmt); }
        return plainNumber(v);
    }

    function getCell(row, col) {
        if (cells) { return cells.Item(row, col); }
        return sheet.Cells.Item(row, col);
    }

    function collectAreas(rng) {
        var out = [];
        var n = 1;
        try { n = rng.Areas.Count; } catch (e) { n = 1; }
        if (!n || n < 1) { n = 1; }
        if (n === 1) { out.push(rng); return out; }
        for (var i = 1; i <= n; i++) {
            try { out.push(rng.Areas.Item(i)); } catch (e) {}
        }
        return out;
    }

    // 把 Range.Value2 规整成 rows×cols 的二维数组（兼容 1×1 标量、1D 行/列、1 基数组）
    function readMatrix(raw, rows, cols) {
        if (raw === null || raw === undefined) { return null; }
        if (typeof raw !== 'object') {
            return (rows === 1 && cols === 1) ? [[raw]] : null;
        }
        // 1 行多列，但给的是 1D 数组
        if (rows === 1 && cols > 1 && !Array.isArray(raw[0])) {
            var line1 = [];
            for (var c1 = 0; c1 < cols; c1++) {
                if (raw[c1] === undefined) { return null; }
                line1.push(raw[c1]);
            }
            return [line1];
        }
        // 多行 1 列，但给的是 1D 数组
        if (cols === 1 && rows > 1 && !Array.isArray(raw[0])) {
            var col1 = [];
            for (var r1 = 0; r1 < rows; r1++) {
                if (raw[r1] === undefined) { return null; }
                col1.push([raw[r1]]);
            }
            return col1;
        }
        var base = 0;
        if (rows > 1 && raw[0] === undefined && raw[1] !== undefined) { base = 1; }
        var m = [];
        for (var r = 0; r < rows; r++) {
            var rowRaw = raw[r + base];
            if (rowRaw === null || rowRaw === undefined) { return null; }
            var row = [];
            var cbase = 0;
            if (cols > 1 && Array.isArray(rowRaw) && rowRaw[0] === undefined && rowRaw[1] !== undefined) { cbase = 1; }
            for (var c = 0; c < cols; c++) {
                var v = Array.isArray(rowRaw) ? rowRaw[c + cbase] : (cols === 1 ? rowRaw : undefined);
                if (v === undefined) { return null; }
                row.push(v);
            }
            m.push(row);
        }
        return m;
    }

    // 抽样 3 个点，用单元格真实显示文本对照本地格式化结果
    function sampleMatches(na, texts, skips) {
        var rows = texts.length;
        var cols = texts[0].length;
        var pts = [[0, 0], [rows - 1, cols - 1], [Math.floor(rows / 2), Math.floor(cols / 2)]];
        var checked = 0;
        for (var i = 0; i < pts.length; i++) {
            var r = pts[i][0];
            var c = pts[i][1];
            if (r < 0 || c < 0 || r >= rows || c >= cols) { continue; }
            if (skips && isSkipped(skips, r, c)) { continue; }
            var t = null;
            try {
                var cell = getCell(na.Row + r, na.Column + c);
                t = cell.Text;
            } catch (e) { continue; }
            if (t === null || t === undefined) { continue; }
            t = String(t);
            if (t === '' || /^#+$/.test(t) || isSciText(t)) { continue; }  // 列宽不够/科学计数法，没法对照
            checked++;
            if (t !== texts[r][c]) { return false; }
        }
        return checked > 0 ? true : true;
    }

    // ---------- 显示文本还原 ----------
    // 把数字按 NumberFormat 还原成显示文本；不认识返回 null（交给逐格路径用 Text）
    function formatDisplay(n, fmt) {
        if (fmt === null || fmt === undefined) { return null; }
        var f = String(fmt);
        if (/^\s*(general|常规)\s*$/i.test(f)) { return generalText(n); }
        var sections = splitFormat(f);
        if (!sections || sections.length === 0) { return null; }

        var neg = n < 0;
        var sec;
        if (n === 0 && sections.length > 2) { sec = sections[2]; }
        else if (neg && sections.length > 1) { sec = sections[1]; }
        else { sec = sections[0]; }
        if (sec === '') { sec = sections[0]; }
        var negSection = neg && sections.length > 1;

        var p = parseSection(sec);
        if (!p) { return null; }

        var x = Math.abs(n);
        if (p.percent) { x = x * 100; }
        var s = x.toFixed(p.decimals);
        if (p.trimZero && p.decimals > 0) {
            s = s.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
        }
        if (p.grouping) { s = addGrouping(s); }
        s = p.prefix + s + p.suffix;
        if (neg) {
            if (p.paren) { s = '(' + s + ')'; }
            else { s = '-' + s; }
        }
        return s;
    }

    function splitFormat(f) {
        var out = [];
        var cur = '';
        var inQ = false;
        var depth = 0;
        for (var i = 0; i < f.length; i++) {
            var ch = f.charAt(i);
            if (ch === '"') { inQ = !inQ; cur += ch; continue; }
            if (!inQ) {
                if (ch === '[') { depth++; }
                else if (ch === ']' && depth > 0) { depth--; }
                else if (ch === ';' && depth === 0) { out.push(cur); cur = ''; continue; }
            }
            cur += ch;
        }
        out.push(cur);
        return out;
    }

    // 解析单段格式：返回 {decimals, trimZero, grouping, percent, prefix, suffix, paren} 或 null
    function parseSection(sec) {
        var lits = [];      // {pos, text}
        var first = -1, last = -1;
        var intPart = '', decPart = '';
        var seenDot = false;
        var grouping = false, percent = false, paren = false;
        var inQ = false, depth = 0, bracket = '';

        for (var i = 0; i < sec.length; i++) {
            var ch = sec.charAt(i);
            if (inQ) {
                if (ch === '"') { inQ = false; }
                else { addLit(i, ch); }
                continue;
            }
            if (ch === '"') { inQ = true; continue; }
            if (ch === '[') { depth++; bracket = ''; continue; }
            if (ch === ']') {
                if (depth > 0) {
                    depth--;
                    var lit = bracketLiteral(bracket);
                    if (lit === null) { return null; }
                    if (lit !== '') { addLit(i, lit); }
                }
                continue;
            }
            if (depth > 0) { bracket += ch; continue; }
            if (ch === '\\') {
                i++;
                if (i < sec.length) { addLit(i, sec.charAt(i)); }
                continue;
            }
            if (ch === '_' || ch === '*' || ch === '?' || ch === '@' || ch === 'E' || ch === 'e' || ch === '/') {
                return null;
            }
            if (ch === '0' || ch === '#' || ch === ',' || ch === '.') {
                if (first < 0) { first = i; }
                last = i;
                if (ch === ',') { grouping = true; }
                if (ch === '.') {
                    if (seenDot) { return null; }
                    seenDot = true;
                } else if (seenDot) {
                    decPart += ch;
                } else {
                    intPart += ch;
                }
                continue;
            }
            if (ch === '%') { percent = true; addLit(i, '%'); continue; }
            if (ch === '(' || ch === ')') { paren = true; addLit(i, ch); continue; }
            if (ch === '-' || ch === '+' || ch === ' ' || ch === '$' || ch === '¥' || ch === '￥' || ch === '€' || ch === '£') {
                addLit(i, ch);
                continue;
            }
            return null;
        }

        if (first < 0) { return null; }
        if (inQ || depth > 0) { return null; }
        if (intPart === '' && decPart === '') { return null; }

        var prefix = '', suffix = '';
        for (var k = 0; k < lits.length; k++) {
            var pos = lits[k].pos;
            var text = lits[k].text;
            if (pos < first) { prefix += text; }
            else if (pos > last) { suffix += text; }
            else { return null; }  // 数字中间夹字面量，不认识
        }
        // 负号/括号由外层统一加，这里去掉
        prefix = prefix.replace(/-/g, '').replace(/[()]/g, '').replace(/%/g, '');
        suffix = suffix.replace(/-/g, '').replace(/[()]/g, '').replace(/%/g, '');
        if (percent) { suffix += '%'; }
        if (paren) { paren = /\(/.test(lits.map(function (x) { return x.text; }).join('')) && /\)/.test(lits.map(function (x) { return x.text; }).join('')); }

        var decimals = decPart.length;
        var trimZero = decPart.indexOf('0') < 0;  // 全是 # 时可省尾零
        return {
            decimals: decimals,
            trimZero: trimZero,
            grouping: grouping,
            percent: percent,
            prefix: prefix,
            suffix: suffix,
            paren: paren
        };

        function addLit(pos, text) {
            lits.push({ pos: pos, text: text });
        }
    }

    function bracketLiteral(b) {
        if (/^\$/.test(b)) {
            var m = /^\$([^-]*)/.exec(b);
            return m && m[1] ? m[1] : '';
        }
        if (/^(red|blue|green|black|white|yellow|magenta|cyan|color\d+|<=|>=|<|>|=)/i.test(b)) { return ''; }
        return null;
    }

    function addGrouping(s) {
        var dot = s.indexOf('.');
        var ip = dot >= 0 ? s.substring(0, dot) : s;
        var fp = dot >= 0 ? s.substring(dot) : '';
        ip = ip.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        return ip + fp;
    }

    function generalText(n) {
        if (typeof n !== 'number') { return String(n); }
        if (n % 1 === 0 && Math.abs(n) < 1e21) { return String(n); }
        var s = String(Number(n.toPrecision(15)));
        if (s.indexOf('e') >= 0 || s.indexOf('E') >= 0) { s = plainNumber(Number(s)); }
        return s;
    }

    function isErrorText(s) {
        return /^#(DIV\/0!|N\/A|VALUE!|REF!|NAME\?|NUM!|NULL!|SPILL!|CALC!|GETTING_DATA|FIELD!|BLOCKED!|UNKNOWN!|CONNECT!|BUSY!)/i.test(s);
    }

    function isSciText(s) {
        return /[Ee][+-]?\d+$/.test(s);
    }

    function displayFallback(n, fmtStr) {
        var d = countDecimals(fmtStr);
        if (d !== null) {
            var x = n;
            if (fmtStr && String(fmtStr).indexOf('%') >= 0) { x = n * 100; }
            try { return x.toFixed(d); } catch (e) {}
        }
        return plainNumber(n);
    }

    function countDecimals(fmtStr) {
        if (!fmtStr) { return null; }
        var t = stripBrackets(String(fmtStr));
        var cut = t.indexOf(';');
        if (cut >= 0) { t = t.substring(0, cut); }
        t = stripQuoted(t);
        var dot = t.indexOf('.');
        if (dot < 0) { return null; }
        var n = 0;
        for (var i = dot + 1; i < t.length; i++) {
            var ch = t.charAt(i);
            if (ch === '0' || ch === '#' || ch === '?') { n++; }
            else { break; }
        }
        return n > 0 ? n : null;
    }

    function plainNumber(n) {
        var s = String(n);
        if (s.indexOf('e') < 0 && s.indexOf('E') < 0) { return s; }
        if (n !== 0 && isFinite(n)) {
            var digits = Math.ceil(-Math.log(Math.abs(n)) / Math.LN10) + 15;
            if (digits > 0 && digits <= 100) {
                s = n.toFixed(digits);
                if (s.indexOf('.') >= 0) {
                    s = s.replace(/0+$/, '');
                    if (s.charAt(s.length - 1) === '.') { s = s.substring(0, s.length - 1); }
                }
            }
        }
        return s;
    }

    function isDateFormat(fmtStr) {
        if (!fmtStr) { return false; }
        var t = stripBrackets(String(fmtStr));
        t = stripQuoted(t);
        return /[ymdhs]/i.test(t);
    }

    function stripBrackets(s) {
        var out = '';
        var depth = 0;
        for (var i = 0; i < s.length; i++) {
            var ch = s.charAt(i);
            if (ch === '[') { depth++; continue; }
            if (ch === ']') { if (depth > 0) { depth--; } continue; }
            if (depth === 0) { out += ch; }
        }
        return out;
    }

    function stripQuoted(s) {
        var out = '';
        var inQuote = false;
        for (var i = 0; i < s.length; i++) {
            var ch = s.charAt(i);
            if (ch === '"') { inQuote = !inQuote; continue; }
            if (!inQuote) { out += ch; }
        }
        return out;
    }


}

    return {
        app: app,
        selection: currentSelection,
        msg: msg,
        convert: convert,
        backup: backup,
        unifyFont: unifyFont,
        loadOptions: loadOptions,
        saveOptions: saveOptions,
        normalizeOptions: normalizeOptions,
        autoOpenEnabled: autoOpenEnabled,
        setAutoOpen: setAutoOpen,
        DEFAULTS: DEFAULTS
    };
})();
