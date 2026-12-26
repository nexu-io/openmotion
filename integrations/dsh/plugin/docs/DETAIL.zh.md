# DeepSeek Harness 版 OpenMotion

OpenMotion 把本地视频工作区搬进 DSH：在 Agent 对话旁边浏览项目、模板、Brand Kit 和素材，并在 Studio 里编辑。

## 它提供什么

- 一个工作区面板，查看 OpenMotion 的项目、模板和素材。
- **管理项目**：搜索、多选、移入回收站、恢复、永久删除、重命名和复制本地项目。
- 右侧的 Studio，与 Agent 对话并排显示。
- 以 `mcp__openmotion__*` 形式提供给 Agent 的 OpenMotion 工具。
- 宿主支持 action cards 时，提供模板推荐卡片。

## 安装

1. 准备一份已构建的 OpenMotion 源码目录：在其根目录执行 `npm ci`、`npm ci --prefix integrations/dsh` 和 `npm run build:studio`。
2. 在该目录中把本包装进 profile：

   ```sh
   node integrations/dsh/install.ts --profile <profile> --data-dir /绝对路径/workspace/data
   ```

   安装器会把本包装成 profile 的 `openmotion-dsh` 组合包并选中，同时把源码目录和工作区写成 `openmotion-workspace` 行的 id 覆盖配置。
3. 如果浏览器没有加载新插件，刷新一次 DSH 页面。

## 配置在哪里

`root`、`dataDirectory` 以及可选的 `node`、`templateSource` 都写在 profile 的 `cordis.patch.yml` 中 `openmotion-workspace` 那一行的覆盖配置里。源码目录和工作区因机器而异，不会打进包里。

## 排查

- `GET /openmotion-dsh/status` 会返回工作区地址、源码目录、数据目录和已注册的工具。
- 激活失败时，查看 DSH 日志里的源码路径和 Node 可执行文件；找不到宿主适配器时执行 `npm ci --prefix integrations/dsh`。
