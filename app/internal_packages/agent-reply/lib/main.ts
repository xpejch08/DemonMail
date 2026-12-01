import { ComponentRegistry, PreferencesUIStore, localized } from 'mailspring-exports';
import { AgentReplyBar } from './agent-reply-bar';

let preferencesTab: any = null;

export function activate() {
  ComponentRegistry.register(AgentReplyBar, { role: 'MessageFooterStatus' });

  preferencesTab = new PreferencesUIStore.TabItem({
    tabId: 'Agent Reply',
    displayName: localized('Agent Reply'),
    componentClassFn: () => require('./preferences-agent-reply').default,
    order: 11,
  });
  PreferencesUIStore.registerPreferencesTab(preferencesTab);
}

export function deactivate() {
  ComponentRegistry.unregister(AgentReplyBar);
  if (preferencesTab) {
    PreferencesUIStore.unregisterPreferencesTab(preferencesTab.sectionId);
    preferencesTab = null;
  }
}
