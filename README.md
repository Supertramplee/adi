# Platform Desktop 设计总览

**当前评审版是从 DSH 源码构建的 macOS 桌面应用。** 主界面、模型选择和设置沿用 DSH。平台提供 IAM 登录、品牌标识、额外的「配置中心」设置页和右侧「AIP 工作台」插件。[VS Code 布局源码](docs/vscode-source.md)管理右栏内部的分屏。

## 启动配置中心和真实 Agent

默认入口使用本机 Casdoor 与 H800 的 `Qwen3.8-27B`。本机已经完成注册。配置服务已移至相邻的 [IAM 配置中心模块](../iam/config-center/README.md)。在 `~/codes/platform-desktop` 下执行 `npm run center` 挂载本机 IAM 管理页并启动服务，再用 `npm run platform` 启动桌面。管理员可以从 [IAM → 配置中心](http://127.0.0.1:18163/config-center)发布模型。模型依赖本机到 H800 的 SSH 转发，若 `127.0.0.1:28000` 未监听，另开终端执行以下命令。

```sh
ssh -NT -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -L 127.0.0.1:28000:127.0.0.1:28000 H800_58
```

1. 在登录页确认[配置中心](http://127.0.0.1:18280)地址，点击「使用IAM登陆」，在系统浏览器完成认证。成功后应自动回到原桌面窗口，浏览器成功页在 5 秒后尝试关闭。若被浏览器拦截，可手动关页。
2. 通过 ⌘, 打开 DSH 原生设置，进入新增的「配置中心」核对账号、模型服务地址和个人 API Key。H800 允许留空。其他站点需要密钥时，点击「测试并保存」，原生模型列表自动刷新。
3. 用输入框的原生模型选择器或 `/model` 选择「配置中心」下的 `Qwen3.8-27B`，发送「请只回答 37 加 86 的结果」。本地 Agent 会将消息及相关上下文发送到所选模型服务。右栏新建标签可打开「AIP 工作台」。

**保持登录。** 桌面默认勾选「在此设备上保持登录」。首次登录后，用 ⌘Q 退出再启动，可直接恢复原账号。设备凭据每次续期后重新计算 365 天，仍受 IAM 过期和撤销策略限制。公用设备请取消勾选，并在浏览器中关闭自动登录。

**浏览器和切换账号。** 在 IAM 登录页勾选「自动登录」后，新签发的浏览器 Cookie 有效期为 30 天。同一个浏览器用户资料下，普通登录会复用仍有效的 IAM 会话。「设置 → 配置中心 → 退出登录」会清除本机设备登录，保留浏览器的 IAM 会话。要改用其他账号，请点击登录页的「切换账号」。

[配置中心实施和验收记录](docs/08-config-center-agent.md)说明了 KV、凭据、回调、管理命令和部署边界。首次建立本机环境先按下方说明构建源码，并按 [IAM 配置中心说明](../iam/config-center/README.md)在已有本机 IAM 站点安装依赖和注册专用应用。配置中心版使用 `.platform/electron-center/` 和按站点、身份区分的 Host 目录，右侧 AIP 仅加载独立预览。原演示身份及其目录关联保持独立。

## 启动 P0 / P1 演示版

本机已完成源码构建，在项目根目录执行以下命令即可启动。切换版本前用 ⌘Q 退出当前实例。

```sh
cd ~/codes/platform-desktop
npm run platform:demo
```

1. 选择「研发工程师」进入工作台。在原生对话区发一条消息，确认收到标有「演示回复」的答复。左下角或 ⌘, 可进入设置。
2. 在右侧选择「晶圆表面缺陷检测」，点击「保存默认项目」。查看代码、数据集、推理结果、评估指标，试着分屏并调整阈值。关闭 AIP 标签后可从右栏的新建标签引导页重新打开。
3. 在同一目录新建聊天，进入「工具预览」点「预览参数」，确认沿用该目录的默认值。点击「保存本次复核」可查看回执。换到另一目录或退出后使用「访客」对照权限和历史。

登录、模型、项目列表、权限和业务数据均为演示。聊天和复核文件真实落盘。没有要求每条聊天新建目录。首次使用建议在默认工作区试用，或选择可用于保存演示文件的本地目录。选择「清除关联」仅移除默认值，保留历史成果。

| 数据 | 存储位置 |
| --- | --- |
| 账号专属 DSH 配置、聊天和 AIP 布局 | `.platform/profiles/<engineer 或 guest>/` |
| 首次使用的默认目录 | `.platform/profiles/<账号>/Documents/deepseek-harness/default-workspace/` |
| 显式保存的默认 AIP 项目 | `<本地项目>/.aip/project.json` |
| 显式保存的复核 | `<本地项目>/aip-results/<运行ID>/`，包含输入、明细、指标、报告和回执 |

### 首次构建或重建

1. macOS Apple Silicon 上准备 Node.js 24.22.3 和 pnpm 11.28.5。可把 Node.js 解压到 `.platform/toolchain/`，脚本优先使用其中的 `bin/node`。需要 Git 和 macOS 命令行开发工具。
2. 确保相邻的 `~/codes/deepseek-harness` 含 `dsh-v0.3.0-rc.4` 标签，或设置 `DSH_SOURCE` 指向包含此标签的 Git 仓库。运行 `npm ci` 和 `npm run platform:build`。脚本在 `.platform/dsh` 检出固定提交，应用[平台补丁](desktop/dsh-0.3.0-rc.4.patch)，按锁文件安装依赖并编译 Host、客户端和桌面壳。
3. 运行 `npm run platform`。本机复用 `.demo/DeepSeek Harness.app` 内同版的 primary-runtime 依赖。也可用 `DSH_DESKTOP_APP` 指向同版应用，或用 `DSH_DESKTOP_PRIMARY_RUNTIME_DIR` 指定运行时目录。缺少运行时时由 DSH 开发脚本准备。首次构建需要联网下载依赖和 Electron。

`npm run platform:p0` 使用同一源码壳、登录、设置和模拟对话，右栏只显示四个独立预览页，关闭目录项目和成果写入接口。`npm run typecheck`、`npm test` 验证前端和插件，`npm run platform:check` 使用临时目录和真实 Electron Node Host 核对聊天、插件和重启恢复。详见 [P0 / P1 计划与验收记录](docs/07-p0-p1-development-plan.md)。

## 对照版 · 官方 DSH 应用

原 Demo 使用官方签名的 DeepSeek Harness 0.3.0-rc.4（Apple Silicon）。将官方 `DeepSeek Harness.app` 放到项目的 `.demo/` 目录或系统 `/Applications`。其他路径可用环境变量 `DSH_DESKTOP_APP` 指向完整的 `.app` 路径。

在项目根目录使用 Node.js 22 或 24 执行以下命令。首次安装依赖后，后续启动只需第二条。

```sh
npm ci
npm run desktop
```

1. 首次启动遇到欢迎页，可以选择「添加 API Key」→「稍后配置」。进入一个空白会话即可，无需发送消息。
2. 右侧自动打开「AIP 工作台」。查看原生导航和对话区，试着收起、展开右栏。关闭 AIP 标签后，可在右栏新建标签的引导页中重新打开。
3. 在 AIP 内切换四个视图。试着将推理结果与指标上下分屏，拖动分隔线、双击均分，调整阈值后点选漏报。也可在数据集搜索 `D-048` 并定位到推理结果。

[启动脚本](scripts/desktop.mjs)使用项目内独立的 `.demo/home` 和 `.demo/electron`，每次生成专用 Desktop profile 的 `cordis.patch.yml`。它保留官方的三个基础 bundle，并按绝对路径加载构建出的 [AIP 插件](plugins/aip-workbench/client.js)。请通过上述命令重启演示实例，直接双击应用会使用默认配置。修改源码后先通过 ⌘Q 退出演示，再运行启动命令。

`npm run build` 同时生成插件目录 `dist/aip-workbench/` 和右栏单页 `dist/index.html`。单页及 `npm run dev` 仅用于独立调试右栏。使用 `npm run typecheck` 做类型检查，`npm test` 覆盖右栏注册与分屏行为。详见[开发计划](docs/06-workbench-plan.md)。

## 后续目标场景

工程师打开 AIP 的正式推理结果，在右侧工作台选中一片晶圆上的部分缺陷。经授权后，DAP 读取这些缺陷的类型、尺寸与坐标，绘制分布图。点选异常点可回到对应的 AIP 原图。整个过程可以手工完成，也可以在许可范围内请本地 Agent 协助分析。

AIP 工作台可提供站点 Agent 入口，中间保留 DSH 的原生会话。切换会话不会自动向新执行端发送数据。工程文件保留对象引用、分析步骤及布局，受控内容在恢复时按来源复核。

## 设计文档

| 文档 | 解决的问题 |
| --- | --- |
| [01　桌面平台架构与功能分层](docs/01-architecture.md) | 哪些能力来自 DSH，哪些由平台掌握，进程和仓库如何划分 |
| [02　工作空间、右侧工作台与双端 Agent](docs/02-workspace-agent.md) | 原生会话与右栏的关系，以及工程状态恢复和双端接入目标 |
| [03　插件机制与跨应用协作](docs/03-plugins.md) | 如何注册插件、控制权限、执行命令、传递选区和追溯结果 |
| [04　AIP 插件接入方案](docs/04-aip.md) | 如何复用现有 Web 组件、IAM、云端会话、业务任务和审批 |
| [05　DAP 数据分析插件接入方案](docs/05-dap.md) | 如何独立完成本地分析，并将分析选区定位回 AIP 原图 |
| [06　AIP 工作台开发计划](docs/06-workbench-plan.md) | 现有四个预览页面、分屏与模拟数据的评审范围 |
| [07　P0 / P1 桌面端开发计划](docs/07-p0-p1-development-plan.md) | 自有登录、精简设置、本地目录元数据、AIP 工具默认参数与验收清单 |
| [08　配置中心与个人模型凭据](docs/08-config-center-agent.md) | Casdoor 登录、站点模型配置、个人 Key 及 H800 空 Key 调用 |

## 关键取舍

| 设计问题 | 建议 |
| --- | --- |
| 工作台跟谁走 | 当前右栏跟随 DSH 会话。后续按工程恢复业务视图，以引用关联任务 |
| 如何定制 DSH | 源码壳接管登录与设置，插件扩展右栏，左侧导航和中间会话由 DSH 管理 |
| 如何支持云端 | AIP 插件在右栏内适配站点会话。首期不迁移运行中的会话 |
| 业务代码放在哪里 | 业务插件维护自己的页面、命令与数据模型。桌面平台只装配发行包和通用能力 |
| 如何跨应用分析 | 冻结选区，明确授权接收方和用途，按版本读取必要字段，保留来源键 |
| 如何在内网交付 | 按已验证的版本组合打包。桌面更新、AIP 站点升级和 DSH 上游跟踪分别管理 |

## 分阶段验证的场景

| 顺序 | 验证内容 | 决策依据 |
| --- | --- | --- |
| 1 | 通过 DSH 的原生引导进入空白会话，查看 AIP 标签，切换会话并收放右栏 | 保留 DSH 导航、对话与原生工具，业务分屏适配右栏宽度 |
| 2 | 用真实 IAM 测试站点登录，打开一份正式结果，切换账号并撤销访问 | 验证站点同源通信、页面隔离、旧内容清理与桥接可行性。失败时保留独立 Web 入口 |
| 3 | 同一工程中切换本地与云端会话，云端试跑期间断线、重连 | 保留视图，找回原任务，区分停止回复与取消任务，无重复提交 |
| 4 | 不启用 AIP 时独立分析本地 CSV，再接入一片晶圆的缺陷选区 | 验证两个插件能独立工作，跨应用往返能按同一结果版本定位，过期和撤权会阻止访问 |

优先验证以上最小流程，再扩展 AIP 研发与生产写操作、更多分析方法和企业安装包。是否支持本地 Agent 直接提交 AIP 任务、是否允许长期保存站点数据副本，需分别确认服务端授权和数据策略。

## 设计参考基线

| 组件 | 核对版本 | 用途 |
| --- | --- | --- |
| [DSH Desktop 发布基线](https://github.com/deepseek-ai/deepseek-harness/tree/22a53e17f6b4c38096bfa655da76c46f2f9887b3) | `dsh-v0.3.0-rc.4` | 当前源码壳使用该标签，官方 macOS arm64 发布包保留作对照 |
| [DSH 官方源码](https://github.com/deepseek-ai/deepseek-harness/commit/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b) | `9e7a0955611d0ce6ad198b8b750cbb90ee1d120b`，`0.3.0-rc.4` | 桌面宿主、会话及界面扩展点的研究基线。候选版本仍需产品验证 |
| AIP 主库 | `e3e77cc0cccdba46084f9579bb27972d5a3b251a` | 已合入统一 IAM 与项目授权的接入基线，现场版本需单独核实 |
| AIP 云端 DSH | `@deepseek-ai/dsh@0.2.3-alpha.4` | AIP 的 `deploy/Dockerfile.prod-agent` 固定版本。云端通过 AIP 协议接入，和桌面版本独立演进 |

DSH 源码更新不改变上述设计记录。未来调整基线时应同步核对扩展点、站点协议和产品发行组合。
