import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const source = new URL('../plugins/aip-workbench/', import.meta.url);
const target = new URL('../dist/aip-workbench/', import.meta.url);
const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
const client = await readFile(new URL('client.js', source), 'utf8');

await mkdir(target, { recursive: true });
for (const file of ['package.json', 'index.js', 'workspace.mjs', 'samples.mjs']) {
  await copyFile(new URL(file, source), new URL(file, target));
}
const frame = await readFile(new URL('frame.js', source), 'utf8');
await writeFile(new URL('client.js', target),
  client.replace('__AIP_FRAME_JS__', () => JSON.stringify(frame))
    .replace('__AIP_PREVIEW_HTML__', () => JSON.stringify(html)));
