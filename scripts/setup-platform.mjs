import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dsh = join(root, '.platform', 'dsh');
const baseline = '22a53e17f6b4c38096bfa655da76c46f2f9887b3';
const patch = join(root, 'desktop', 'dsh-0.3.0-rc.4.patch');
const env = { ...process.env, DSH_CLIENT_TITLE: 'Platform Desktop' };
const run = (tool, ...args) => execFileSync(tool, args, { cwd: dsh, env, stdio: 'inherit' });
const read = (tool, ...args) => execFileSync(tool, args, { cwd: dsh, env, encoding: 'utf8' }).trim();

if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('当前开发版需要 macOS Apple Silicon');
const [major, minor, revision] = process.versions.node.split('.').map(Number);
if (!((major === 24 && (minor > 22 || (minor === 22 && revision >= 3))) ||
      major > 26 || (major === 26 && (minor > 13 || (minor === 13 && revision >= 1))))) {
  throw new Error('请使用 Node.js ^24.22.3 或 >=26.13.1，也可安装到 .platform/toolchain');
}
if (!existsSync(dsh)) {
  mkdirSync(join(root, '.platform'), { recursive: true });
  const upstream = process.env.DSH_SOURCE || resolve(root, '../deepseek-harness');
  execFileSync('git', ['clone', '--single-branch', '--branch', 'dsh-v0.3.0-rc.4', upstream, dsh], { stdio: 'inherit' });
}
if (read('git', 'rev-parse', 'HEAD') !== baseline) throw new Error('独立 DSH 源码版本不匹配，未改动该目录。');
if (spawnSync('git', ['apply', '--reverse', '--check', patch], { cwd: dsh }).status !== 0) {
  run('git', 'apply', '--check', patch);
  run('git', 'apply', patch);
}
if (read('pnpm', '--version') !== '11.28.5') throw new Error('此版本的 DSH 需要 pnpm 11.28.5');
if (!existsSync(join(dsh, 'node_modules/.bin/tsx'))) run('pnpm', 'install', '--frozen-lockfile');
const electron = join(dsh, 'apps/desktop/node_modules/electron');
if (!existsSync(join(electron, 'dist/Electron.app/Contents/MacOS/Electron'))) {
  run(process.execPath, join(electron, 'install.js'));
}
run('pnpm', 'run', 'build:artifacts');
run('pnpm', 'run', 'build:desktop');
// Build the pinned DSH helper once instead of invoking Swift during IAM login.
const native = join(dsh, 'packages/computer-use/cua-macos/native');
const prepared = join(native, '.build/prepared', process.arch);
if (!existsSync(join(prepared, 'current.json'))) {
  run('/usr/bin/xcrun', 'python3', join(native, 'build_app.py'), '--variant', 'dev', '--output-directory', prepared);
}
