import { ComponentRegistry, WorkspaceStore } from 'mailspring-exports';
import BattleStore from './battle-store';
import SpaceBattle from './space-battle';

export function activate() {
  WorkspaceStore.defineSheet(
    'SpaceBattle',
    {},
    {
      list: ['SpaceBattle'],
      split: ['SpaceBattle'],
      splitVertical: ['SpaceBattle'],
    }
  );
  ComponentRegistry.register(SpaceBattle, { location: WorkspaceStore.Location.SpaceBattle });
  if (AppEnv.isMainWindow()) {
    BattleStore.activate();
  }
}

export function deactivate() {
  ComponentRegistry.unregister(SpaceBattle);
}
