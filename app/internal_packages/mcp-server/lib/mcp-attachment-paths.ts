import fs from 'fs';
import os from 'os';
import path from 'path';

// Which local files an MCP client may attach to a draft. A draft is not sent,
// but a prompt-injected agent could still try to stage secrets in one, so
// attachments are limited to ordinary files: inside the home folder or a temp
// folder, never inside a hidden folder (.ssh, .aws, .claude, .config ...) or
// ~/Library, and within the 25 MB that drafts allow.

export const MAX_ATTACHMENT_BYTES = 25 * 1000000;

export interface PathCheck {
  ok: boolean;
  reason?: string;
  realPath?: string;
  size?: number;
}

function allowedRoots(home: string) {
  return [home, os.tmpdir(), '/tmp', '/private/tmp', '/var/folders', '/private/var/folders'].map(
    (r) => path.resolve(r)
  );
}

function isInside(child: string, parent: string) {
  const rel = path.relative(parent, child);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// Pure part, so it can be unit tested without touching the disk.
export function judgeAttachmentPath(realPath: string, home: string): string | null {
  if (!path.isAbsolute(realPath)) return 'Attachment paths must be absolute.';
  const roots = allowedRoots(home);
  const root = roots.find((r) => isInside(realPath, r));
  if (!root) return 'Attachments must come from your home folder or a temp folder.';
  const rel = path.relative(root, realPath);
  if (rel.split(path.sep).some((part) => part.startsWith('.'))) {
    return 'Files in hidden folders or hidden files cannot be attached.';
  }
  if (root === path.resolve(home) && rel.split(path.sep)[0] === 'Library') {
    return 'Files under ~/Library cannot be attached.';
  }
  return null;
}

export function checkAttachmentPath(input: string, home = os.homedir()): PathCheck {
  if (!input || !path.isAbsolute(input)) {
    return { ok: false, reason: `'${input}': attachment paths must be absolute.` };
  }
  let realPath: string;
  try {
    // Resolve symlinks so a link in ~/Downloads cannot point at ~/.ssh.
    realPath = fs.realpathSync(input);
  } catch {
    return { ok: false, reason: `'${input}' does not exist.` };
  }
  const problem = judgeAttachmentPath(realPath, fs.realpathSync(home));
  if (problem) return { ok: false, reason: `'${input}': ${problem}` };
  const stat = fs.statSync(realPath);
  if (!stat.isFile()) return { ok: false, reason: `'${input}' is not a file.` };
  return { ok: true, realPath, size: stat.size };
}
