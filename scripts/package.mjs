import { lstat, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';

const projectRoot = path.resolve(import.meta.dirname, '..');
const distDirectory = path.join(projectRoot, 'dist');
const artifactDirectory = path.join(projectRoot, 'artifacts');
const advanced = process.argv.includes('--advanced');
const packageJson = JSON.parse(await readFile(path.join(projectRoot, 'package.json'), 'utf8'));
const artifactName = `searchdev-${advanced ? 'advanced-' : ''}${packageJson.version}.zip`;
const artifactPath = path.join(artifactDirectory, artifactName);
const forbidden =
  /(?:^|\/)(?:\.git|node_modules)(?:\/|$)|(?:^|\/)\.env(?:\.|$)|\.(?:pem|key|p12|pfx|map|crx)$/i;
const allowedTopLevel = new Set([
  'assets',
  'devtools.html',
  'manifest.json',
  'panel.html',
  'popup.html',
  'results.html',
]);

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', ...options });
    child.once('error', reject);
    child.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} exited with code ${code}`)),
    );
  });
}

async function validateTree(directory, relative = '') {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const relativePath = path.posix.join(relative, entry.name);
    const absolutePath = path.join(directory, entry.name);
    const stats = await lstat(absolutePath);
    if (stats.isSymbolicLink()) throw new Error(`Symbolic links are not packaged: ${relativePath}`);
    if (forbidden.test(relativePath))
      throw new Error(`Sensitive build output rejected: ${relativePath}`);
    if (!relative && !allowedTopLevel.has(entry.name))
      throw new Error(`Unexpected top-level build output rejected: ${relativePath}`);
    if (entry.isDirectory()) await validateTree(absolutePath, relativePath);
    else if (!entry.isFile()) throw new Error(`Unsupported build output rejected: ${relativePath}`);
  }
}

await run(process.execPath, ['scripts/build.mjs', ...(advanced ? ['--advanced'] : [])], {
  cwd: projectRoot,
});
await validateTree(distDirectory);
await mkdir(artifactDirectory, { recursive: true });
await rm(artifactPath, { force: true });
await run('zip', ['-X', '-q', '-r', artifactPath, '.'], { cwd: distDirectory });
console.log(`Created safe deployment package: ${path.relative(projectRoot, artifactPath)}`);
