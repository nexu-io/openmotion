# 内置本地 Agent 侧边栏二开实施方案（阶段一：形态 A + 形态 B 演进预留）

- **日期**：2026-12-04
- **目标**：在 OpenMotion Studio 编辑器右侧内嵌一个 Agent 对话侧边栏，直接桥接宿主机已安装并登录的本地 Agent CLI（首批支持 **Claude Code** 与 **Codex CLI**），由本地 Agent 通过现有 `/mcp` 接口驱动项目创建、导演/分镜规划、模板改编、HTML/GSAP 剪辑与素材调用，编辑结果通过现有 SSE 实时同步到预览画布与时间线。
- **阶段策略**：
  - **阶段一（本次实施 · 形态 A）**：自由对话 + 创作模式快捷切换（自动挂载官方 `openmotion-director` / `openmotion-production` / `openmotion-template-to-video` 工作流）+ 流式回复与工具调用进度展示 + 停止/重试/多轮上下文续接。
  - **阶段二（后续演进 · 形态 B）**：复用本次抽象的事件协议与会话模型，升级为显式 5 阶段导演进度条与结构化分镜/风格帧确认卡片（Human-in-the-loop）。

---

## 1. 整体架构与数据流

```mermaid
flowchart LR
  subgraph Studio["Studio 编辑器 (Dockview 右侧面板: agent)"]
    UI["AgentSidebarPanel (React + Open Design UI)"]
    Store["agentPanelStore (Zustand)"]
    EditorCtx["编辑器只读上下文: projectId / currentTime / selectedElementIds"]
  end

  subgraph API["OpenMotion API 进程 (LOCAL_AGENT_BRIDGE_ENABLED=true)"]
    Route["src/routes/local-agent.ts (/motion-api/local-agent/*)"]
    Service["LocalAgentRunnerService (任务管理 / 会话持久化 / 取消)"]
    Adapters["LocalAgentAdapter: ClaudeCliAdapter / CodexCliAdapter"]
    MCP["现有 /mcp Streamable HTTP 端点"]
    SSE["现有 RedisEventBus -> /api/events"]
  end

  subgraph Host["宿主机本地 CLI (复用本机已登录态与额度)"]
    Claude["claude -p --output-format stream-json --mcp-config ..."]
    Codex["codex exec --json -c mcp_servers.openmotion..."]
  end

  subgraph DB["现有持久化层"]
    PG["PostgreSQL: sessions / session_messages + local_agent_threads"]
  end

  EditorCtx --> UI
  UI <--> Store
  UI -- "POST /motion-api/local-agent/turns (SSE 流)" --> Route
  Route --> Service
  Service --> PG
  Service --> Adapters
  Adapters -- "spawn 子进程 (无 shell)" --> Claude
  Adapters -- "spawn 子进程 (无 shell)" --> Codex
  Claude -- "HTTP + Bearer Token" --> MCP
  Codex -- "HTTP + Bearer Token" --> MCP
  MCP -- "commitFiles / editProject" --> SSE
  SSE -- "实时刷新预览与时间线" --> Studio
```

### 关键架构决策

1. **零全局配置污染（临时 MCP 注入）**：
   - 不改用户的 `~/.claude.json` 或 `~/.codex/config.toml`。
   - 每次拉起 CLI 子进程时，通过命令行参数动态注入当前本地后端的 `http://127.0.0.1:<PORT>/mcp` 与鉴权 Token（`dev` 模式自动使用 `DEV_PAT`，`oidc` 模式签发短生命周期内存/作用域令牌）。
2. **复用本机登录态与订阅额度**：
   - 产品内**不存、不要求输入第三方 LLM API Key**。
   - 用户只需在侧边栏顶部下拉框选择已安装的本地 Agent（`Claude Code` / `Codex`）与可选模型别名/思考深度；若检测到未安装或未登录，给出明确提示与登录命令引导。
3. **默认关闭、严守云端无盘边界**：
   - 新增开关环境变量 `LOCAL_AGENT_BRIDGE_ENABLED`（默认 `false`），在 `NODE_ENV=production` 下强制禁用（除非未来显式支持独立本地守护进程），避免破坏 OpenMotion 多租户无盘容器的安全基线。
4. **最小权限执行边界**：
   - **Claude Code**：通过 `--strict-mcp-config` + `--allowedTools "mcp__openmotion__*"` 仅自动放行 OpenMotion MCP 工具，禁止未经授权写宿主机文件或执行任意 Shell。
   - **Codex CLI**：通过 `--sandbox read-only` 限制本地文件只读，所有项目改动统一走 OpenMotion MCP 写入。
   - 所有子进程使用 `child_process.spawn(bin, args, { shell: false })`，杜绝命令注入，支持 `AbortController` 立即 `SIGTERM`/`SIGKILL` 中止。

---

## 2. 统一协议设计（为形态 B 预留演进槽位）

### 2.1 共享契约（`shared/local-agent-chat.ts`）

定义前后端共享的最小稳定类型，所有本地 CLI 的异构输出在服务端统一归一化为 `AgentStreamEvent`：

```ts
export type LocalAgentProviderId = 'claude' | 'codex'; // 阶段二可扩展 'acp' 覆盖 gemini/agy/opencode 等

export type AgentWorkflowMode =
  | 'auto'        // 自动按意图路由（复用 /mcp initialize.instructions）
  | 'director'    // 原创导演与分镜（引导读取 openmotion://workflow/director/start）
  | 'edit'        // 当前项目精细修改（引导读取 openmotion://workflow/production/edit）
  | 'template';   // 模板选型与改编（引导读取 openmotion://workflow/template/start）

export type AgentStreamEvent =
  | { type: 'run_started'; runId: string; sessionId: string; provider: LocalAgentProviderId; cliSessionId?: string }
  | { type: 'text_delta'; runId: string; delta: string }
  | { type: 'thinking_delta'; runId: string; delta: string }
  | { type: 'tool_call'; runId: string; callId: string; name: string; inputPreview?: string }
  | { type: 'tool_result'; runId: string; callId: string; name: string; ok: boolean; summary?: string }
  // ↓ 以下两个事件类型在形态 A 仅保留类型定义，形态 B 用于驱动阶段条与结构化分镜/风格帧卡片
  | { type: 'stage_update'; runId: string; stage: string; status: 'active' | 'awaiting_confirm' | 'done' }
  | { type: 'artifact_card'; runId: string; kind: 'brief' | 'storyboard' | 'style_frame' | 'review'; payload: Record<string, unknown> }
  | { type: 'run_completed'; runId: string; cliSessionId?: string; messageId: string; text: string }
  | { type: 'run_failed'; runId: string; code: string; error: string }
  | { type: 'run_aborted'; runId: string };
```

### 2.2 编辑器上下文与官方工作流注入

每次用户发送消息时，后端自动拼装轻量上下文前缀（仅在首轮或状态变化时注入，避免冗余 token）：
- **当前绑定项目**：`projectId`、项目标题、当前画布分辨率/时长；
- **编辑器即时焦点**（由前端只读透传）：当前播放头时间 `currentTime`、选中的图层/元素 `selectedElementIds`、当前激活的合成路径 `compositionPath`；
- **工作流模式指令**：
  - `auto`：遵循 `/mcp` 默认指令路由；
  - `director`：明确指示优先读取 `openmotion://workflow/director/start` 与 `openmotion://workflow/director/actions`，按「创作判断 → 动作脚本/分镜 → 样片验证 → 实现 → 审片」推进；
  - `edit`：明确指示优先用 `openmotion_get_project` + `openmotion_edit_project` 围绕当前 `projectId`（及当前选中元素/时间点）局部修改；
  - `template`：明确指示优先调用 `openmotion_list_templates` / `openmotion_get_template` 推荐并改编模板。

---

## 3. CLI 适配层细节（首批支持 Claude Code & Codex）

| 维度 | `ClaudeCliAdapter`（实测 `claude 2.1.303`） | `CodexCliAdapter`（实测 `codex 0.153.3`） |
| --- | --- | --- |
| **可用性检测** | 检测 `claude --version`，解析已安装状态与版本 | 检测 `codex --version`，解析已安装状态与版本 |
| **首轮调用命令** | `claude -p --output-format stream-json --verbose --include-partial-messages --strict-mcp-config --mcp-config <tempJsonPath> --allowedTools "mcp__openmotion__*" [--model <m>] [--effort <e>]`（prompt 走 `stdin`） | `codex exec --json --skip-git-repo-check --sandbox read-only -c 'mcp_servers.openmotion.url="..."' -c 'mcp_servers.openmotion.http_headers={...}' [-m <m>] -`（prompt 走 `stdin`） |
| **多轮续接** | `--resume <cliSessionId>`（从首轮 `system` 事件提取 `session_id`） | `codex exec resume <threadId> --json --skip-git-repo-check ... -`（从首轮 `thread.started` 提取 `thread_id`） |
| **流式解析** | 按行解析 NDJSON：`stream_event` (`content_block_delta` / `tool_use`)、`assistant`、`user` (tool_result)、`result` | 按行解析 JSONL：`thread.started`、`item.started` / `item.updated` / `item.completed`（`agent_message` / `reasoning` / `mcp_tool_call`）、`turn.completed` / `turn.failed` |
| **工作目录隔离** | 空临时工作目录（`/tmp/om-agent-cwd/<projectId>`），强制所有读写经 MCP 走 CAS，防止误改源码仓库 | 同左 |
| **临时文件清理** | 临时 `--mcp-config` JSON（权限 `0600`）在进程退出 `finally` 中立即删除 | 纯参数传递（或临时 config 清理），无残留凭据 |

> **演进提示**：阶段二扩展 Gemini CLI / Antigravity (`agy`) / OpenCode 时，只需再加一个 `AcpCliAdapter`，复用 `shared/local-agents.ts` 中已有的 `acpArgs` 定义即可。

---

## 4. 后端改造清单（`src/`）

1. **环境配置（[src/infra/config.ts](file:///Users/zhengqun/Code/ai/openmotion/src/infra/config.ts)）**
   - 增加 `LOCAL_AGENT_BRIDGE_ENABLED: booleanEnv.default(false)` 与可选 `LOCAL_AGENT_DEFAULT_PROVIDER`（`claude` \| `codex`）、`LOCAL_AGENT_TURN_TIMEOUT_MS`（默认 `600_000`）。
   - 安全护栏：`NODE_ENV === 'production' && LOCAL_AGENT_BRIDGE_ENABLED` 启动报错或强制忽略。
2. **CLI 适配层与运行服务（新增 `src/services/local-agent/`）**
   - `types.ts`：`LocalAgentAdapter` 接口与运行态类型。
   - `claude-adapter.ts`：`ClaudeCliAdapter`（临时 MCP 配置生成/清理、NDJSON 流解析、取消处理）。
   - `codex-adapter.ts`：`CodexCliAdapter`（JSONL 流解析、`resume` 续接、取消处理）。
   - `runner-service.ts`：`LocalAgentRunnerService`：
     - 管理每项目串行互斥锁（同一 `projectId` 同一时刻仅允许 1 个活跃运行，避免并发写冲突）；
     - 复用现有 `WorkspaceService` 将用户消息与最终助手回复写入 PG `sessions` / `session_messages`；
     - 在内存中维护活跃 `AbortController` 映射，并将 `(sessionId, provider) -> cliSessionId` 持久化在项目 `projects.source_meta.localAgentThreads`（阶段一零 DB 迁移，无需改动 Drizzle schema，降低侵入面！）。
3. **HTTP / SSE 路由（新增 `src/routes/local-agent.ts`，挂载于 [src/entrypoints/api.ts](file:///Users/zhengqun/Code/ai/openmotion/src/entrypoints/api.ts)）**
   - `GET /motion-api/local-agent/status`：返回功能是否开启、本机已检测到的 Agent 列表（版本、可用性）与默认选择。
   - `GET /motion-api/local-agent/projects/:projectId/history`：读取当前项目关联 Session 的对话历史与 `cliSessionId` 状态。
   - `POST /motion-api/local-agent/projects/:projectId/turns`：接收 `{ provider, model?, mode, prompt, editorContext? }`，以 **`text/event-stream`（SSE）** 持续推送 `AgentStreamEvent`；客户端断连自动触发安全清理，支持主动取消。
   - `POST /motion-api/local-agent/runs/:runId/abort`：立即中止进行中的 CLI 子进程。
   - `DELETE /motion-api/local-agent/projects/:projectId/thread`：清空本地 CLI 会话绑定（重开新上下文，不影响项目工程与历史版本）。
4. **Vite 开发代理兼容性**
   - [studio/vite.dev.config.ts](file:///Users/zhengqun/Code/ai/openmotion/studio/vite.dev.config.ts#L45) 已代理 `^/(?:api|motion-api|design-api)/` 至后端 `4173`，无需新增代理前缀；只需确认响应头设置 `Cache-Control: no-cache`、`X-Accel-Buffering: no` 保证 SSE 零缓冲直出。

---

## 5. 前端改造清单（`studio/src/`）

严格遵守 `AGENTS.md` 规范：**使用 `packages/open-design-ui` 控件 + `packages/design-system` 语义 Token（明暗双主题、实心不透明背景、无 `backdrop-filter`）+ `useToast` 反馈 + 保持 `WorkspaceFrame.tsx` 壳层隔离**。

1. **Dockview 面板注册**
   - [studio/src/components/dock/panelRegistry.ts](file:///Users/zhengqun/Code/ai/openmotion/studio/src/components/dock/panelRegistry.ts)：
     - 在 `PANEL_IDS`、`MVP_PANEL_IDS` 与 `PANEL_DEFINITIONS` 中注册 `"agent"`：
       ```ts
       agent: {
         title: "Agent",
         zone: "right",
         reopen: { near: "design", direction: "within" },
         keepMounted: "after-first-show",
       }
       ```
   - [studio/src/components/dock/dockLayout.ts](file:///Users/zhengqun/Code/ai/openmotion/studio/src/components/dock/dockLayout.ts#L14)：将 `"agent"` 加入 `DEFAULT_RIGHT`（放首位或紧邻 `design`，便于打开编辑器一眼可见）。
   - [studio/src/App.tsx](file:///Users/zhengqun/Code/ai/openmotion/studio/src/App.tsx)：在 `panels` 映射中挂载 `<AgentSidebarPanel />`，传入 `projectId`、当前时间线上下文（`currentTime`、`selectedElementIds`、`compositionPath`）以及外部刷新回调（双保险，配合已有 SSE）。
2. **侧边栏状态与 API 客户端（新增 `studio/src/components/agent/`）**
   - `localAgentClient.ts`：封装 `status`、`history`、`fetch` SSE 流解析、`abort`、`resetThread`。
   - `agentPanelStore.ts`（Zustand）：按 `projectId` 隔离存储消息列表、当前流式块、工具调用时间线、选中的 `provider` / `mode` / `model` 与运行状态（切换面板或切换项目不丢流状态）。
   - `AgentSidebarPanel.tsx` + `AgentSidebarPanel.css`：
     - **顶栏**：本地 Agent 选择器（Claude Code / Codex + 状态点）+ 新建对话按钮 + 轻量模式切换（自动 / 导演原创 / 改当前片 / 模板改编）。
     - **消息区**：
       - 用户消息气泡；
       - 助手消息（Markdown 渲染 + 流式打字光标）；
       - 可折叠「工具调用步骤条」（显示 `openmotion_get_project` / `openmotion_edit_project` / `openmotion_list_templates` 等调用状态、耗时与结果摘要，并支持折叠思考过程）；
       - 未启用桥接或未检测到本地 CLI 时的平滑空态引导。
     - **输入区**：自然语言输入框（`Enter` 发送、`Shift+Enter` 换行）、可选附带「当前选中图层/时间点」上下文标签、发送 / 停止（`Abort`）按钮（统一使用 `open-design-ui/button` 与 `open-design-ui/icon-button`）。
     - **快捷起步提示词（空会话时）**：例如「帮我策划一个 15 秒产品发布短片（导演模式）」「从模板库挑一个适合科技产品的模板」「帮我优化当前项目的开场标题动效」。

---

## 6. 形态 A → 形态 B 平滑演进路径

本次设计不在阶段一过度实现形态 B，但通过以下三个边界保证阶段二**零重构增量演进**：

1. **事件协议向上兼容**：`AgentStreamEvent` 已预留 `stage_update` 与 `artifact_card`，阶段二只需让导演编排器输出结构化块，前端在消息流中按 `kind` 渲染「分镜表卡片 / 风格帧对比卡片 / 一键确认推进按钮」。
2. **模式路由无缝升级**：阶段一的 `mode: 'director'` 已直连 `openmotion://workflow/director/start`；阶段二只需把 5 个导演阶段从隐式 Prompt 升级为侧边栏顶部可点击的阶段进度条，并把每个阶段的 `Motion.md` / 动作脚本存入项目文件或 `projects.source_meta`。
3. **底层 Runner 可插拔**：`LocalAgentAdapter` 接口与 UI 完全解耦；未来无论是补 `AcpCliAdapter` 支持 Gemini/Antigravity/OpenCode，还是接入云端 LLM API 直跑 `McpToolDispatcher`，前端侧边栏代码均无需改动。

---

## 7. 验证与验收计划

1. **自动化单元测试（新增 `tests/cloud/local-agent.test.ts`）**：
   - `ClaudeCliAdapter` NDJSON 流解析（text delta、tool_use/tool_result、`session_id` 提取、错误与中止）；
   - `CodexCliAdapter` JSONL 流解析（`thread_id` 提取、MCP 工具调用事件、`resume` 参数构造）；
   - 安全边界验证：未开启 `LOCAL_AGENT_BRIDGE_ENABLED` 时返回 `404/403`、`NODE_ENV=production` 拒绝开启、单项目并发互斥保护。
2. **仓库门禁检查**：
   - `npm run check`（含路由与壳层边界检查）
   - `npm run design:check`（验证无新增原生 `<button>`、Token 合规）
   - `npm run typecheck:backend`、`npm run typecheck:studio`、`npm run build:studio`
   - `npm run test:studio`（含 `Dock.test.tsx` 面板注册测试更新）
3. **本地端到端实测（你的本机环境）**：
   - 以 `LOCAL_AGENT_BRIDGE_ENABLED=true` 启动 `4173` 后端 + `5173` Studio HMR；
   - 在编辑器右侧打开 **Agent** 面板，分别用本机 `claude` 与 `codex` 发送修改指令（例如修改示例项目开场标题或查询模板）；
   - 验证：流式文本与 MCP 工具调用实时显示 → 项目保存新版本 → 中间预览画布与底部时间线自动刷新 → 多轮追问复用同一会话上下文 → 点击停止按钮能立即终止子进程。
