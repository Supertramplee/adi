import { fileURLToPath } from 'node:url';

const managed = fileURLToPath(new URL('../plugins/platform-model/index.js', import.meta.url));
const settings = fileURLToPath(new URL('../plugins/platform-settings/index.js', import.meta.url));
// rc.4's Desktop runtime omits the experimental mock package from its
// dependency tree. Load the compiled workspace copy from the pinned checkout.
const mock = fileURLToPath(new URL('../.platform/dsh/packages/experimental/llm-mock/lib/index.js', import.meta.url));

// rc.4 mounts tools both as Host rows and inside presets. The desktop keeps
// native sessions and their default "standard" id, with no per-agent plugins.
const demoDisabled = [
  // Electron installs its private cookie provider directly in desktop-host.
  'authentication-token', 'credentials', 'authorization', 'deepseek-account', 'deepseek-auth',
  'deepseek-llm-api-extensions', 'llm-deepseek', 'llm-deepseek-account', 'llm-pi-ai',
  'session-title-llm', 'session-log-deepseek', 'plugin-package-inventory-deepseek',
  'remote-config', 'remote-connection', 'device-hub', 'ui-device-info', 'deepseek-chat-import',
  'desktop-product-telemetry', 'product-analytics', 'session-telemetry-otel', 'otel',
  'message-feedback', 'command-feedback', 'ui-message-feedback',
  // Keep config-editor for native preference writes. Its RPC surface is
  // restricted separately. Do not load profile edits or extensions on the fly.
  'hmr', 'plugin-manager', 'tool-plugin-manager', 'ui-plugin-manager', 'ui-connector-account',
  'entry-customization', 'harness-dev-context', 'cordis-host-runner', 'cordis-client-runner', 'ui-cordis',
  'action-cards', 'client-ui-action-cards', 'creation-recommendations', 'client-ui-creation-recommendations',
  'plugin-recommendations', 'client-ui-plugin-recommendations',
  'ui-settings-account', 'ui-account-notifications', 'ui-settings-models', 'ui-model-selection',
  'ui-settings-session-log', 'ui-settings-shell', 'ui-settings-agent-loop', 'ui-settings-subagent',
  'ui-settings-web-search', 'ui-agent-preset',
  // No shell, terminal, computer control, automation or external services.
  'shell-env', 'subprocess', 'cli-account', 'bash-sandbox', 'pwsh-sandbox', 'permission', 'ui-permission',
  'terminal-controller', 'ui-sidebar-terminal', 'ui-sidebar-browser', 'open-in-app', 'ui-open-in-app',
  'workspace-changes', 'deliverable-file-references', 'ui-deliverables', 'ui-cua', 'cua-runtime',
  'workspace-dependencies', 'office-kit', 'skill-office', 'upstream-skills', 'ui-skill',
  'schedule', 'ui-schedule', 'goal-round-driver', 'ui-goal', 'ui-plan', 'ui-workflow-run',
  'mcp-manager', 'mcp-account', 'mcp-resources', 'web', 'web-search-deepseek', 'web-deepseek-api',
  'web-fetch-http', 'ptc-runtime', 'agent-team', 'tool-agent-team', 'ui-agent-team',
  'subagent-model-selection-settings', 'subagent-spawn-in-process', 'subagent-fork-in-process',
  'ui-subagent', 'preset-cordis', 'preset-ptc', 'preset-chat', 'preset-minimal',
];

// The IAM edition keeps DSH's supplied UI, settings, presets, providers and tools.
// Electron owns transport authentication. IAM owns the desktop sign-in flow.
const centerDisabled = [
  'authentication-token', 'remote-config',
  'desktop-product-telemetry', 'product-analytics', 'session-telemetry-otel', 'otel',
];

export function profilePatch({ real = false, defaultModel = 'default' } = {}) {
  const disabled = real ? centerDisabled : demoDisabled;
  const base = disabled.map(id => `- id: ${id}\n  disabled: true\n`).join('') + `- id: locale
  config:
    preference: zh
`;
  const native = real ? '' : `- id: ui-settings
  config:
    enabled: false
- id: preset-standard
  config:
    id: standard
    name: 本地演示
    plugins: []
`;
  const adapter = real
    ? `    - id: platform-model
      name: ${JSON.stringify(managed)}
`
    : `    - id: llm-mock
      name: ${JSON.stringify(mock)}
      config:
        reply: '【演示回复】已收到消息。本次使用本地模拟模型，未调用外部模型或工具。'
`;
  return base + native + `- id: agent-default-model
  config:
    provider: ${real ? 'platform' : 'mock'}
    model: ${real ? JSON.stringify(defaultModel) : 'mock'}
- insert:
    - id: platform-settings
      name: ${JSON.stringify(settings)}
${adapter}`;
}
