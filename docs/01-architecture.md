# 01　桌面平台架构与功能分层

[设计总览](../README.md) · [工作空间与 Agent](02-workspace-agent.md) · [插件机制](03-plugins.md)

## 产品边界

工程师可以在一个桌面窗口中复核晶圆、分析数据、编写本地脚本，或委托站点 Agent 启动训练。首个跨应用场景是从 AIP 选取一片晶圆的部分缺陷，在 DAP 绘图，选中一个点再回到原图。即使没有打开任何对话，工程师也能完成这一过程。

采用独立的 `platform-desktop` 项目，优先基于 DSH Desktop 定制发行。平台持有工作空间、界面布局、插件装配与会话导航。AIP 和 DAP 都通过插件协议接入。卸载任一业务插件，另一个插件仍能独立启动，已保存的外部引用保留为可恢复的占位项。

## 运行结构

以下是目标运行结构。虚线表示经过授权的跨边界通信。图中的桌面主进程、DSH Host 和分析工作进程分别有独立的生命周期。

```mermaid
flowchart TB
  subgraph Desktop["本机桌面应用"]
    Native["Electron 主进程<br/>窗口、站点隔离、进程管理"]
    UI["本地界面<br/>导航、会话区、Workbench"]
    WS["Workspace<br/>文档引用、布局、任务索引"]
    Local["DSH Host<br/>本地 Agent 与工具"]
    AIP["AIP 插件<br/>站点同源页面与会话连接"]
    DAP["DAP 插件<br/>分析文档、表和图"]
    Worker["本地分析工作进程"]
    Native --> UI
    Native --> Local
    UI <--> WS
    UI <--> Local
    UI <--> AIP
    UI <--> DAP
    DAP --> Worker
  end
  subgraph Site["企业或客户站点"]
    API["AIP API 与权限校验"]
    IAM["独立 IAM"]
    Cloud["云端 DSH 与私有工具"]
    Compute["训练、推理、数据与产物"]
    API <--> IAM
    API <--> Cloud
    API --> Compute
  end
  AIP -.-> API
```

AIP 插件包含本地注册部分和站点提供的界面。站点界面仅经受控通道与平台交互。图中 UI 与 AIP 的连接包括视图装载、业务命令和回执，具体承载方式仍需原型验证。云端训练和推理由 AIP 负责，桌面退出不会触发取消集群任务。

## 六层职责

| 层次 | 拥有的状态与能力 | 对外约定 |
| --- | --- | --- |
| 1. 桌面宿主 | 安装与升级、窗口、系统菜单、站点分区、授权目录、进程启停 | 只向插件提供声明且获准的宿主操作。远程页面无法直接使用 Node 或系统命令 |
| 2. Workspace 与 Workbench | 工程文档索引、视图布局、选区、导航历史、任务与通知 | 按引用打开资源，分派命令，保存布局。业务对象由所属插件解释 |
| 3. Agent 管理 | 会话索引、执行端选择、能力展示、交互请求、上下文交接 | 运行适配器分别对接本地 DSH 和 AIP 会话。历史与活动状态由各执行端维护 |
| 4. 业务插件 | 行业对象、视图、命令、校验、分析或研发流程 | 通过插件协议注册。跨插件交互使用资源引用、选区和显式命令 |
| 5. 公共能力 | 通用组件、表格、绘图、图像交互、数据转换等可复用实现 | 优先消费 AnaVis 等库的公开包。业务授权、数据口径和对象映射留在插件内 |
| 6. 服务与计算 | 站点身份、业务数据、服务端 Agent、集群任务和正式结果，或本地文件及计算 | 每类资源有明确的读写方，插件通过其公开接口访问。正式业务以站点回执为准 |

这是职责划分。手工操作和 Agent 可以分别调用同一个插件命令。界面打开正式结果也无需启动 Agent。公共库根据需要由插件直接使用。

## 为什么定制 DSH Desktop

| 方案 | 可以复用 | 对本项目的影响 |
| --- | --- | --- |
| 在官方 Desktop 扩展右栏 | 原生会话、标签、分屏、浮窗 | 默认右栏按会话保存，进入全局面板后隐藏。适合临时工具预览 |
| **定制 Desktop，增加平台主面板** | Electron、Cordis、DSH Host、本地 Agent、部分会话组件 | 在主面板内部并排放置会话区和独立 Workbench。优先验证这一方案 |
| 独立 Electron 壳，DSH 作为子进程 | DSH 运行时和部分协议 | 若内网启动、隔离站点页面、独立布局或会话嵌入需要大范围修改 DSH 核心，改走此方案。平台插件协议保持一致 |

**扩展点。** 通过 DSH 的 `sidebar.panellist` 入口打开自定义 `main`。在该面板内管理中、右两栏，避免使用当前会话 ID 作为业务布局的主键。保留 DSH 原生对话入口供通用任务使用。本地会话可尝试显式绑定后嵌入官方对话组件。AIP 云端会话先复用其已有交互界面和协议。

**必须核实的边界。** DSH 的自定义主面板不会自动获得会话绑定，原生嵌入示例针对 DSH 自有会话。桌面首次启动还有账号或模型凭据引导。应先验证仅接入内网站点、没有本地模型凭据时能否进入业务工作台。需要改动启动、窗口和安装包时，把差异收敛到产品发行层。

上游依据见 [Desktop 运行结构](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/docs/architecture.zh.md)、[主面板注册示例](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/client/ui-schedule/src/client/index.ts#L200-L229)、[右栏显示条件](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/client/ui-sidebar-right/src/client/index.ts#L169-L200)、[嵌入式对话](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/client/ui-subagent/src/client/sidebar-chat/index.tsx#L239-L275)和[启动引导](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/apps/desktop/src/main.ts#L1669-L1685)。

## 项目边界与发行

下表是拟议的源码归属。当前项目仅包含文档，目录按实际实现逐步建立。

| 归属 | 未来位置 | 维护内容 |
| --- | --- | --- |
| 桌面平台 | `apps/desktop` | 桌面入口、原生集成、构建与发行配置 |
| 桌面平台 | `packages/workspace`、`packages/workbench` | 工程数据模型、视图组织和布局恢复 |
| 桌面平台 | `packages/agent`、`packages/plugin-sdk` | 会话与插件的公开协议、能力协商和注册生命周期 |
| 桌面平台 | `plugins/dsh`、`plugins/aip`、`plugins/dap` | 装配对应版本的适配器或业务插件，控制产品默认启用项 |
| AIP | `ai_platform` | 独立 Web、服务端、可复用业务模块和 AIP 插件发布物 |
| DAP | 未来的分析插件包 | 分析文档、数据转换、计算与视图。源码位置待实现时确定 |
| 外部依赖 | DSH 官方上游、AnaVis 发布包 | 独立维护，按已验证版本消费，避免在插件内复制源码 |

产品构建应记录 DSH 提交、桌面包版本、插件协议版本、各插件包版本和兼容站点范围。更新本地上游源码仅用于研究和后续集成，已交付版本继续使用原来的依赖。内网安装包包含选定插件及依赖，启动不依赖在线插件市场。升级前验证旧工程可打开、旧会话可恢复、站点授权和引用仍有效。若需要修改上游，单独记录和维护差异，保留跟踪官方分支的干净源码副本。

## 隔离与数据流

- 本地壳加载受信的产品资源。站点内容独立隔离，关闭 Node 集成，启用上下文隔离与沙箱，限制导航、弹窗、IPC 来源和操作范围。参照 [Electron 安全建议](https://www.electronjs.org/docs/latest/tutorial/security)。
- AIP 站点负责登录、业务鉴权和项目权限。平台按站点与账号隔离视图、会话索引和缓存。模型凭据、站点 Cookie、私有工具令牌不得进入工程文档、聊天消息或跨插件事件。
- 手工查看、交给另一应用处理、提交给模型、导出到本机分别判断许可。授权失败时保留不含敏感内容的错误说明，禁止回退到另一个账号、站点或执行端。
- 本地工作目录授权与云端项目授权互相独立。退出站点后，本地文件和纯本地分析可继续使用，受控的站点内容按来源策略失效或锁定。
