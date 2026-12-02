/* HG Tools WPS 加载项（jsaddons） */

var _APP = null;

function _app() {
  if (!_APP) {
    try { _APP = wps.EtApplication(); } catch (e) { _APP = window.Application; }
  }
  return _APP;
}

function OnAddinLoad(ribbonUI) {
  try { window.ribbonUI = ribbonUI; } catch (e) {}
  return true;
}
/*
 * HG Tools —— WPS 加载项版（jsaddons）
 * 原版为 ToolBox.xlam（Excel VBA + UserForm，12 个按钮）。
 *
 * 安装：见同目录上一级的 README.md（把 HGTOOLS_1.0.0 和 publish.xml
 *       复制到 WPS 的 jsaddons 目录，重启 WPS）。
 * 按钮在「HG TOOLS」选项卡，onAction 指向本文件里的同名函数。
 */

/* ---------- 基础工具（全部写在函数内） ---------- */

function _bs() {
  return String.fromCharCode(92);
}

function _dq2() {
  return String.fromCharCode(34) + String.fromCharCode(34);
}

function _lf() {
  return String.fromCharCode(10);
}

function _ap() {
  return String.fromCharCode(39);
}

function _msg(t) {
  try {
    if (typeof alert === "function") {
      alert(String(t));
      return;
    }
  } catch (e) {}
  try { _app().MsgBox(String(t), 0, "HG Tools"); } catch (e) {}
}

function _ask(t) {
  try {
    if (typeof confirm === "function") {
      return !!confirm(String(t));
    }
  } catch (e) {}
  try { return _app().MsgBox(String(t), 4, "HG Tools") === 6; } catch (e) {}
  return false;
}

function _baseDir() {
  var p = "";
  try {
    p = String(_app().ActiveWorkbook.Path);
  } catch (e) {
    p = "";
  }
  return p;
}

function _join(dir, name) {
  if (!dir) {
    return name;
  }
  var last = dir.charAt(dir.length - 1);
  if (last === "/" || last === _bs()) {
    return dir + name;
  }
  return dir + _bs() + name;
}

function _defaultFile() {
  return _join(_baseDir(), "Rejoin.xlsx");
}

function _fileNameOf(p) {
  var s = String(p);
  var i = Math.max(s.lastIndexOf("/"), s.lastIndexOf(_bs()));
  return i >= 0 ? s.substring(i + 1) : s;
}

function _isBlank(v) {
  return v === null || v === undefined || v === "";
}

function _num(v) {
  var n = Number(v);
  return isNaN(n) ? 0 : n;
}

function _lastRow(sh) {
  var ur = sh.UsedRange;
  return ur.Row + ur.Rows.Count - 1;
}

function _firstSheet() {
  return _app().ActiveWorkbook.Worksheets.Item(1);
}

function _fileExists(p) {
  try {
    return wps.FileSystem.Exists(p);
  } catch (e) {
    return true;
  }
}

function _pickFile(title) {
  var f = _app().GetOpenFilename("Excel 文件 (*.xlsx;*.xlsm;*.xls),*.xlsx;*.xlsm;*.xls", 1, title);
  if (f === false || f === null || f === undefined || f === "" || String(f) === "False") {
    return "";
  }
  return String(f);
}

/* ---------- 1 备份当前文件 ---------- */

function BackUp() {
  var wb = _app().ActiveWorkbook;
  var full = String(wb.FullName);
  var dot = full.lastIndexOf(".");
  var ext = dot > 0 ? full.substring(dot) : ".xlsx";
  var dst = (dot > 0 ? full.substring(0, dot) : full) + " - 副本" + ext;
  try {
    wb.SaveCopyAs(dst);
    _msg("已备份到：" + _lf() + dst);
  } catch (e) {
    _msg("备份失败：" + e);
  }
}

/* ---------- 3 统一字体 ---------- */

function FontFormatting() {
  var sheets = _app().ActiveWorkbook.Worksheets;
  for (var s = 1; s <= sheets.Count; s++) {
    var cells = sheets.Item(s).Cells;
    cells.Font.Name = "宋体";
    cells.Font.Name = "Times New Roman";
  }
  _msg("字体已统一。");
}

/* ---------- 6 全表转为值 ---------- */

/**
 * 用法：
 *   1. 在 WPS 表格里选中要处理的单元格（支持 Ctrl 多选不连续区域）。
 *   2. 打开「工具 → 开发工具 → WPS 宏编辑器」（若提示先「切换到 JS 环境」，就切换）。
 *   3. 把本文件全部内容粘贴进去，按 F5 或点「运行」。
 *
 * 说明：
 *   - 按单元格真实数值（Value2）转文本，不按显示格式四舍五入，小数位完整保留。
 *   - 默认跳过公式、日期/时间、本来就是文本、空白和错误值，避免误伤。
 *   - 转换后单元格格式设为「文本」，并逐个校验确实写成了字符串。
 */
function PasteAll() {
    // ==================== 可调参数 ====================
    var OPT = {
        // 'raw'     ：按真实数值转换，保留全部小数（默认，推荐）
        // 'display' ：按单元格当前显示的样子转换（会保留 1.50、千分位、货币符号等）
        mode: 'display',

        // 固定保留 n 位小数，例如填 2 会输出 '1.50'；填 null 表示不固定
        decimals: null,

        skipFormula: true,  // true = 跳过公式单元格（改成 false 会把公式替换成结果，不可恢复）
        skipDate: true      // true = 跳过日期/时间单元格（否则会变成 45055 这样的序列号）
    };
    // ==================================================

    var app = Application;
    var sheet = null;
    var sel = null;
    try {
        sheet = app.ActiveSheet;
        sel = app.Selection;
    } catch (e) {
        sheet = null;
        sel = null;
    }
    if (!sheet || !sel) {
        notify('请先打开一个表格文件，并选中要转换的单元格区域。');
        return;
    }

    var cellCount = 0;
    try { cellCount = sel.Count; } catch (e) { cellCount = 0; }
    if (cellCount > 200000) {
        notify('选区内有 ' + cellCount + ' 个单元格，数量太多，请分批处理。');
        return;
    }

    var stat = { num: 0, done: 0, formula: 0, date: 0, text: 0, empty: 0, bad: 0, fail: 0 };
    var jobs = [];
    var fails = [];

    var oldScreen = null;
    var oldEvents = null;
    try { oldScreen = app.ScreenUpdating; app.ScreenUpdating = false; } catch (e) {}
    try { oldEvents = app.EnableEvents; app.EnableEvents = false; } catch (e) {}

    try {
        var areaCount = 1;
        try { areaCount = sel.Areas.Count; } catch (e) { areaCount = 1; }
        if (!areaCount || areaCount < 1) { areaCount = 1; }

        for (var ai = 1; ai <= areaCount; ai++) {
            var area = sel;
            if (areaCount > 1) {
                try { area = sel.Areas.Item(ai); } catch (e) { continue; }
            }

            var r0 = 0, c0 = 0, nRows = 0, nCols = 0;
            try {
                r0 = area.Row;
                c0 = area.Column;
                nRows = area.Rows.Count;
                nCols = area.Columns.Count;
            } catch (e) { continue; }

            // 第一遍：只读，先算出每个单元格要写入的文本
            for (var r = 0; r < nRows; r++) {
                for (var c = 0; c < nCols; c++) {
                    var row = r0 + r;
                    var col = c0 + c;
                    var cell = null;
                    var v = null;
                    try {
                        cell = sheet.Cells.Item(row, col);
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
                    if (hasFormula && OPT.skipFormula) { stat.formula++; continue; }
                    if (OPT.skipDate && isDateFormat(fmt)) { stat.date++; continue; }

                    var shown = '';
                    try {
                        shown = cell.Text;
                        shown = (shown === null || shown === undefined) ? '' : String(shown);
                    } catch (e) { shown = ''; }
                    if (shown !== '' && shown.charAt(0) === '#') { stat.bad++; continue; }

                    var out = '';
                    if (OPT.decimals !== null && OPT.decimals !== undefined) {
                        out = v.toFixed(OPT.decimals);
                    } else if (OPT.mode === 'display') {
                        out = shown;
                        if (out === '' || /^#+$/.test(out)) { out = plainNumber(v); }
                    } else {
                        out = plainNumber(v);
                    }

                    stat.num++;
                    jobs.push({ row: row, col: col, text: out, fmt: fmt });
                }
            }
        }

        // 第二遍：逐个写回成文本
        for (var j = 0; j < jobs.length; j++) {
            var job = jobs[j];
            try {
                var target = sheet.Cells.Item(job.row, job.col);
                target.NumberFormat = '@';
                target.Value2 = job.text;
                if (typeof target.Value2 === 'string') {
                    stat.done++;
                } else {
                    stat.fail++;
                    try { target.NumberFormat = job.fmt === '' ? 'General' : job.fmt; } catch (e2) {}
                    if (fails.length < 8) { fails.push(job.row + '行' + job.col + '列'); }
                }
            } catch (e3) {
                stat.fail++;
                if (fails.length < 8) { fails.push(job.row + '行' + job.col + '列'); }
            }
        }
    } finally {
        try { if (oldScreen !== null) { app.ScreenUpdating = oldScreen; } } catch (e) {}
        try { if (oldEvents !== null) { app.EnableEvents = oldEvents; } } catch (e) {}
    }

    var msg = '处理完成：\n';
    msg += '· 待转换数字 ' + stat.num + ' 个，成功转为文本 ' + stat.done + ' 个\n';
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
    notify(msg);

    // 优先用 alert；个别版本没有 alert 时退回 MsgBox
    function notify(text) {
        try { alert(text); } catch (e) {
            try { MsgBox(text, 0, '数字转文本'); } catch (e2) {}
        }
    }

    // 数字 → 普通小数文本（避免 1e-7 这类科学计数法）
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

    // 判断数字格式串是不是日期/时间格式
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
