import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { profilePatch } from './profile.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const bundles = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', '@deepseek-ai/dsh-desktop-host'];
const preferences = new Set(['ui-theme', 'ui-chat', 'ui-conversation', 'ui-sidebar-documentpreview']);

// Seed the native profile once. Subsequent edits belong to DSH, including installed
// bundles and model selections. The isolated offline demo retains its restricted profile.
export async function prepareProfile(home, { aip = true, real = false, defaultModel } = {}) {
  const profile = join(home, 'profiles', 'desktop');
  await mkdir(profile, { recursive: true, mode: 0o700 });
  const manifest = join(profile, 'package.json');
  const path = join(profile, 'cordis.patch.yml');
  const { loadOptionalPatches } = await import('../.platform/dsh/packages/boot/app-boot/lib/index.js');
  const edits = loadOptionalPatches('platform-desktop', path) ?? [];
  if (real && existsSync(manifest) && existsSync(path)) {
    // Only migrate the old generated, locked profile. Its only user writes were the
    // four preference namespaces below. Preserve a copy before replacing it.
    const legacy = edits.some(row => row.id === 'ui-model-selection' && row.disabled === true)
      && edits.some(row => row.id === 'preset-standard' && row.config?.name === '本地 Agent');
    if (!legacy) return profile;
    await writeFile(path + '.pre-native', await readFile(path), { flag: 'wx', mode: 0o600 })
      .catch(error => { if (error.code !== 'EEXIST') throw error; });
  }
  if (existsSync(manifest)) {
    const stored = JSON.parse(await readFile(manifest, 'utf8'));
    if (JSON.stringify(stored.dsh?.profile?.bundles) !== JSON.stringify(bundles)) {
      throw new Error('桌面配置中的基础插件不匹配，请检查 ' + manifest);
    }
  } else {
    await writeFile(manifest, JSON.stringify({
      name: 'dsh-profile-desktop', private: true, dependencies: {}, dsh: { profile: { bundles } },
    }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  }
  const plugin = join(root, 'dist', 'aip-workbench', 'index.js');
  const documents = join(home, 'Documents');
  await mkdir(documents, { recursive: true, mode: 0o700 });
  let patch = profilePatch({ real, defaultModel }) + '- id: workspace-controller\n  config:\n    documentsDirectory: ' + JSON.stringify(documents) + '\n';
  // DSH's macOS source runtime invokes the Swift compiler on every startup.
  // Its native helperPath setting accepts the immutable dev build it published.
  if (real && process.platform === 'darwin') {
    const prepared = join(root, '.platform/dsh/packages/computer-use/cua-macos/native/.build/prepared', process.arch);
    const receipt = join(prepared, 'current.json');
    if (existsSync(receipt)) {
      const { bundle } = JSON.parse(await readFile(receipt, 'utf8'));
      const helperPath = join(prepared, bundle, 'DSH Computer Use Dev.app/Contents/MacOS/dsh-cua-native');
      if (/^[0-9a-f]{64}$/.test(bundle) && existsSync(helperPath)) {
        patch += '- ' + JSON.stringify({ id: 'cua-macos', config: { agentPreset: 'ptc', helperPath } }) + '\n';
      }
    }
  }
  if (aip) patch += '- insert:\n    - id: aip-workbench\n      name: ' + JSON.stringify(plugin) + '\n';
  for (const { id, config } of edits) {
    if (preferences.has(id) && config) patch += '- ' + JSON.stringify({ id, config }) + '\n';
  }
  const temp = path + '.' + process.pid;
  await writeFile(temp, patch, { mode: 0o600 });
  await rename(temp, path);
  return profile;
}
