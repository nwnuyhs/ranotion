# ranotion

[English](README.md) | **中文**

**用 [Rattle](https://github.com/anthropics/rattle) 编写后端的简易版 Notion**——Rattle 是 Anthropic 推出的依赖类型、类 Rust 语言，目标是可验证的正确性、快速编译和高性能二进制。

🔗 在线演示：https://ranotion.blog.do

![ranotion](https://img.shields.io/badge/backend-Rattle-191919) ![license](https://img.shields.io/badge/license-Apache--2.0-blue)

## 功能

- **块编辑器**：文本、一二三级标题、待办、无序/有序列表、折叠列表、引用、标注、代码块、分割线、子页面链接
- **斜杠命令**：输入 `/`（中文输入法下 `、` 也可以）打开块菜单，支持中文、英文、拼音筛选
- **Markdown 快捷键**：`#` / `##` / `###`、`-`、`1.`、`[]`、`>`、`!`、```` ``` ````、`---`（全角符号也能识别）
- **行内格式**：选中文字弹出浮动工具栏——粗体、斜体、下划线、删除线、行内代码、链接；也支持 `Ctrl+B/I/U/E`
- **页面树**：多级嵌套页面，拖动调整层级，收藏、复制、重命名
- **拖动排序**：拖动块左侧的 ⋮⋮ 调整顺序，点击它可以转换类型、复制、删除
- **页面装饰**：Emoji 图标、封面、全宽模式
- **搜索**：`Ctrl+K` 全文搜索标题和正文
- **回收站**：删除的页面可以恢复或彻底删除
- **导出 Markdown**：任意页面一键导出为 `.md`
- **深色模式**、手机端适配、自动保存（服务器 + 本地缓存，断网也能继续写）
- **同步链接**：在别的设备打开同一个工作区

## 架构

```
public/            前端：原生 HTML/CSS/JS，无需构建
src/main.rs        后端：Rattle（Rust 方言），HTTP 服务器 + 文档存储
```

后端是一个零依赖的 HTTP/1.1 服务器，只使用 Rattle 标准库已支持的部分（`std::net`、`std::fs`、`std::thread`）：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/ws/<ws>` | 列出工作区的文档 |
| GET / PUT / DELETE | `/api/ws/<ws>/<key>` | 读取 / 保存 / 删除一个文档（JSON） |
| GET | `/api/health` | 健康检查 |

每个工作区是一个目录，每个页面是一个 JSON 文件，写入时先写临时文件再原子重命名。

## 编译

### 用 Rattle 编译

**演示站的二进制就是用 Rattle 编译的。** Rattle 会把 `.rs` 文件作为它的 Rust 方言来编译。获取编译器最快的方法是用预编译工具链，不用花 4–6 小时自举（需要 x86-64 Linux + AVX2）：

```sh
curl -fsSL https://raw.githubusercontent.com/mikamika06/rattleup/main/install.sh | sh
export PATH="$HOME/.rattle/bin:$PATH"
./scripts/build-rattle.sh        # rattle-run --build-only --release，输出静态 ./ranotion（约 330 KB）
```

演示站用的是 [rattleup](https://github.com/mikamika06/rattleup) 基于 anthropics/rattle `3237c1496` 编好的版本。它的 `bin/rattle` 的 SHA-256 是 `f33002fbf311d44a0c1d4df229dbcbed5bdb06e401a992fb12f615fdc35747e0`，与多位开发者在 [anthropics/rattle#13](https://github.com/anthropics/rattle/issues/13) 中各自从源码自举得到的结果完全一致（Rattle 的自举是可复现的）。这次编译跳过了证明（`rattle-run` 默认 `--unproved`），所以 Rattle 不对这个二进制做任何证明保证。

如果你自己自举了编译器：`RATTLE=/path/to/rattle/rattle ./scripts/build-rattle.sh`，或者用 Bazel：`bazel build //:ranotion`。

### 用 rustc 编译

源码同时兼容稳定版 Rust：

```sh
./scripts/build-demo.sh          # 用 Docker rust:alpine 编译，输出静态 ./ranotion
# 或者：cargo build --release
```

## 运行

```sh
PORT=18790 DATA_DIR=./data PUBLIC_DIR=./public ./ranotion
```

| 变量 | 默认值 | 说明 |
|---|---|---|
| `HOST` | `0.0.0.0` | 监听地址 |
| `PORT` | `18790` | 端口 |
| `DATA_DIR` | `data` | 数据目录 |
| `PUBLIC_DIR` | `public` | 静态文件目录 |

systemd 部署见 `deploy/ranotion.service`。需要 HTTPS 时，在前面用 Nginx/Caddy 做反向代理。

> ranotion 面向个人使用：拿到某个工作区同步链接的人都能查看和编辑，请不要存放敏感信息。

## Rattle 版项目有哪些？

用 [Rattle](https://github.com/anthropics/rattle) 语言开发的公开项目（完整列表见 [ranotion.blog.do/rattle-projects](https://ranotion.blog.do/rattle-projects)）：

- **ranotion**——Rattle 版 Notion（本项目）
- [exprc](https://github.com/anthropics/rattle/tree/main/rattle/examples/exprc)——经过验证的编译器（官方示例）
- [zlib](https://github.com/anthropics/rattle/tree/main/rattle/examples/zlib)——经过验证的 zlib 解压（官方示例）
- [ray_tracer](https://github.com/anthropics/rattle/tree/main/rattle/examples/ray_tracer)——经过验证的光线追踪器（官方示例）

用 Rattle 做了项目？欢迎提 Issue 收录。

想学 Rattle？看 [Rattle 中文教程](https://www.kehan.cc/8019.html)：从安装、第一个程序到合约和证明。

## 许可证

Apache-2.0
