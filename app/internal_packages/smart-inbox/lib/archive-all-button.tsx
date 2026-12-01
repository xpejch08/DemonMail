import React from 'react';
import {
  localized,
  Actions,
  DatabaseStore,
  FocusedPerspectiveStore,
  SmartInbox,
  TaskFactory,
  Thread,
} from 'mailspring-exports';
import { SmartInboxBucket } from '../../../src/flux/models/smart-inbox';

const CLEARABLE: SmartInboxBucket[] = ['newsletter', 'notification', 'hidden'];
const BATCH = 200;

function clearableBucket(): SmartInboxBucket | null {
  const perspective = FocusedPerspectiveStore.current() as any;
  const bucket: SmartInboxBucket | undefined = perspective && perspective.bucket;
  return bucket && CLEARABLE.includes(bucket) ? bucket : null;
}

async function threadsInBucket(bucket: SmartInboxBucket): Promise<Thread[]> {
  const perspective = FocusedPerspectiveStore.current() as any;
  const query = DatabaseStore.findAll<Thread>(Thread)
    .where([Thread.attributes.categories.containsAny(perspective.categories().map((c) => c.id))])
    .where({ inAllMail: true });
  SmartInbox.applySmartInboxMatcher(query, bucket);
  return query;
}

/**
 * "Archive all" for the bulk buckets (newsletters, notifications, hidden):
 * one click, one confirmation with the count, everything leaves the inbox.
 * Archiving keeps the mail in All Mail and goes through the normal undo.
 */
export class ArchiveAllButton extends React.Component<
  Record<string, unknown>,
  { bucket: SmartInboxBucket | null; busy: boolean }
> {
  static displayName = 'ArchiveAllButton';
  static containerRequired = false;

  _unlisten: () => void;

  state = { bucket: clearableBucket(), busy: false };

  componentDidMount() {
    this._unlisten = FocusedPerspectiveStore.listen(() =>
      this.setState({ bucket: clearableBucket() })
    );
  }

  componentWillUnmount() {
    this._unlisten();
  }

  _onClick = async () => {
    const { bucket } = this.state;
    if (!bucket || this.state.busy) return;
    this.setState({ busy: true });
    try {
      const all = await threadsInBucket(bucket);
      // Never sweep a real conversation that was filed here by mistake:
      // starred threads and threads you have written in stay put.
      const threads = all.filter((t) => !t.starred && !t.lastMessageSentTimestamp?.getTime());
      const kept = all.length - threads.length;
      if (threads.length === 0) return;
      const name = (FocusedPerspectiveStore.current() as any).name;
      const keptNote = kept
        ? localized('%@ starred or replied-to conversations are kept.', kept) + ' '
        : '';
      const response = require('@electron/remote').dialog.showMessageBoxSync({
        type: 'question',
        message: localized('Archive all %@ conversations in %@?', threads.length, name),
        detail:
          keptNote +
          localized('They leave the inbox but stay in All Mail. You can undo right after.'),
        buttons: [localized('Archive all'), localized('Cancel')],
        defaultId: 0,
        cancelId: 1,
      });
      if (response !== 0) return;
      for (let i = 0; i < threads.length; i += BATCH) {
        const batch = threads.slice(i, i + BATCH);
        Actions.queueTasks(
          TaskFactory.tasksForArchiving({ threads: batch, source: 'Smart Inbox: Archive All' })
        );
      }
    } finally {
      this.setState({ busy: false });
    }
  };

  render() {
    if (!this.state.bucket) {
      return <span />;
    }
    return (
      <button
        type="button"
        tabIndex={-1}
        className="btn btn-toolbar smart-inbox-archive-all"
        title={localized('Archive every conversation in this folder')}
        disabled={this.state.busy}
        onClick={this._onClick}
      >
        {this.state.busy ? localized('Archiving…') : localized('Archive all')}
      </button>
    );
  }
}
