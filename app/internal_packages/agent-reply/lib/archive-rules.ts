// Pure rules for recording archived inbox mail in the vault (no Mailspring
// imports, so they can be unit tested).

export const ARCHIVE_HEADING = '### 🗄️ Archivováno z inboxu';

// Only the main inbox is worth remembering. Newsletters, notifications and
// hidden senders are noise by definition.
export const CAPTURED_BUCKETS = ['wanted', 'new'];

export type ArchiveKind = 'archive' | 'unarchive' | null;

// Archive is "remove the inbox label" on Gmail and "move to the archive
// folder" elsewhere; Undo queues the inverse.
export function archiveKind(task: any): ArchiveKind {
  const name = task && task.constructor && task.constructor.name;
  if (name === 'ChangeLabelsTask') {
    const add = task.labelsToAdd || [];
    const remove = task.labelsToRemove || [];
    if (add.length === 0 && remove.some((l) => l && l.role === 'inbox')) return 'archive';
    if (remove.length === 0 && add.some((l) => l && l.role === 'inbox')) return 'unarchive';
  }
  if (name === 'ChangeFolderTask') {
    const role = task.folder && task.folder.role;
    if (role === 'archive' || role === 'all') return 'archive';
    if (role === 'inbox') return 'unarchive';
  }
  return null;
}

export function archiveLine(
  entry: { sender: string; subject: string; snippet: string; account: string; id: string },
  restored = false
) {
  const base =
    `- **${entry.sender}** — „${entry.subject || '(bez předmětu)'}“` +
    (entry.snippet ? ` · ${entry.snippet}` : '') +
    ` · \`${entry.account}\` · \`${entry.id}\``;
  return restored ? `${base} · ↩︎ vráceno do inboxu` : base;
}
