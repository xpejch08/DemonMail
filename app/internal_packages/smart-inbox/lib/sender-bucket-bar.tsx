import React from 'react';
import { localized, AccountStore, Message, Thread } from 'mailspring-exports';
import { senderCategoryStore } from './sender-category-store';
import { SmartInboxBucket, threadSmartInboxBucket } from '../../../src/flux/models/smart-inbox';
import { domainKey, normalizeEmail } from './classify';

const CHOICES: { bucket: SmartInboxBucket; icon: string; label: () => string }[] = [
  { bucket: 'wanted', icon: '★', label: () => localized('Wanted') },
  { bucket: 'newsletter', icon: '✉', label: () => localized('Newsletter') },
  { bucket: 'notification', icon: '◉', label: () => localized('Notification') },
  { bucket: 'hidden', icon: '⦸', label: () => localized('Hidden') },
];

interface Props {
  thread?: Thread;
  messages?: Message[];
}

interface State {
  wholeDomain: boolean;
  version: number;
}

// The person to file is whoever wrote the latest incoming message. Thread
// participants also include every recipient, so the first "other"
// participant is often a colleague on CC, not the sender.
function latestIncomingSender(messages: Message[] = []) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    const from = message.from && message.from[0];
    if (!message.draft && from && from.email && !AccountStore.accountForEmail(from.email)) {
      return { email: normalizeEmail(from.email), name: from.name || '' };
    }
  }
  return null;
}

/**
 * Sits at the top of the reading pane: who sent this, which Smart Inbox
 * bucket they land in, and one click to change it. Unfiled senders get a
 * highlighted variant that asks for a decision.
 */
export class SenderBucketBar extends React.Component<Props, State> {
  static displayName = 'SenderBucketBar';
  static containerRequired = false;

  _unlisten: () => void;

  state: State = { wholeDomain: false, version: 0 };

  componentDidMount() {
    this._unlisten = senderCategoryStore.listen(() =>
      this.setState({ version: this.state.version + 1 })
    );
  }

  componentDidUpdate(prevProps: Props) {
    if (prevProps.thread?.id !== this.props.thread?.id && this.state.wholeDomain) {
      this.setState({ wholeDomain: false });
    }
  }

  componentWillUnmount() {
    this._unlisten();
  }

  render() {
    const { thread, messages } = this.props;
    const sender = latestIncomingSender(messages);
    if (!thread || !sender) {
      return <span />;
    }
    const remembered = senderCategoryStore.lookup(sender.email);
    const current = remembered || threadSmartInboxBucket(thread);
    const isNew = !remembered;
    const domain = domainKey(sender.email);
    const { wholeDomain } = this.state;
    const choose = (bucket: SmartInboxBucket) =>
      senderCategoryStore.fileSender([thread], sender.email, bucket, wholeDomain);

    return (
      <div
        className={`sender-bucket-bar ${isNew ? 'is-new' : ''}`}
        role="region"
        aria-label={localized('Sender filing')}
      >
        <div className="sender-bucket-who">
          <div className="sender-bucket-hint">
            {isNew ? localized('New sender — file them') : localized('Filed as')}
          </div>
          <div className="sender-bucket-name" title={sender.email}>
            {sender.name || sender.email}
          </div>
          {domain && (
            <button
              type="button"
              className={`sender-bucket-domain ${wholeDomain ? 'on' : ''}`}
              title={localized('Apply the choice to everyone at %@', domain.slice(1))}
              onClick={() => this.setState({ wholeDomain: !wholeDomain })}
            >
              {wholeDomain ? '✓ ' : '+ '}
              {localized('everyone at %@', domain.slice(1))}
            </button>
          )}
        </div>
        <div className="sender-bucket-choices" role="radiogroup">
          {CHOICES.map((choice) => {
            const selected = !isNew && current === choice.bucket;
            return (
              <button
                key={choice.bucket}
                type="button"
                role="radio"
                aria-checked={selected}
                title={choice.label()}
                className={`sender-bucket-choice bucket-${choice.bucket} ${
                  selected ? 'selected' : ''
                }`}
                onClick={() => choose(choice.bucket)}
              >
                <span className="sender-bucket-icon">{choice.icon}</span>
                <span className="sender-bucket-label">{choice.label()}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }
}
