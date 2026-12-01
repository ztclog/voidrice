-- 单文件配置：bootstrap → 选项 → 键位 → 自动命令 → LSP(可选) → 插件

-- 1. Bootstrap lazy.nvim
local lazypath = vim.fn.stdpath("data") .. "/lazy/lazy.nvim"
if not (vim.uv or vim.loop).fs_stat(lazypath) then
	local lazyrepo = "https://github.com/folke/lazy.nvim.git"
	local out = vim.fn.system({ "git", "clone", "--filter=blob:none", "--branch=stable", lazyrepo, lazypath })
	if vim.v.shell_error ~= 0 then
		vim.api.nvim_echo({
			{ "Failed to clone lazy.nvim:\n", "ErrorMsg" },
			{ out, "WarningMsg" },
			{ "\nPress any key to exit..." },
		}, true, {})
		vim.fn.getchar()
		os.exit(1)
	end
end
vim.opt.rtp:prepend(lazypath)

-- 2. 选项
vim.g.mapleader = " "
vim.g.maplocalleader = "\\"
pcall(vim.loader.enable) -- Lua 字节码缓存，加快启动（缓存目录不可写时忽略）

local opt = vim.opt

-- 界面
opt.number = true
opt.relativenumber = true
opt.cursorline = true
opt.cursorcolumn = true
opt.wrap = false
opt.termguicolors = true
opt.title = true
opt.signcolumn = "auto" -- 用 LSP/gitsigns 后可以改成 "yes"，避免整行抖动
opt.winborder = "rounded" -- 0.11+：浮窗和补全菜单统一圆角
opt.list = true
opt.listchars = { tab = "» ", trail = "·", nbsp = "␣" }
opt.scrolloff = 4
opt.sidescrolloff = 8
opt.confirm = true
opt.mouse = "a"
opt.smoothscroll = true
opt.inccommand = "split" -- :s 替换时实时预览

-- 缩进：默认 expandtab=false/tabstop=8，写 Python 会插入真 tab
opt.expandtab = true
opt.tabstop = 4
opt.shiftwidth = 4
opt.softtabstop = 4
opt.shiftround = true

-- 搜索
opt.ignorecase = true
opt.smartcase = true
opt.incsearch = true
opt.hlsearch = true

-- 编辑
opt.clipboard = "unnamedplus" -- Wayland 下依赖 wl-clipboard（你已安装）
opt.updatetime = 250
opt.timeoutlen = 300
opt.splitright = true
opt.splitbelow = true
opt.undofile = true
opt.undolevels = 10000
local undodir = vim.fn.stdpath("state") .. "/undo"
pcall(vim.fn.mkdir, undodir, "p")
opt.undodir = undodir

-- 3. 键位
local map = vim.keymap.set

map("n", "<leader>w", "<cmd>write<CR>", { desc = "保存" })
map("n", "<leader>l", "<cmd>Lazy<CR>", { desc = "插件管理" })
map("n", "<leader>bn", "<cmd>bnext<CR>", { desc = "下一个 buffer" })
map("n", "<leader>bp", "<cmd>bprevious<CR>", { desc = "上一个 buffer" })
map("n", "<leader>bd", "<cmd>bdelete<CR>", { desc = "关闭 buffer" })
map("n", "<Esc>", "<cmd>nohlsearch<CR>", { desc = "清除搜索高亮" })

map("n", "<C-h>", "<C-w>h", { desc = "左侧窗口" })
map("n", "<C-j>", "<C-w>j", { desc = "下方窗口" })
map("n", "<C-k>", "<C-w>k", { desc = "上方窗口" })
map("n", "<C-l>", "<C-w>l", { desc = "右侧窗口" })

map("v", "J", ":m '>+1<CR>gv=gv", { desc = "下移选中行" })
map("v", "K", ":m '<-2<CR>gv=gv", { desc = "上移选中行" })
map("t", "<Esc><Esc>", "<C-\\><C-n>", { desc = "退出终端模式" })

-- 4. 自动命令
-- 4.1 透明背景：换主题后仍然生效（原写法只在启动时设置一次）
local function transparent()
	vim.api.nvim_set_hl(0, "Normal", { bg = "none" })
	vim.api.nvim_set_hl(0, "NormalFloat", { bg = "none" })
	vim.api.nvim_set_hl(0, "SignColumn", { bg = "none" })
end
vim.api.nvim_create_autocmd("ColorScheme", { callback = transparent })
transparent()

-- 4.2 复制时短暂高亮
vim.api.nvim_create_autocmd("TextYankPost", {
	callback = function()
		vim.hl.on_yank()
	end,
})

-- 4.3 按文件类型调整缩进（Python 走全局的 4 空格）
vim.api.nvim_create_autocmd("FileType", {
	pattern = {
		"lua",
		"javascript",
		"typescript",
		"javascriptreact",
		"typescriptreact",
		"json",
		"yaml",
		"html",
		"css",
		"scss",
		"markdown",
	},
	callback = function()
		vim.opt_local.tabstop = 2
		vim.opt_local.shiftwidth = 2
		vim.opt_local.softtabstop = 2
	end,
})

vim.api.nvim_create_autocmd("FileType", {
	pattern = "python",
	callback = function()
		vim.opt_local.colorcolumn = "88" -- PEP 8 / ruff 默认 88 列，不需要可删
	end,
})

-- 4.4 诊断样式
vim.diagnostic.config({ virtual_text = { spacing = 2 }, severity_sort = true })

-- 5. 可选：LSP（装了对应程序就生效，没装就静默跳过）
--    Arch 上大致是：ruff / pyright / lua-language-server，包名用 pacman -Ss 确认
local function executable(name)
	return vim.fn.executable(name) == 1
end

if executable("pyright-langserver") then
	vim.lsp.config("pyright", {
		cmd = { "pyright-langserver", "--stdio" },
		filetypes = { "python" },
		root_markers = { "pyproject.toml", "setup.py", "setup.cfg", "requirements.txt", ".git" },
	})
	vim.lsp.enable("pyright")
end

if executable("ruff") then
	vim.lsp.config("ruff", {
		cmd = { "ruff", "server" },
		filetypes = { "python" },
		root_markers = { "pyproject.toml", "ruff.toml", ".git" },
	})
	vim.lsp.enable("ruff")
end

if executable("lua-language-server") then
	vim.lsp.config("lua_ls", {
		cmd = { "lua-language-server" },
		filetypes = { "lua" },
		root_markers = { ".luarc.json", ".luarc.jsonc", ".git" },
		settings = {
			Lua = {
				-- 按 Neovim 的 LuaJIT 方言检查，而不是标准 Lua
				runtime = { version = "LuaJIT" },
				-- 关键 1：把 vim 声明为合法全局
				diagnostics = { globals = { "vim" }, unusedLocal = "Hint" },
				workspace = {
					-- 关键 2：把 Neovim 自带的 vim.* 类型注解喂给它
					library = { vim.env.VIMRUNTIME },
					checkThirdParty = false,
				},
				telemetry = { enable = false },
			},
		},
	})
	vim.lsp.enable("lua_ls")
end

-- 0.11+ 已自带 K / grn / gra / grr / gri / gO 键位，这里只启用补全菜单
vim.api.nvim_create_autocmd("LspAttach", {
	callback = function(args)
		local client = vim.lsp.get_client_by_id(args.data.client_id)
		if client and client:supports_method("textDocument/completion") then
			vim.lsp.completion.enable(true, client.id, args.buf, { autotrigger = true })
		end
	end,
})

-- 6. 插件
require("lazy").setup({
	spec = {
		{
			"folke/which-key.nvim",
			event = "VeryLazy",
			opts = {},
			keys = {
				{
					"<leader>?",
					function()
						require("which-key").show({ global = false })
					end,
					desc = "Buffer Local Keymaps (which-key)",
				},
			},
		},
		{
			"stevearc/conform.nvim",
			event = { "BufWritePre" },
			cmd = { "ConformInfo" },
			opts = {
				formatters_by_ft = {
					python = { "ruff_format" }, -- 需要 ruff
					lua = { "stylua" }, -- 需要 stylua
				},
				format_on_save = { timeout_ms = 500, lsp_format = "fallback" },
			},
		},
		{ "mg979/vim-visual-multi", event = "VeryLazy" },
		-- 可选主题（透明背景已由上面的 ColorScheme autocmd 处理）
		-- {
		-- 	"folke/tokyonight.nvim",
		-- 	priority = 1000,
		-- 	opts = { transparent = true },
		-- 	config = function(_, o)
		-- 		require("tokyonight").setup(o)
		-- 		vim.cmd.colorscheme("tokyonight")
		-- 	end,
		-- },
	},
	install = { colorscheme = { "habamax" } },
	checker = { enabled = true, notify = false },
})
