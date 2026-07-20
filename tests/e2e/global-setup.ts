import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const extensionPath = path.join(projectRoot, '.e2e-extension');

export default async function globalSetup(): Promise<void> {
  await rm(extensionPath, { recursive: true, force: true });
  await mkdir(extensionPath, { recursive: true });
  await cp(path.join(projectRoot, 'dist'), extensionPath, { recursive: true });

  const manifestPath = path.join(extensionPath, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>;

  // This permission exists only in the disposable E2E build. It avoids a native
  // Chrome permission prompt while keeping production's optional-only manifest intact.
  // Chrome host match patterns are port-agnostic; the DNR condition still
  // narrows traffic to the echo server's explicit port.
  manifest.host_permissions = ['http://127.0.0.1/*', 'http://127.0.0.1:32123/*'];
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}
