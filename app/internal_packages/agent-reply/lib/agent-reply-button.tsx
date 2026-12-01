import React from 'react';
import ReactDOM from 'react-dom';
import { localized, Actions, Thread } from 'mailspring-exports';
import AgentReplyStore from './agent-reply-store';
import { AgentPreset } from './agent-prompt';

interface PopoverState {
  customInstruction: string;
  replyAll: boolean;
}

class AgentReplyPopover extends React.Component<{ thread: Thread }, PopoverState> {
  state: PopoverState = { customInstruction: '', replyAll: false };

  _run = (preset: AgentPreset | null) => {
    const { customInstruction, replyAll } = this.state;
    if (!preset && !customInstruction.trim()) return;
    Actions.closePopover();
    AgentReplyStore.draftReply(this.props.thread, {
      preset,
      customInstruction,
      replyType: replyAll ? 'reply-all' : 'reply',
    });
  };

  _onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      this._run(null);
    }
  };

  render() {
    const { customInstruction, replyAll } = this.state;
    return (
      <div className="agent-reply-popover">
        <div className="agent-reply-presets">
          {AgentReplyStore.presets().map((preset) => (
            <button
              key={preset.id}
              className="btn"
              title={preset.instruction}
              onClick={() => this._run(preset)}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <textarea
          autoFocus
          rows={3}
          placeholder={localized('Custom instruction (optional, ⌘↵ to run alone)')}
          value={customInstruction}
          onChange={(e) => this.setState({ customInstruction: e.target.value })}
          onKeyDown={this._onKeyDown}
        />
        <div className="agent-reply-footer">
          <label>
            <input
              type="checkbox"
              checked={replyAll}
              onChange={(e) => this.setState({ replyAll: e.target.checked })}
            />
            {localized('Reply all')}
          </label>
          <button
            className="btn btn-emphasis"
            disabled={!customInstruction.trim()}
            onClick={() => this._run(null)}
          >
            {localized('Draft')}
          </button>
        </div>
      </div>
    );
  }
}

export class AgentReplyButton extends React.Component<{ items: Thread[] }, { running: boolean }> {
  static displayName = 'AgentReplyButton';
  static containerRequired = false;

  _unlisten: () => void;

  state = { running: this._isRunning() };

  componentDidMount() {
    this._unlisten = AgentReplyStore.listen(() => this.setState({ running: this._isRunning() }));
  }

  componentDidUpdate(prevProps: { items: Thread[] }) {
    if (prevProps.items !== this.props.items) {
      this.setState({ running: this._isRunning() });
    }
  }

  componentWillUnmount() {
    this._unlisten();
  }

  _thread(): Thread | null {
    const { items } = this.props;
    return items && items.length === 1 ? items[0] : null;
  }

  _isRunning() {
    const thread = this._thread();
    return !!thread && AgentReplyStore.isRunning(thread.id);
  }

  _onClick = (event: React.MouseEvent) => {
    event.stopPropagation();
    const thread = this._thread();
    if (!thread || this.state.running) return;
    const node = ReactDOM.findDOMNode(this) as HTMLElement;
    Actions.openPopover(<AgentReplyPopover thread={thread} />, {
      originRect: node.getBoundingClientRect(),
      direction: 'down',
    });
  };

  render() {
    if (!this._thread()) {
      return <span />;
    }
    const { running } = this.state;
    return (
      <button
        tabIndex={-1}
        className={`btn btn-toolbar agent-reply-button ${running ? 'running' : ''}`}
        title={
          running ? localized('Agent is drafting a reply…') : localized('Draft reply with agent')
        }
        onClick={this._onClick}
      >
        {running ? localized('Agent…') : localized('Agent')}
      </button>
    );
  }
}
