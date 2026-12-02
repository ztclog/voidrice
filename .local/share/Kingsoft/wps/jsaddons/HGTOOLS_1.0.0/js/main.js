/* HG 工具箱功能区入口：三个按钮 + 打开右侧任务窗格 */

// 本会话内记住已创建的窗格，避免 PluginStorage 拿不到 ID 时重复创建。
var _HG_PANE = null;

function GetUrlPath() {
    try {
        var href = String(window.location.href);
        var q = href.indexOf('?');
        if (q >= 0) { href = href.substring(0, q); }
        var h = href.indexOf('#');
        if (h >= 0) { href = href.substring(0, h); }
        var i = href.lastIndexOf('/');
        if (i > 0) { return href.substring(0, i); }
    } catch (e) {}
    try {
        if (typeof wps !== 'undefined' && wps && wps.AddonPath) {
            return String(wps.AddonPath).replace(/[\\/]+$/, '');
        }
    } catch (e) {}
    return '.';
}

// silent=true 时（启动自动打开）失败不弹窗，避免每次启动打扰。
function ShowToolBox(silent) {
    try {
        if (typeof wps === 'undefined' || !wps || typeof wps.CreateTaskPane !== 'function') {
            if (!silent) { HG.msg('当前 WPS 版本不支持任务窗格。\n可先使用功能区上的三个按钮。'); }
            return null;
        }
        try {
            if (_HG_PANE) { _HG_PANE.Visible = true; return _HG_PANE; }
        } catch (e) { _HG_PANE = null; }
        var id = null;
        try { id = wps.PluginStorage.getItem('HG_PANE_ID'); } catch (e) {}
        if (id) {
            try {
                var old = wps.GetTaskPane(id);
                if (old) { _HG_PANE = old; old.Visible = true; return old; }
            } catch (e) {}
        }
        var pane = wps.CreateTaskPane(GetUrlPath() + '/taskpane.html');
        try { pane.DockPosition = wps.Enum.JSKsoEnum_msoCTPDockPositionRight; } catch (e) {}
        try { pane.Width = 348; } catch (e) {}
        pane.Visible = true;
        _HG_PANE = pane;
        try {
            if (pane.ID !== null && pane.ID !== undefined && pane.ID !== '') {
                wps.PluginStorage.setItem('HG_PANE_ID', String(pane.ID));
            }
        } catch (e) {}
        return pane;
    } catch (e) {
        if (!silent) { HG.msg('打开工具箱面板失败：' + (e && e.message ? e.message : e)); }
        return null;
    }
}

function BackUp() {
    try {
        var p = HG.backup();
        HG.msg('已备份到：\n' + p);
    } catch (e) {
        HG.msg('备份失败：' + (e && e.message ? e.message : e));
    }
}

function FontFormatting() {
    try {
        var r = HG.unifyFont();
        var text = '已统一字体：' + r.ok + ' 个工作表';
        if (r.fail > 0) { text += '，' + r.fail + ' 个失败（可能被保护）'; }
        HG.msg(text);
    } catch (e) {
        HG.msg('统一字体失败：' + (e && e.message ? e.message : e));
    }
}

function PasteAll() {
    try {
        var r = HG.convert(HG.loadOptions());
        HG.msg(r.message);
    } catch (e) {
        HG.msg('转换失败：' + (e && e.message ? e.message : e));
    }
}

function OnAddinLoad(ribbonUI) {
    try {
        if (HG.autoOpenEnabled()) {
            setTimeout(function () { ShowToolBox(true); }, 1500);
        }
    } catch (e) {}
    return true;
}
