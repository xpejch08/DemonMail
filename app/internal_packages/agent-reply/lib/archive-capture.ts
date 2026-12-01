import {
  Actions,
  AccountStore,
  DatabaseStore,
  Message,
  SmartInbox,
  Task,
  Thread,
} from 'mailspring-exports';
import { findVault, oneLine, writeToDaily } from './vault';
import {
  ARCHIVE_HEADING,
  CAPTURED_BUCKETS,
  ArchiveKind,
  archiveKind,
  archiveLine,
} from './archive-rules';

async function latestIncoming(thread: Thread) {
  const messages = await DatabaseStore.findAll<Message>(Message, { threadId: thread.id })
    .order(Message.attributes.date.descending())
    .limit(20);
  const real = messages.filter((m) => !m.draft);
  return (
    real.find((m) => m.from && m.from[0] && !AccountStore.accountForEmail(m.from[0].email)) ||
    real[0] ||
    null
  );
}

async function capture(task: Task, kind: ArchiveKind) {
  const vault = findVault(AppEnv.config.get('core.agentReply.vaultPath') || '');
  if (!vault) return;
  const ids: string[] = (task as any).threadIds || [];
  if (ids.length === 0) return;
  const threads = await DatabaseStore.modelify<Thread>(Thread, ids);
  for (const thread of threads) {
    if (!thread || !CAPTURED_BUCKETS.includes(SmartInbox.threadSmartInboxBucket(thread))) continue;
    const message = await latestIncoming(thread);
    if (!message || !message.headerMessageId) continue;
    const from = message.from && message.from[0];
    const account = AccountStore.accountForId(thread.accountId);
    const line = archiveLine(
      {
        sender: from ? from.name || from.email : 'neznámý odesílatel',
        subject: thread.subject,
        snippet: oneLine(thread.snippet || '', 160),
        account: account ? account.emailAddress : thread.accountId,
        id: message.headerMessageId,
      },
      kind === 'unarchive'
    );
    // An unarchive only updates a line that an archive wrote earlier today.
    writeToDaily(vault, ARCHIVE_HEADING, message.headerMessageId, line, {
      onlyIfPresent: kind === 'unarchive',
    });
  }
}

function onTasks(tasks: Task[]) {
  for (const task of tasks) {
    const kind = archiveKind(task);
    if (!kind) continue;
    capture(task, kind).catch((err) =>
      console.warn('[AgentReply] could not record the archive in the vault', err)
    );
  }
}

let unlisteners: Array<() => void> = [];

export function activateArchiveCapture() {
  unlisteners = [
    Actions.queueTask.listen((task: Task) => onTasks([task])),
    Actions.queueTasks.listen((tasks: Task[]) => onTasks(tasks || [])),
  ];
}

export function deactivateArchiveCapture() {
  unlisteners.forEach((u) => u());
  unlisteners = [];
}
