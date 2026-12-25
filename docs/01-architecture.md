# 01　桌面平台架构与功能分层

[设计总览](../README.md) · [工作空间与 Agent](02-workspace-agent.md) · [插件机制](03-plugins.md)

## 产品边界

产品目标是让工程师在一个桌面窗口中复核晶圆、分析数据、编写本地脚本，或委托站点 Agent 启动训练。目标跨应用场景是从 AIP 选取一片晶圆的部分缺陷，在 DAP 绘图，选中一个点再回到原图。工程级文档和选区的跨会话恢复属于后续目标。

采用独立的 `platform-desktop` 项目，以官方 DSH Desktop 0.3.0-rc.4 为宿主，通过右侧栏 Tab 插件 `@platform/aip-workbench`（kind `aip-workbench`）交付本轮 Demo。左侧导航、中间对话、原生右栏与工具、窗口布局均由 DSH 管理。VS Code Grid 仅管理 AIP 标签内的业务视图布局。Demo 使用模拟数据，暂未接入业务后端。

未来 AIP、DAP 可通过业务插件协议接入工作台，分别维护其资源、视图、命令和业务状态。卸载任一业务插件时，另一个插件仍能独立使用，已保存的外部引用保留为可恢复的占位项。

## 运行结构

以下是目标运行结构。虚线表示后续接入能力及经过授权的跨边界通信。本轮仅交付 DSH 原生窗口中的 AIP Tab 及其模拟数据视图。

```mermaid
flowchart TB
  subgraph Desktop["本机桌面应用"]
    Native["DSH Desktop 主进程<br/>窗口、进程管理"]
    UI["DSH 原生界面<br/>左侧导航、会话、右栏"]
    WS["未来 Workspace<br/>文档引用、布局、任务索引"]
    Local["DSH Host<br/>本地 Agent 与工具"]
    AIP["AIP 右栏 Tab 插件<br/>业务视图、Grid 布局"]
    DAP["未来 DAP 插件<br/>分析文档、表和图"]
    Worker["本地分析工作进程"]
    Native --> UI
    Native --> Local
    UI <--> Local
    UI --> AIP
    AIP -.-> WS
    AIP -.-> DAP
    DAP -.-> Worker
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

未来 AIP 插件将包含本地注册部分和站点提供的界面。站点界面仅经受控通道与平台交互，业务命令和回执的具体承载方式仍需验证。云端训练和推理由 AIP 负责，桌面退出不会触发取消集群任务。

## 六层职责

| 层次 | 拥有的状态与能力 | 对外约定 |
| --- | --- | --- |
| 1. 桌面宿主 | DSH 原生安装、升级、窗口、系统菜单、原生界面和进程管理 | 使用 DSH 的公开插件扩展点。未来站点隔离视图需要专项验证 |
| 2. Workspace 与 Workbench | AIP 标签内布局与选区。未来增加工程文档索引、导航历史、任务与通知 | 按引用打开资源，分派命令，保存布局。业务对象由所属插件解释 |
| 3. Agent 管理 | 本地会话由 DSH 管理。未来在工作台内提供 AIP 云端会话入口、交互请求和上下文交接 | 历史与活动状态由各执行端维护 |
| 4. 业务插件 | 行业对象、视图、命令、校验、分析或研发流程 | 通过插件协议注册。跨插件交互使用资源引用、选区和显式命令 |
| 5. 公共能力 | 通用组件、表格、绘图、图像交互、数据转换等可复用实现 | 优先消费 AnaVis 等库的公开包。业务授权、数据口径和对象映射留在插件内 |
| 6. 服务与计算 | 站点身份、业务数据、服务端 Agent、集群任务和正式结果，或本地文件及计算 | 每类资源有明确的读写方，插件通过其公开接口访问。正式业务以站点回执为准 |

业务命令、持久化与跨应用交互是后续职责划分。手工操作和 Agent 可以分别调用同一个插件命令。公共库根据需要由插件直接使用。

## DSH Desktop 扩展方式

**注册方式。** 使用 DSH 的 `ctx.sidebarRightTabs.register` 注册 `aip-workbench` 类型，向 `sidebar.right.pane.tab` 注册工作台视图，首次进入会话时通过 `ctx.sidebarRight.openTab` 打开。原生右侧栏 Guide 提供再次打开工作台的入口。Demo 通过 iframe `srcdoc` 装载前端视图。

**显示条件。** 原生右栏仅在 DSH 会话视图中存在，进入全局面板时隐藏。首次启动由 DSH 恢复或初始化默认工作空间及空白会话，插件等会话界面就绪后打开标签。若初始化失败，先用原生入口选择工作空间。标签内业务分屏随 DSH 右栏一起调整大小。

工程级持久化及跨会话状态恢复待后续实现。AIP 云端 Agent 的入口也将在 AIP 标签内逐步接入。未来正式发行前仍需验证站点隔离、认证和业务桥接。

上游依据见 [Desktop 运行结构](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/docs/architecture.zh.md)、[右侧栏扩展接口](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/docs/subsystems/sidebar-right.md)、[右栏显示条件](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/client/ui-sidebar-right/src/client/index.ts#L169-L200)和[会话启动恢复](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/client/ui-workspace/src/client/navigation.ts#L508-L542)。

## 项目边界与发行

下表是未来工程化的源码归属。当前交付为业务视图 Demo 及其 DSH 插件包装，目录按实际需求逐步建立。

| 归属 | 未来位置 | 维护内容 |
| --- | --- | --- |
| 桌面平台 | 发行装配 | DSH 官方版本与业务插件的组合、兼容性验证 |
| 桌面平台 | `packages/workspace`、`packages/workbench` | 工程数据模型、视图组织和布局恢复 |
| 桌面平台 | `packages/agent`、`packages/plugin-sdk` | 未来云端会话与业务插件的协议、能力协商和注册生命周期 |
| 桌面平台 | `plugins/aip`、`plugins/dap` | 装配对应版本的业务插件，控制产品默认启用项 |
| AIP | `ai_platform` | 独立 Web、服务端、可复用业务模块和 AIP 插件发布物 |
| DAP | 未来的分析插件包 | 分析文档、数据转换、计算与视图。源码位置待实现时确定 |
| 外部依赖 | DSH 官方上游、AnaVis 发布包 | 独立维护，按已验证版本消费，避免在插件内复制源码 |

未来产品构建应记录 DSH 提交、桌面包版本、插件协议版本、各插件包版本和兼容站点范围。更新本地上游源码仅用于研究和后续集成，已交付版本继续使用原来的依赖。内网安装包包含选定插件及依赖，启动不依赖在线插件市场。升级前验证旧工程可打开、旧会话可恢复、站点授权和引用仍有效。

## 隔离与数据流

以下为正式站点接入的目标约定。本轮 Demo 无业务后端、站点认证及云端任务。

- 本地壳加载受信的产品资源。站点内容独立隔离，关闭 Node 集成，启用上下文隔离与沙箱，限制导航、弹窗、IPC 来源和操作范围。参照 [Electron 安全建议](https://www.electronjs.org/docs/latest/tutorial/security)。
- AIP 站点负责登录、业务鉴权和项目权限。平台按站点与账号隔离视图、会话索引和缓存。模型凭据、站点 Cookie、私有工具令牌不得进入工程文档、聊天消息或跨插件事件。
- 手工查看、交给另一应用处理、提交给模型、导出到本机分别判断许可。授权失败时保留不含敏感内容的错误说明，禁止回退到另一个账号、站点或执行端。
- 本地工作目录授权与云端项目授权互相独立。退出站点后，本地文件和纯本地分析可继续使用，受控的站点内容按来源策略失效或锁定。
