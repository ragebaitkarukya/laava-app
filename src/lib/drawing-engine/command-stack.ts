/**
 * Invertible Command Stack for Drawing Actions (Amendment B & Item 7)
 * 
 * Supports undo/redo across:
 * - addEntity: Adds a technical primitive to a panel.
 * - updateEntity: Modifies geometric parameters, style, or position.
 * - removeEntity: Deletes an entity from a panel.
 * - regenerateEntity: Re-seeds a geometric generator in-place.
 */

import type { SceneGraph, SceneEntity, ScenePanel, InvertibleCommand } from './types.ts';
import { compileSceneGraph } from './compiler.ts';
import { solveSceneGraphLabels } from './validator.ts';

function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

function findEntityAndPanel(
  scene: SceneGraph,
  entityId: string,
  panelId?: string
): { panel: ScenePanel; entity: SceneEntity; index: number } | null {
  for (const panel of scene.panels) {
    if (panelId && panel.id !== panelId) continue;
    const index = panel.entities.findIndex((e) => e.id === entityId);
    if (index !== -1) {
      return { panel, entity: panel.entities[index], index };
    }
  }
  return null;
}

/**
 * 1. Add Entity Command
 */
export function createAddEntityCommand(panelId: string, entity: SceneEntity): InvertibleCommand {
  return {
    id: `add-entity-${entity.id}-${Date.now()}`,
    description: `Add entity "${entity.id}" to panel "${panelId}"`,
    do: (scene: SceneGraph) => {
      const next = deepClone(scene);
      const targetPanel = next.panels.find((p) => p.id === panelId) || next.panels[0];
      if (targetPanel) {
        targetPanel.entities.push(deepClone(entity));
        compileSceneGraph(next);
      }
      return solveSceneGraphLabels(next);
    },
    undo: (scene: SceneGraph) => {
      const next = deepClone(scene);
      const match = findEntityAndPanel(next, entity.id, panelId);
      if (match) {
        match.panel.entities.splice(match.index, 1);
        compileSceneGraph(next);
      }
      return solveSceneGraphLabels(next);
    },
  };
}

/**
 * 2. Update / Patch Entity Command
 */
export function createUpdateEntityCommand(
  panelId: string,
  entityId: string,
  patch: Partial<SceneEntity>
): InvertibleCommand {
  let previousState: SceneEntity | null = null;

  return {
    id: `update-entity-${entityId}-${Date.now()}`,
    description: `Update entity "${entityId}"`,
    do: (scene: SceneGraph) => {
      const next = deepClone(scene);
      const match = findEntityAndPanel(next, entityId, panelId);
      if (match) {
        if (!previousState) {
          previousState = deepClone(match.entity);
        }
        Object.assign(match.entity, deepClone(patch));
        compileSceneGraph(next);
      }
      return solveSceneGraphLabels(next);
    },
    undo: (scene: SceneGraph) => {
      const next = deepClone(scene);
      const match = findEntityAndPanel(next, entityId, panelId);
      if (match && previousState) {
        match.panel.entities[match.index] = deepClone(previousState);
        compileSceneGraph(next);
      }
      return solveSceneGraphLabels(next);
    },
  };
}

/**
 * 3. Remove Entity Command
 */
export function createRemoveEntityCommand(panelId: string, entityId: string): InvertibleCommand {
  let removedEntity: SceneEntity | null = null;
  let originalIndex = -1;

  return {
    id: `remove-entity-${entityId}-${Date.now()}`,
    description: `Remove entity "${entityId}"`,
    do: (scene: SceneGraph) => {
      const next = deepClone(scene);
      const match = findEntityAndPanel(next, entityId, panelId);
      if (match) {
        removedEntity = deepClone(match.entity);
        originalIndex = match.index;
        match.panel.entities.splice(match.index, 1);
        compileSceneGraph(next);
      }
      return solveSceneGraphLabels(next);
    },
    undo: (scene: SceneGraph) => {
      const next = deepClone(scene);
      const targetPanel = next.panels.find((p) => p.id === panelId) || next.panels[0];
      if (targetPanel && removedEntity) {
        const insertIdx = originalIndex >= 0 ? Math.min(originalIndex, targetPanel.entities.length) : targetPanel.entities.length;
        targetPanel.entities.splice(insertIdx, 0, deepClone(removedEntity));
        compileSceneGraph(next);
      }
      return solveSceneGraphLabels(next);
    },
  };
}

/**
 * 4. Regenerate Entity Command
 */
export function createRegenerateEntityCommand(
  panelId: string,
  entityId: string,
  newSeed: number = Math.floor(Math.random() * 100000)
): InvertibleCommand {
  let previousSeed = 42;

  return {
    id: `regen-entity-${entityId}-${Date.now()}`,
    description: `Regenerate entity "${entityId}" with seed ${newSeed}`,
    do: (scene: SceneGraph) => {
      const next = deepClone(scene);
      const match = findEntityAndPanel(next, entityId, panelId);
      if (match) {
        previousSeed = match.entity.geometry.seed ?? 42;
        match.entity.geometry.seed = newSeed;
        compileSceneGraph(next);
      }
      return solveSceneGraphLabels(next);
    },
    undo: (scene: SceneGraph) => {
      const next = deepClone(scene);
      const match = findEntityAndPanel(next, entityId, panelId);
      if (match) {
        match.entity.geometry.seed = previousSeed;
        compileSceneGraph(next);
      }
      return solveSceneGraphLabels(next);
    },
  };
}

/**
 * Stateful Command Stack Manager
 */
export class DrawingCommandStack {
  private undoStack: InvertibleCommand[] = [];
  private redoStack: InvertibleCommand[] = [];
  private maxHistory: number;

  constructor(maxHistory: number = 50) {
    this.maxHistory = maxHistory;
  }

  execute(command: InvertibleCommand, currentScene: SceneGraph): SceneGraph {
    const updatedScene = command.do(currentScene);
    this.undoStack.push(command);
    if (this.undoStack.length > this.maxHistory) {
      this.undoStack.shift();
    }
    this.redoStack = []; // Clear redo stack on new action
    return updatedScene;
  }

  undo(currentScene: SceneGraph): SceneGraph | null {
    const command = this.undoStack.pop();
    if (!command) return null;
    const updatedScene = command.undo(currentScene);
    this.redoStack.push(command);
    return updatedScene;
  }

  redo(currentScene: SceneGraph): SceneGraph | null {
    const command = this.redoStack.pop();
    if (!command) return null;
    const updatedScene = command.do(currentScene);
    this.undoStack.push(command);
    return updatedScene;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  clear() {
    this.undoStack = [];
    this.redoStack = [];
  }
}
