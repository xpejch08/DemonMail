import fs from 'fs';
import os from 'os';
import path from 'path';

// Writes into the user's Obsidian vault follow its rules: only under an
// emoji-prefixed ### heading, never inside the human "## 🗒️ Notes" prose, keyed
// by the RFC Message-ID (the only id that survives a DemonMail reindex), and
// idempotent - a second write for the same key replaces the line.

export const DRAFTS_HEADING = '### ✉️ Připravené drafty';
export const OVERVIEW_HEADING = '### 📨 Přehledy e-mailů';
const NOTES_HEADING = /^## .*Notes\s*$/m;

export function findVault(configured: string): string | null {
  const candidates = configured
    ? [configured]
    : [path.join(os.homedir(), 'obsidian'), path.join(os.homedir(), 'Documents', 'obsidian')];
  return candidates.find((dir) => fs.existsSync(path.join(dir, '.obsidian'))) || null;
}

export function localDate(date = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Puts `line` under `heading` in a markdown note. If a line containing `key`
 * already sits in that section it is replaced; otherwise the line is added at
 * the end of the section. A missing section is created right before the
 * "## … Notes" heading (or at the end of the note).
 */
export function upsertUnderHeading(
  content: string,
  heading: string,
  key: string,
  line: string,
  { onlyIfPresent = false } = {}
) {
  const lines = content.split('\n');
  const start = lines.findIndex((l) => l.trim() === heading);

  if (start === -1) {
    if (onlyIfPresent) return content;
    const block = `${heading}\n\n${line}\n`;
    const notes = content.search(NOTES_HEADING);
    if (notes === -1) {
      const sep = content.endsWith('\n') ? '\n' : '\n\n';
      return `${content}${sep}${block}`;
    }
    return `${content.slice(0, notes)}${block}\n${content.slice(notes)}`;
  }

  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^#{1,3} /.test(lines[i])) {
      end = i;
      break;
    }
  }
  const existing = lines.slice(start + 1, end).findIndex((l) => key && l.includes(key));
  if (existing !== -1) {
    lines[start + 1 + existing] = line;
    return lines.join('\n');
  }
  if (onlyIfPresent) return content;
  // Insert after the last non-blank line of the section.
  let insertAt = end;
  while (insertAt > start + 1 && lines[insertAt - 1].trim() === '') insertAt--;
  if (insertAt === start + 1) {
    lines.splice(start + 1, 0, '', line);
  } else {
    lines.splice(insertAt, 0, line);
  }
  return lines.join('\n');
}

function newDailyNote(date: string) {
  return [
    '---',
    'type: daily',
    'status: active',
    'source: demonmail-agent',
    `updated: ${date}`,
    'ai_generated: true',
    '---',
    '',
    `# 📅 ${date}`,
    '',
  ].join('\n');
}

export function writeToDaily(
  vault: string,
  heading: string,
  key: string,
  line: string,
  { onlyIfPresent = false } = {}
) {
  const date = localDate();
  const file = path.join(vault, 'Daily', `${date}.md`);
  if (onlyIfPresent && !fs.existsSync(file)) return null;
  const content = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : newDailyNote(date);
  const next = upsertUnderHeading(content, heading, key, line, { onlyIfPresent });
  if (next === content) return file;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next, 'utf8');
  return file;
}

export function oneLine(text: string, max = 220) {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}
