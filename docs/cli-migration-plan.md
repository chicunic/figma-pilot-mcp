# Figma Pilot CLI 迁移计划

默认通过 CLI + Skill 接入本地 agent，让常用的 Figma Design 查询和编辑尽量在一次 CLI 调用内完成。
Skill 指导 agent 选择工作流，CLI 负责校验参数、确定目标、执行操作和裁剪结果。
继续使用 TypeScript + Bun 和现有的 Figma Desktop 插件，通过本地 WebSocket relay 调用 Plugin API。

## 现状与目标架构

当前 checkout 已支持 `figma-pilot selection` 和 `figma-pilot batch --file <path|->`。
这两个命令可以在 relay 的 `ws` 模式下运行，其中 `batch` 和现有 `pilot_batch` 已共享执行逻辑。
目前多数工具的参数校验和转换还在 MCP 注册层，CLI 的 `batch` 只校验外层结构。

```text
本地 agent + Skill ─┐
Shell script ──────┴→ figma-pilot CLI ─┐
MCP client ─────────→ MCP adapter ─────┴→ 命令层 → WebSocket relay → Figma 插件 → Plugin API
```

把校验、默认值、参数转换和命令执行逐步迁到 `src/commands/`。
每个迁移的命令都用同一份 schema 定义输入，CLI 负责解析 flags 和文件，MCP adapter 负责登记工具和包装协议响应。
迁移期间保留现有 MCP 入口和已公开的返回格式，供依赖 MCP 工具发现和调用的客户端继续使用。
CLI + Skill 路径要求 agent 能运行本机 CLI，并能访问 Figma 插件所连的 relay。
等 CLI 覆盖目标工作流并通过真实 Figma 验证后，再根据客户端的实际使用情况决定是否继续维护 MCP adapter。

参考 [现有 CLI 用法](../README.md#cli-usage)、[CLI 实现](../src/cli/canvas.ts)、[共享批处理](../src/commands/batch.ts)和 [MCP 工具注册](../src/tools/registry.ts)。

## Agent 接入与 Code Connect 参考

Code Connect 2.1.0 移除了交互式配置向导，并推荐用 `figma-code-connect` Skill 指导 agent 生成组件映射模板。
官方 Skill 通过 Figma MCP 获取组件信息并指导 agent 生成 `.figma.ts`，CLI 则提供解析、预览和发布命令。
Pilot 借鉴这种分工，由自己的 CLI 通过本地 WebSocket 读取和编辑画布。
未来如果需要把 Figma 组件映射到代码，再单独评估接入 `@figma/code-connect`。
[Code Connect 2.1.0 发布说明](https://github.com/figma/code-connect/releases/tag/v2.1.0) · [官方 Skill](https://github.com/figma/mcp-server-guide/blob/main/skills/figma-code-connect/SKILL.md) · [CLI 命令参考](https://developers.figma.com/docs/code-connect/cli-reference/)

- 提供一个简短的 `figma-pilot` Skill，先用 `.agents/skills/figma-pilot/SKILL.md` 在仓库内试用，再随 CLI 版本分发。正文覆盖连接、选命令、分配大型设计任务和处理结果。
- Agent 使用插件显示的频道或已有的 `FIGMA_PILOT_CHANNEL`，在能够访问该 relay 的本地终端中运行 CLI。连接失败时，先核对频道、relay 和插件状态。
- 默认选择能在一次调用内完成任务的专用命令。参数按需查子命令的 `--help`，复杂输入查对应 schema，避免在 Skill 里维护另一份命令手册。
- 节点树和有依赖的操作可以保存为 `tree.json` 或 `changes.json`，方便先检查内容，再交给 CLI 执行或复跑。单次选区编辑直接用对应子命令。
- Skill 按 CLI 的结构化结果处理失败。同一文件的写入按顺序发起，部分失败时根据结果区分成功项和失败项，写入超时且结果未知时先读回画布再决定是否重试。

## 命令与输入

常用操作用短命令和有明确类型的 flags，复杂结构用严格 JSON 文件或 stdin。
以下示例中 `selection` 和 `batch` 已存在，其他命令及参数是拟议接口。

```bash
figma-pilot selection
figma-pilot find --type FRAME --name 'Card*' --limit 20
figma-pilot get --id 1:23 --fields id,name,width,height
figma-pilot set corners --selection --radius 8 --dry-run
figma-pilot set corners --id 1:23 --id 1:24 --radius 8
figma-pilot create tree --file tree.json
figma-pilot batch --file changes.json
```

- 用 `--channel` 或 `FIGMA_PILOT_CHANNEL` 明确选择插件频道，命令行参数优先。
- 支持多目标的写操作用重复的 `--id` 或 `--selection`，两者互斥，省略目标时报参数错误。
- 使用 `--selection` 时在命令开始阶段只读取一次选区，后续步骤使用捕获到的节点 ID。
- 先用 `--dry-run` 查看、再单独执行时，用预览返回的 ID 和同一个频道指定目标。
- `--file -` 从 stdin 接收与文件相同的 JSON，便于脚本传入节点树和多步操作。
- 顶层 `--help` 提供常用命令和下一步入口，子命令帮助给出参数、默认值和一两个可运行示例。
- 对 `batch` 和 `create tree` 提供按需查询的 JSON Schema，直接从运行时校验使用的 schema 生成。

## 输出与错误

- 画布命令的 `stdout` 只输出一个紧凑 JSON 对象，日志和无法生成结果时的诊断写到 `stderr`。
- `selection` 和 `find` 默认只返回节点 `id`、`name`、`type`，必要时用 `--fields` 指定更多属性。
- `find` 默认限制结果数量，超出上限时返回 `truncated: true`，让 agent 知道需要缩小搜索范围。
- 写操作默认返回更新数量和失败列表，全部成功时列表为空。
- 创建操作返回后续步骤会用到的节点 ID，按需返回更详细的结构。
- 返回可判断的错误码，消息补充节点、参数或失败原因，退出码 `0` 表示全部成功，非零表示失败或部分失败。
- 部分失败时保留已经完成的数量和失败节点的 ID，方便 agent 只重试失败项。
- 写命令超时后若无法判断是否生效，返回状态不确定的错误，避免自动重放可能已执行的创建操作。

拟议的批量写入结果示例。

```json
{"updated":2,"failed":[{"id":"1:24","code":"UNSUPPORTED_NODE_TYPE","message":"Text nodes do not support corner radius."}]}
```

先为圆角、重命名等能安全读取当前值的操作提供 `--dry-run`。
预览返回目标节点的 ID、名称、当前值、拟修改值和无法执行的原因，全程不写入画布。
实际执行时重新验证目标与参数，预览反映的是读取时的文档状态。

## 并发与 batch

独立读取允许并行发起，先在真实设计文件里测量收益，再决定是否默认并行执行一组查询。
依赖同一状态的读写按顺序执行，例如先改 Auto Layout，再读修改后的尺寸。
同一文件的写入默认串行，独立 CLI 进程之间的写入顺序由共享的插件命令入口保证，避免各进程只能约束自己的调用。
插件侧串行机制落地前，agent 应在上一条写命令返回后再向同一文件发出下一条。
保留现有请求 ID 关联机制，并验证同一频道只有一个可接受写入的插件实例。

同一种操作作用于多个目标时，优先用一个子命令，例如 `set corners --selection --radius 8`。
`batch` 用于把有依赖或需要复跑的异构步骤保存成一个文件，例如先创建 frame，再用 `$0.id` 指定标题的父节点。
单个 batch 内部按顺序执行，默认遇到错误停止，成功步骤保留，失败不会回滚。
现有 batch 也没有跨调用的隔离保证，迁移后继续按这一语义描述，直到插件侧明确提供整批调度。
为迁移到命令层的操作补上参数 schema，并保留已有插件命令名和参数格式。
批处理预检优先发现未知命令、可在执行前判断的无效参数和指向后续步骤的引用，依赖实际结果的参数在引用解析后、步骤执行前校验。

### 子 Agent 分工

图层树提供读取入口，组件实例、共享样式、变量和原型跳转可能连接不同分支。大型任务先由主 Agent 定位页面、Frame 或组件集，再将相互独立的读取和分析并行交给子 Agent。

- 每个子任务指定相同的插件频道、明确的根节点 ID 和要回答的问题。子 Agent 用 `children` 分页展开相关分支，用 `get --fields` 补查必要属性，用 `links` 查相关图层的直接依赖。回传结论、关键节点 ID、跨分支依赖和待查部分，遇到 `truncated` 或 `unresolved` 时标明检查范围。
- 多个分支依赖同一组件或变量时，可以指定一个子 Agent 统一调查。子 Agent 可以并行准备编辑建议或 batch 输入，主 Agent 汇总依赖并统一安排同一文件的写入顺序。
- 比较并行方案时，在同一文件上使用相同任务，核对关键节点和依赖是否找全，并记录耗时。客户端提供实际 token 用量时，分别记录主 Agent 的输入和所有 Agent 的总用量。

## 迁移顺序与验收

1. **建立一条完整链路。** 用 `set corners` 验证从 flags 到参数校验、选区解析、预览、实际写入和精简输出的整个流程，并复用现有节点读取与圆角处理逻辑。
2. **补齐常用命令。** 按 `selection`、`find`、`get`、批量重命名和创建节点树的顺序覆盖日常工作流，同时统一目标选择、字段裁剪和退出码。
3. **完善 batch 与并发。** 复用已迁移命令的 schema 做逐步校验，保留已有 JSON 和 `$N` 引用的兼容性，在插件侧验证同一文件的写入顺序。
4. **验证 CLI + Skill 接入。** 用现有 `selection` 和 `batch` 就可以试用 Skill，随专用命令落地更新示例。只启动 relay，在未配置 Pilot MCP 的会话里验证 agent 能读取选区、预览修改并使用预览返回的节点 ID 执行。
5. **简化安装并验证发布路径。** 随发行版提供预构建插件和对应版本的 Skill，文档以安装 CLI、导入插件、启动 relay、运行 `selection` 为主路径。用 `bun build --compile` 验证独立可执行文件的发布方式，减少用户安装运行时的步骤。

每个阶段运行仓库的 `bun run check`，改动插件时构建并在 Figma Desktop 中验证。
发布前用 Starter 草稿走完安装、读取选区、预览和修改圆角、创建节点树以及带依赖的 batch。
并发验证覆盖两个独立读取、同一文件的写入顺序、部分失败与断连，确认 agent 可以区分已完成和需复查的步骤。
用同一个设计文件和任务对比原 MCP 流程与 CLI + Skill 流程，记录 agent 调用次数、返回字节数和端到端耗时。
客户端能提供实际 token 用量时再记录 token，字节数只作为输出体积的指标。
