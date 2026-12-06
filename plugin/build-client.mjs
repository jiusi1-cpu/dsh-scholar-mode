import { readFile, writeFile } from 'node:fs/promises';

const [main, library, styles, canvas, canvasStyles, modelSettings, modelStyles] = await Promise.all(
  ['client-main.js', 'library.js', 'library.css', 'canvas-client.js', 'canvas-client.css', 'model-settings-ui.js', 'model-settings.css'].map(source =>
    readFile(new URL('./src/' + source, import.meta.url), 'utf8')),
);
const marker = '    // @dsh-scholar-library';
if (main.split(marker).length !== 2) throw new Error('Expected one library build marker');
const extension = [library, canvas, modelSettings].map(source =>
  source.trimEnd().split(/\r?\n/u).map(line => '    ' + line).join('\n')).join('\n');
await writeFile(new URL('./client.js', import.meta.url), main.replace(marker, () =>
  extension + '\n    const libraryStyles = ' + JSON.stringify([styles, canvasStyles, modelStyles].join('\n')) + ';\n'));
