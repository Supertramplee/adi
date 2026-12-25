# VS Code 原生布局源码

工作台分屏使用 VS Code 的原生 `Grid`、`GridView`、`SplitView` 与 `Sash`。应用适配层位于 [src/layout.ts](../src/layout.ts)。

## 来源和范围

- 源码来自本机 `vscode` 检出 `d1f25b8187e8fe26fca8bd1e8d610a95a7befdf9`。本次所用的 src 与许可在该分支增加的四个提交中没有变化，对应 [Microsoft VS Code 基线](https://github.com/microsoft/vscode/tree/2bcf105dcb3837153c0a6c1fd52b61ed10498874/src/vs/base/browser/ui)。
- 入口 `src/vs/base/browser/ui/grid/grid.ts`。按静态 import/export 递归收集相对路径的 TypeScript、声明及 CSS 文件，也保留上游需要的 `src/typings` 中的环境声明。
- 源码位于 [vendor/vscode](../vendor/vscode)，保留上游相对目录、文件内容、Microsoft 版权头及 [MIT License](../vendor/vscode/LICENSE.txt)。
- 依赖取自入口的传递闭包，包括底层 DOM 与事件、滚动条、布局和尺寸计算，以及这些模块引用的通用工具。

Vite 直接处理源码中的 TypeScript 与 CSS，遵循上游的 legacy decorators 行为（`experimentalDecorators: true`、`useDefineForClassFields: false`）。项目 TypeScript 5.9 使用 ES2022/DOM/DOM.Iterable lib，启用原生源码的 `useUnknownInCatchVariables: false` 编译语义。Trusted Types 的声明来自开发依赖 `@types/trusted-types`。

## 应用适配

DSH 提供导航和对话界面。工作台作为右侧预览内容运行在 DSH 的 iframe 内，原生 Grid 和两个工作台视图均位于 iframe 的同一文档。

`createWorkbenchLayout(host, primary, secondary)` 接收两个已有 DOM 节点，其生命周期由应用管理。React 通过 portal 将视图渲染到稳定节点，由一个 Grid 管理布局。正常尺寸下，单个视图最小宽 180 px、最小高 160 px。容器变窄或变矮时自动降低最小值。

- `setSplit('none' | 'right' | 'bottom')` 切换布局，通过移除/添加同一个次工作台 DOM 节点保留内容。切换分屏时初始化均分。
- `reset()` 恢复当前分屏布局的均分比例。原生 Sash 双击事件同样支持均分。
- `ResizeObserver` 跟随容器尺寸更新 Grid。`dispose()` 清理观察器、Grid 和相关事件。

容器占据确定的可用空间，设置 `position: relative; width: 100%; height: 100%; min-width: 0; min-height: 0; overflow: hidden;`。各面板支持内容区域自身滚动，其外层节点采用 `box-sizing: border-box; min-width: 0; min-height: 0; overflow: hidden;`。Grid 原生布局会写入面板的实际宽高。

应用主题可设置 `--vscode-sash-hoverBorder`，由上游 `sash.css` 控制 Sash 激活和悬停时的颜色。原生默认拖动命中区为 4 px。

## 更新上游源代码

1. 确认新的 VS Code commit，以及 Grid、GridView、SplitView 和 Sash 的 API 变更。
2. 从新 commit 的 `src/vs/base/browser/ui/grid/grid.ts` 入口重新遍历 import/export，解析源码引用的 `.js` 为对应的 `.ts` 或 `.d.ts` 文件，并复制 CSS 直接引用的文件。可以用 TypeScript 的 `preProcessFile` 获取静态导入列表。
3. 保持依赖目录结构并根据新闭包增删文件，更新 LICENSE、环境声明、编译兼容要求和本文中的固定 commit。
4. 执行 TypeScript 与 Vite 构建检查，验收 DSH 预览内的原生 Sash 拖动及双击重置、右侧/下侧/无分屏切换，检查窄窗口下的分屏尺寸与内容状态。
