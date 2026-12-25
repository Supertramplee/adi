import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const notices = [
  'vendor/vscode/LICENSE.txt',
  ...['react', 'react-dom', 'scheduler', 'lucide-react'].map((name) => 'node_modules/' + name + '/LICENSE'),
]
  .map((file) => file + '\n' + readFileSync(file, 'utf8'))
  .join('\n');

export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: {
    target: 'es2022',
    modulePreload: false,
    rollupOptions: { output: { banner: '/*!\n' + notices + '\n*/' } },
  },
});
