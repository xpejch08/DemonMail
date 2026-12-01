import React from 'react';
import { localized } from 'mailspring-exports';
import AgentReplyStore from './agent-reply-store';
import { AgentPreset, DEFAULT_PRESETS } from './agent-prompt';

interface State {
  vaultPath: string;
  claudePath: string;
  model: string;
  presets: AgentPreset[];
}

export default class PreferencesAgentReply extends React.Component<Record<string, never>, State> {
  static displayName = 'PreferencesAgentReply';

  state: State = {
    vaultPath: AppEnv.config.get('core.agentReply.vaultPath') || '',
    claudePath: AppEnv.config.get('core.agentReply.claudePath') || '',
    model: AppEnv.config.get('core.agentReply.model') || '',
    presets: AgentReplyStore.presets(),
  };

  _setField = (key: 'claudePath' | 'model' | 'vaultPath', value: string) => {
    this.setState({ [key]: value } as Pick<State, typeof key>);
    AppEnv.config.set(`core.agentReply.${key}`, value.trim());
  };

  _savePresets = (presets: AgentPreset[]) => {
    this.setState({ presets });
    AppEnv.config.set('core.agentReply.presets', presets);
  };

  _updatePreset = (index: number, changes: Partial<AgentPreset>) => {
    this._savePresets(this.state.presets.map((p, i) => (i === index ? { ...p, ...changes } : p)));
  };

  _addPreset = () => {
    this._savePresets([
      ...this.state.presets,
      { id: `preset-${Date.now()}`, label: localized('New preset'), instruction: '' },
    ]);
  };

  _removePreset = (index: number) => {
    this._savePresets(this.state.presets.filter((_, i) => i !== index));
  };

  render() {
    const { claudePath, model, presets } = this.state;
    return (
      <div className="container-agent-reply">
        <section>
          <h6>{localized('Agent Reply')}</h6>
          <p>
            {localized(
              'The AI reply bar under the latest message asks Claude Code to draft a reply through the DemonMail MCP server. It can only read the thread and create a draft — nothing is sent.'
            )}
          </p>
          <label>{localized('Claude Code CLI path (empty = find automatically)')}</label>
          <input
            type="text"
            value={claudePath}
            placeholder="claude"
            onChange={(e) => this._setField('claudePath', e.target.value)}
          />
          <label>
            {localized('Obsidian vault (read for context, overviews and drafts logged to Daily)')}
          </label>
          <input
            type="text"
            value={this.state.vaultPath}
            placeholder={AgentReplyStore.vault() || '~/obsidian'}
            onChange={(e) => this._setField('vaultPath', e.target.value)}
          />
          <label>{localized('Model (empty = Claude Code default)')}</label>
          <input
            type="text"
            value={model}
            placeholder="sonnet"
            onChange={(e) => this._setField('model', e.target.value)}
          />
        </section>

        <section>
          <h6>{localized('Presets')}</h6>
          {presets.map((preset, index) => (
            <div key={preset.id} className="agent-reply-preset">
              <div className="agent-reply-preset-head">
                <input
                  type="text"
                  value={preset.label}
                  onChange={(e) => this._updatePreset(index, { label: e.target.value })}
                />
                <button className="btn" onClick={() => this._removePreset(index)}>
                  {localized('Remove')}
                </button>
              </div>
              <textarea
                rows={3}
                value={preset.instruction}
                onChange={(e) => this._updatePreset(index, { instruction: e.target.value })}
              />
            </div>
          ))}
          <div className="agent-reply-preset-actions">
            <button className="btn" onClick={this._addPreset}>
              {localized('Add preset')}
            </button>
            <button className="btn" onClick={() => this._savePresets(DEFAULT_PRESETS)}>
              {localized('Reset to defaults')}
            </button>
          </div>
        </section>
      </div>
    );
  }
}
