import type { SceneGraph, SceneEntity, ScenePanel, InvertibleCommand } from './types.ts';
import { compileSceneGraph } from './compiler.ts';

/**
 * Regenerates a single entity within an existing SceneGraph with an invertible command (Amendment B)
 */
export function regenerateElement(
  scene: SceneGraph,
  entityId: string,
  newSeed: number = Math.floor(Math.random() * 10000)
): { updatedScene: SceneGraph; command: InvertibleCommand } {
  const cloned = JSON.parse(JSON.stringify(scene)) as SceneGraph;
  let targetEntity: SceneEntity | null = null;
  let targetPanel: ScenePanel | null = null;

  for (const panel of cloned.panels) {
    const found = panel.entities.find((e: SceneEntity) => e.id === entityId);
    if (found) {
      targetEntity = found;
      targetPanel = panel;
      break;
    }
  }

  if (!targetEntity || !targetPanel) {
    throw new Error(`Entity "${entityId}" not found in SceneGraph`);
  }

  const previousEntity = JSON.parse(JSON.stringify(targetEntity));

  // Re-seed generator
  targetEntity.geometry.seed = newSeed;

  // Re-compile geometries and anchors
  compileSceneGraph(cloned);

  const command: InvertibleCommand = {
    id: `regen-${entityId}-${Date.now()}`,
    description: `Regenerate entity "${entityId}" with seed ${newSeed}`,
    do: (_s: SceneGraph) => cloned,
    undo: (s: SceneGraph) => {
      const rolledBack = JSON.parse(JSON.stringify(s)) as SceneGraph;
      for (const p of rolledBack.panels) {
        const idx = p.entities.findIndex((e: SceneEntity) => e.id === entityId);
        if (idx !== -1) {
          p.entities[idx] = previousEntity;
          break;
        }
      }
      return rolledBack;
    },
  };

  return { updatedScene: cloned, command };
}
