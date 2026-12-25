import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { prepareProfile } from './platform-profile.mjs';

const root = resolve(import.meta.dirname, '..');
const state = join(root, '.platform');
const dsh = join(state, 'dsh');
const tsx = join(dsh, 'node_modules/.bin/tsx');
const demo = process.argv.includes('--demo') || process.argv.includes('--p0');
const user = join(state, demo ? 'user' : 'user-center');
const runtime = process.env.DSH_DESKTOP_PRIMARY_RUNTIME_DIR ||
  join(process.env.DSH_DESKTOP_APP || join(root, '.demo/DeepSeek Harness.app'), 'Contents/Resources/runtime/primary-runtime');
const required = [tsx, join(dsh, 'apps/desktop/lib/main.js'), demo ? join(dsh, 'packages/experimental/llm-mock/lib/index.js') : join(root, 'plugins/platform-model/index.js'),
  join(dsh, 'apps/desktop-host/lib/index.js'), join(root, 'dist/aip-workbench/index.js')];
for (const path of required) {
  if (!existsSync(path)) throw new Error('桌面组件缺失，请先执行 npm run platform:build。缺少 ' + path);
}
await mkdir(user, { recursive: true, mode: 0o700 });
if (demo) for (const account of ['engineer', 'guest']) await prepareProfile(join(state, 'profiles', account));

// Pass the development launcher no ambient credentials or external profile paths.
const { PATH, TMPDIR, LANG, USER, SHELL } = process.env;
const env = {
  // macOS safeStorage needs the login keychain. Main restores the isolated HOME for the Agent Host.
  PATH, TMPDIR, LANG, USER, SHELL, HOME: demo ? user : process.env.HOME, ZDOTDIR: user,
  DSH_HOME: join(state, 'launcher'), DSH_PLATFORM_ROOT: root,
  DSH_PLATFORM_STAGE: !demo ? 'center' : process.argv.includes('--p0') ? 'p0' : 'p1',
  DSH_DESKTOP_USER_DATA_DIR: join(state, demo ? 'electron' : 'electron-center'),
  DSH_DESKTOP_OPEN_DEVTOOLS: '0', DSH_TELEMETRY_DISABLED: '1',
};
// Reuse only the bundled runtime. UI, CLI and Host come from the source build.
if (existsSync(join(runtime, 'runtime.json'))) env.DSH_DESKTOP_PRIMARY_RUNTIME_DIR = runtime;
const child = spawn(tsx, ['apps/desktop/scripts/dev.ts', '--skip-build'], { cwd: dsh, env, stdio: 'inherit' });
child.once('exit', code => { process.exitCode = code ?? 1; });
