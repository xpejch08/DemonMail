import { ComponentRegistry, ExtensionRegistry, WorkspaceStore } from 'mailspring-exports';
import { senderCategoryStore } from './sender-category-store';
import * as AccountSidebarExtension from './sidebar-extension';
import NewSenderNotification from './new-sender-notif';
import { SenderBucketBar } from './sender-bucket-bar';
import { ArchiveAllButton } from './archive-all-button';

export function activate() {
  senderCategoryStore.activate();
  ExtensionRegistry.AccountSidebar.register(AccountSidebarExtension);
  ComponentRegistry.register(NewSenderNotification, {
    location: WorkspaceStore.Sheet.Global.Footer,
  });
  ComponentRegistry.register(SenderBucketBar, { role: 'MessageListHeaders' });
  ComponentRegistry.register(ArchiveAllButton, {
    location: WorkspaceStore.Location.ThreadList.Toolbar,
  });
}

export function deactivate() {
  ExtensionRegistry.AccountSidebar.unregister(AccountSidebarExtension);
  ComponentRegistry.unregister(NewSenderNotification);
  ComponentRegistry.unregister(SenderBucketBar);
  ComponentRegistry.unregister(ArchiveAllButton);
}
