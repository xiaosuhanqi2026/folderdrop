# Folderdrop

一个纯静态网页：把整个文件夹拖进浏览器，直接以 **一次 commit** 提交到 GitHub 仓库，目录结构原样保留。

没有服务器、没有数据库，所有请求从浏览器直连 `api.github.com`，用你自己的 Token 授权，部署在 GitHub Pages 上就能给别人用。

**线上地址**：https://xiaosuhanqi2026.github.io/folderdrop/

## 功能

- **文件夹直传**：拖拽文件夹到窗口任意位置，或用「＋ 添加 → 选择整个文件夹」（`webkitdirectory`），自动递归读取所有子目录
- **保留目录结构**：`照片/2026/01.jpg` 在仓库里还是 `照片/2026/01.jpg`
- **单次提交**：一次上传只在仓库里产生一个 commit，不会刷出几十条提交记录
- **文件管理界面**：侧栏按类型/状态筛选，搜索、排序、卡片与列表两种视图，图片自动出缩略图
- **预览与下载**：图片、文本、PDF、音视频可在页面里直接预览，也能下载到本地再决定要不要提交
- **多选**：框选后批量移除，或只提交选中的那部分
- **提交队列**：右下角实时显示每个文件的状态与失败原因
- **主题与记忆**：5 套主题色，仓库、分支、前缀、视图、Token 都存在 `localStorage`，Token 可选记住

## 快速开始

1. 打开 Pages 站点，点右上角「设置」
2. 填入仓库 `owner/repo`、分支（默认 `main`）、可选的目标目录
3. 填入 GitHub Token（见下），「验证连接」看到「可写」就配置好了
4. 拖入文件夹 →「提交到 GitHub」
5. 提交完成后侧栏会显示最近一次 commit 的短哈希，点进去就能在 GitHub 上看到

## 关于 Token

推荐用 **Fine-grained token**，权限最小：

1. 打开 https://github.com/settings/personal-access-tokens/new
2. Repository access 选 **Only select repositories**，只勾选要接收文件的那个仓库
3. Permissions → Repository permissions → **Contents: Read and write**
4. 生成后复制 `github_pat_…`

经典 Token（https://github.com/settings/tokens）也可以，勾 `repo` 权限。

Token 只存在浏览器本地，页面请求直连 GitHub，不经过任何第三方服务器。**不要把这个站点部署成"任何人都能往你仓库写文件"的公共页面** —— 别人拿到 Token 就能改你的仓库。

## 本地预览

```bash
# 任选其一
python -m http.server 8000
npx serve .
```

然后打开 http://localhost:8000 。直接用 `file://` 打开时，`webkitdirectory` 和 API 请求可能受限，建议起个本地服务。

## 部署到 GitHub Pages

```bash
git init
git add .
git commit -m "feat: folderdrop 文件夹上传站"
git branch -M main
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git push -u origin main
```

然后在仓库 **Settings → Pages** 里，Source 选 `Deploy from a branch`，分支选 `main`、目录 `/ (root)`，保存。等一两分钟访问 `https://<用户名>.github.io/<仓库名>/`。

站点本身也可以作为接收文件的仓库 —— 页面打开时会自动把 `owner/repo` 填成当前站点对应的仓库，上传的文件就直接进这个仓库了。

## 文件结构

```
index.html        页面结构
assets/style.css  样式
assets/app.js     文件夹递归读取 + GitHub Git Data API 提交
```

## 限制

- 单文件上限 100 MB（GitHub blobs API 限制）
- 仓库建议控制在 1 GB 以内、单文件 50 MB 以内（GitHub 对仓库体积的软限制）
- 每次提交的文件数过多时，提交本身会变慢，建议单次不超过 1000 个

## 实现要点

上传走 Git Data API，四步合成一个 commit：

1. `POST /git/blobs` —— 每个文件生成一个 blob（base64）
2. `POST /git/trees` —— 带上 `base_tree`，只增改本次涉及的路径
3. `POST /git/commits` —— 指定 parent，生成新提交
4. `PATCH /git/refs/heads/<branch>` —— 移动分支指针

相比逐个文件调 Contents API，这样既省请求，也不会让提交历史被切碎。

MIT License.