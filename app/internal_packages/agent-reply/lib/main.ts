import { ComponentRegistry, PreferencesUIStore, localized } from 'mailspring-exports';
import { AgentReplyButton } from './agent-reply-button';

let preferencesTab: any = null;

export function activate() {
  ComponentRegistry.register(AgentReplyButton, { role: 'ThreadActionsToolbarButton' });

  preferencesTab = new PreferencesUIStore.TabItem({
    tabId: 'Agent Reply',
    displayName: localized('Agent Reply'),
    componentClassFn: () => require('./preferences-agent-reply').default,
    order: 11,
  });
  PreferencesUIStore.registerPreferencesTab(preferencesTab);
}

export function deactivate() {
  ComponentRegistry.unregister(AgentReplyButton);
  if (preferencesTab) {
    PreferencesUIStore.unregisterPreferencesTab(preferencesTab.sectionId);
    preferencesTab = null;
  }
}
