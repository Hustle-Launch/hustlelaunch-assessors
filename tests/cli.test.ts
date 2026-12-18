import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';

const REPO_ROOT = resolve(import.meta.dir, '..');
const CLIS = [
  { name: 'technical-seo-assessor', path: 'packages/technical-seo-assessor/src/cli.ts' },
  { name: 'local-seo-assessor', path: 'packages/local-seo-assessor/src/cli.ts' },
  { name: 'marketing-health-assessor', path: 'packages/marketing-health-assessor/src/cli.ts' },
  { name: 'webdesign-assessor', path: 'packages/webdesign-assessor/src/cli.ts' },
];

async function runCli(relPath: string, args: string[]) {
  const proc = Bun.spawn(['bun', 'run', resolve(REPO_ROOT, relPath), ...args], {
    cwd: REPO_ROOT,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, exitCode };
}

describe('CLI offline smoke tests', () => {
  for (const cli of CLIS) {
    test(`${cli.name}: --help and --version succeed offline`, async () => {
      const help = await runCli(cli.path, ['--help']);
      expect(help.exitCode).toBe(0);
      expect(help.stdout).toContain(cli.name);
      expect(help.stdout).toContain('choices: "json", "pretty"');

      const version = await runCli(cli.path, ['--version']);
      expect(version.exitCode).toBe(0);
      expect(version.stdout.trim()).toBe('1.0.0');
    });

    test(`${cli.name}: rejects invalid --format before network I/O`, async () => {
      const res = await runCli(cli.path, ['example.com', '-f', 'xml']);
      expect(res.exitCode).toBe(1);
      expect(res.stderr).toContain('Allowed choices are json, pretty');
    });

    test(`${cli.name}: rejects non-http URL protocol with clean error and no stack trace`, async () => {
      const res = await runCli(cli.path, ['file:///etc/passwd']);
      expect(res.exitCode).toBe(1);
      expect(res.stderr).toContain('Error: Invalid URL protocol "file:"');
      expect(res.stderr).not.toContain('at normalizeUrl');
    });

    test(`${cli.name}: rejects empty -o path before network I/O`, async () => {
      const res = await runCli(cli.path, ['example.com', '-o', '']);
      expect(res.exitCode).toBe(1);
      expect(res.stderr).toContain('Error: Output file path cannot be empty');
    });
  }

  test('local-seo-assessor --help documents business-name override accurately', async () => {
    const help = await runCli('packages/local-seo-assessor/src/cli.ts', ['--help']);
    expect(help.exitCode).toBe(0);
    expect(help.stdout).toContain('Business name override for NAP reporting');
  });
});
