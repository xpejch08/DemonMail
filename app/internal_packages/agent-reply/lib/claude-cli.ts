import { execFile, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

const TIMEOUT_MS = 3 * 60 * 1000;
const MCP_SERVER_NAME = 'demonmail';

export const REPLY_MCP_TOOLS = [
  `mcp__${MCP_SERVER_NAME}__get_thread`,
  `mcp__${MCP_SERVER_NAME}__get_message`,
  `mcp__${MCP_SERVER_NAME}__reply_to_thread`,
];

// Built-in tools that can only look, never change anything.
export const READ_ONLY_TOOLS = ['Read', 'Grep', 'Glob'];

export interface ClaudeRunOptions {
  binary: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  // DemonMail's MCP server and the subset of its tools the run may call.
  mcp?: { url: string; token: string; tools: string[] };
  // Folders the run may read (e.g. the Obsidian vault) with READ_ONLY_TOOLS.
  readDirs?: string[];
}

export interface ClaudeRunResult {
  ok: boolean;
  summary: string;
}

function lastExistingAbsolutePath(stdout: string): string | null {
  // Login shells can print banners around our output, so take the last line
  // that is an absolute path to a real file.
  const lines = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (path.isAbsolute(lines[i]) && fs.existsSync(lines[i])) return lines[i];
  }
  return null;
}

// The Claude desktop app ships its own Claude Code under a versioned folder;
// it is the only copy on machines without a separately installed CLI.
function claudeDesktopBundledBinary(): string | null {
  const root = path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude-code');
  if (!fs.existsSync(root)) return null;
  const byNewest = (dir: string) =>
    fs
      .readdirSync(dir)
      .map((name) => path.join(dir, name))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  for (const versionDir of byNewest(root)) {
    for (const buildDir of byNewest(versionDir)) {
      const bin = path.join(buildDir, 'claude.app', 'Contents', 'MacOS', 'claude');
      if (fs.existsSync(bin)) return bin;
    }
  }
  return null;
}

export async function findClaudeBinary(configuredPath: string): Promise<string | null> {
  if (configuredPath) return fs.existsSync(configuredPath) ? configuredPath : null;
  try {
    if (process.platform === 'win32') {
      const { stdout } = await execFileAsync('where', ['claude']);
      const candidates = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      return candidates.find((c) => /\.(exe|cmd|bat)$/i.test(c)) || candidates[0] || null;
    }
    const shell = process.env.SHELL || '/bin/zsh';
    const { stdout } = await execFileAsync(shell, ['-lic', 'command -v claude']);
    const found = lastExistingAbsolutePath(stdout);
    if (found) return found;
  } catch {
    // fall through to the usual install locations
  }
  // The native installer puts claude in ~/.local/bin, which a fresh shell
  // profile may not have on PATH yet.
  const home = os.homedir();
  const known = [
    path.join(home, '.local', 'bin', 'claude'),
    path.join(home, '.claude', 'local', 'claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
  ].find((p) => fs.existsSync(p));
  if (known) return known;
  return process.platform === 'darwin' ? claudeDesktopBundledBinary() : null;
}

/* Windows can only start npm's `claude.cmd` shim through a shell (Node refuses
.cmd/.bat without one since CVE-2024-27980). Every argument here is a fixed
flag, a model name or a path we generated, never free text: the prompt goes
through stdin, so quoting only has to survive spaces in paths. */
function spawnArgs(binary: string, args: string[]) {
  const needsShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(binary);
  if (!needsShell) return { command: binary, args, shell: false };
  const quote = (s: string) => `"${s.replace(/"/g, '')}"`;
  return { command: quote(binary), args: args.map(quote), shell: true };
}

function writeRunFiles(options: ClaudeRunOptions) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demonmail-agent-'));
  const mcpConfigPath = path.join(dir, 'mcp.json');
  const systemPromptPath = path.join(dir, 'system-prompt.txt');
  // Always pass a config (empty when no MCP is wanted) so --strict-mcp-config
  // keeps the user's own MCP servers out of the run.
  const mcpConfig = {
    mcpServers: options.mcp
      ? {
          [MCP_SERVER_NAME]: {
            type: 'http',
            url: options.mcp.url,
            headers: { Authorization: `Bearer ${options.mcp.token}` },
          },
        }
      : {},
  };
  fs.writeFileSync(mcpConfigPath, JSON.stringify(mcpConfig), { mode: 0o600 });
  fs.writeFileSync(systemPromptPath, options.systemPrompt, { mode: 0o600 });
  return { dir, mcpConfigPath, systemPromptPath };
}

function parseResult(stdout: string): ClaudeRunResult {
  try {
    const json = JSON.parse(stdout.trim().split(/\r?\n/).pop() || '');
    return { ok: !json.is_error, summary: String(json.result || '').trim() };
  } catch {
    return { ok: false, summary: stdout.trim().slice(-500) || 'Claude returned no output.' };
  }
}

export function runClaude(options: ClaudeRunOptions): Promise<ClaudeRunResult> {
  const files = writeRunFiles(options);
  const readDirs = (options.readDirs || []).filter((d) => fs.existsSync(d));
  const builtin = readDirs.length ? READ_ONLY_TOOLS : [];
  const allowed = [...builtin, ...(options.mcp ? options.mcp.tools : [])];
  const args = [
    '-p',
    '--output-format',
    'json',
    '--no-session-persistence',
    '--strict-mcp-config',
    '--mcp-config',
    files.mcpConfigPath,
    '--append-system-prompt-file',
    files.systemPromptPath,
    '--tools',
    builtin.join(','),
    ...readDirs.flatMap((d) => ['--add-dir', d]),
    ...(allowed.length ? ['--allowedTools', allowed.join(',')] : []),
    ...(options.model ? ['--model', options.model] : []),
  ];
  const { command, args: finalArgs, shell } = spawnArgs(options.binary, args);

  return new Promise((resolve) => {
    const child = spawn(command, finalArgs, { cwd: files.dir, shell, windowsHide: true });
    let stdout = '';
    let stderr = '';
    const finish = (result: ClaudeRunResult) => {
      clearTimeout(timer);
      fs.rmSync(files.dir, { recursive: true, force: true });
      resolve(result);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish({ ok: false, summary: 'Claude did not finish within 3 minutes.' });
    }, TIMEOUT_MS);

    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', (err) => finish({ ok: false, summary: err.message }));
    child.on('close', (code) => {
      const result = parseResult(stdout);
      if (code !== 0 && result.ok) {
        finish({ ok: false, summary: stderr.trim() || `Claude exited with code ${code}.` });
      } else {
        finish(result);
      }
    });
    child.stdin.end(options.userPrompt);
  });
}
