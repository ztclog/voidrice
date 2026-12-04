# 全局工作约定（机器级，所有项目适用）

这些约定与具体项目无关，在本机任何目录、任何会话都成立。
项目专有的内容写在 `<项目根>/AGENTS.md`：只写项目特有的事，不要复制本文件的段落（两份重复迟早漂移）。
加载顺序：本文件 → 项目根逐级到当前目录，越具体越靠后；嵌套目录的 AGENTS.md 只在 read/write/edit 触达后加载，bash 不算；项目根以 `.git` 判定，没有就以 cwd 为根。

## 文件与目录
- 临时文件一律放 `./.tmp/`，**禁止用 `/tmp`**：本机 `/tmp` 是每次 bash 调用独立的 tmpfs，跨调用必丢（实测：写进去的文件下一次调用就没了）。
- 中间产物放 `./build/`，交付物放 `./out/`；目录不存在就 `mkdir -p`，不要因为它不存在就改用别的地方。
- 相对路径都以当前项目根为基准，不要往项目外写；`.tmp` 涨到约 500MB 或会话收尾时清一次。

## Python
- 优先系统 `python3`（已装 pandas/openpyxl/python-docx/pypdf/python-pptx/PyMuPDF/lxml/matplotlib/opencv）；用某库前先 `python3 -c 'import X'` 探测，缺库先问用户，不要 `pip install`。
- 确需隔离环境时用 `uv venv` 建在项目内（不放 `/tmp`、不装到全局），建之前先说明；往里装包同样先问。
- `UV_CACHE_DIR` 永远指 `$HOME/.cache/uv`，不要指 `/tmp` 或工作区。

## 读文件顺序（能不解图就不解图）
1. 文本能取到就先取文本：`pdftotext` / `python-docx` / `qsv` / 直接 read。
2. 必须看版面才 `document_render`（office skill 提供），`dpi=60~80`，只 render 需要的页。
3. 多图对比用 `magick montage` 拼 contact sheet（一次看 20 张），别逐张 `read_image`。

## 命令
- 常用动作先 `just --list`：当前目录有 justfile 就用现成配方，没有就跳过这条。
- 预计超过 60 秒的批处理走后台：原生工具模式用 `run_in_background: true` + `job_output(wait)`；PTC 模式在 `run_code` 里 `tools.bash({ run_in_background: true })` 拿 jobId 再收。交互式、需要即时输出的命令仍走前台。
- 删除、移动、覆盖前先打印目标绝对路径核对；批量操作先 dry-run 列出命中项，再执行。

## 本机 DSH 事实
- `DSH_HOME=/home/ztclog/.local/share/dsh`；激活 profile=`profiles/web/`，配置以 `cordis.patch.yml` 为准。
- 安装目录 `/usr/lib/node_modules/@deepseek-ai/dsh/`：`docs/`、各包 `README.zh.md` 与 `lib/` 源码是权威依据，不要凭印象猜行为。
- 会话日志：`sessions/<workspace>/<日期>/<id>/session.v4.jsonl.zstd`，`zstd -dc` 后逐行 JSON。
- 查 npm 包要带 `--cache .tmp/npmcache`（默认 cache 只读，否则 EROFS）。

## 改 DSH 配置的流程
- 改前备份到 `.tmp/profile-backup-<日期>/`；改后用 python 校验 YAML/JSON，并报告条目数变化与 diff。
- 会写 profile 之外路径、或用 `plugin_manager`（需 danger-full-access）时，先说清要改什么，再执行。
- 不要把 `sk-...`、token、cookie 写进回复、日志或交付物。

## 交付
- docx/xlsx 改完用 office 工具渲染首页自检（`document_render`），不要口头断言格式正确；没有 office skill 就明说没验证。
- 结论里给绝对路径，不要只说"已生成"；关键结论附证据（文件:行号、命令输出）。
- 大输出（>200 行或 >10KB）写进 `out/`，回复里只给路径与摘要，不要贴聊天。
- 默认中文作答；用户用英文或项目本身是英文时跟随。
