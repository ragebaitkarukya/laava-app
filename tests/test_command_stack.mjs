import assert from 'assert';
import {
  createAddEntityCommand,
  createUpdateEntityCommand,
  createRemoveEntityCommand,
  createRegenerateEntityCommand,
  DrawingCommandStack,
} from '../src/lib/drawing-engine/command-stack.ts';

const baseScene = {
  id: 'test-scene',
  version: '2.0-scenegraph',
  title: 'Test Scene',
  subtitle: 'Undo/Redo Verification',
  viewBox: '0 0 640 400',
  theme: {
    paper: '#FAF7F0',
    inkPrimary: '#1F2937',
    inkSecondary: '#4B5563',
    inkAccent: '#C45E3B',
    inkPurple: '#6D28D9',
    gridColor: '#E5E7EB',
    dotGrid: true,
  },
  panels: [
    {
      id: 'panel-0',
      title: 'Main Panel',
      coordinateSpace: 'pixel',
      entities: [
        {
          id: 'ent-1',
          type: 'polygon',
          panelId: 'panel-0',
          geometry: { generator: 'shapePolygon', params: { points: [[0, 0], [10, 0], [10, 10]] }, seed: 42 },
          style: { stroke: '#1F2937', strokeWidth: 2, fill: 'none' },
          anchors: [],
        },
      ],
      labels: [],
      constraints: [],
    },
  ],
  handwrittenNotes: ['Test note'],
};

console.log('Testing DrawingCommandStack & Invertible Commands (Item 7)...');

const stack = new DrawingCommandStack();
let current = baseScene;

// 1. Add Entity
const newEntity = {
  id: 'ent-2',
  type: 'blob',
  panelId: 'panel-0',
  geometry: { generator: 'closedOrganicBlob', params: { center: { x: 100, y: 100 }, radius: 30 }, seed: 99 },
  style: { stroke: '#059669', strokeWidth: 2, fill: 'none' },
  anchors: [],
};

const addCmd = createAddEntityCommand('panel-0', newEntity);
current = stack.execute(addCmd, current);
assert.strictEqual(current.panels[0].entities.length, 2, 'Should have 2 entities after add');
assert.strictEqual(current.panels[0].entities[1].id, 'ent-2');

// Undo Add
current = stack.undo(current);
assert.strictEqual(current.panels[0].entities.length, 1, 'Should have 1 entity after undo add');
assert.strictEqual(current.panels[0].entities[0].id, 'ent-1');

// Redo Add
current = stack.redo(current);
assert.strictEqual(current.panels[0].entities.length, 2, 'Should have 2 entities after redo add');

// 2. Update Entity
const updateCmd = createUpdateEntityCommand('panel-0', 'ent-2', { style: { stroke: '#EF4444', strokeWidth: 4, fill: '#FEE2E2' } });
current = stack.execute(updateCmd, current);
assert.strictEqual(current.panels[0].entities[1].style.stroke, '#EF4444', 'Should have updated stroke color');

// Undo Update
current = stack.undo(current);
assert.strictEqual(current.panels[0].entities[1].style.stroke, '#059669', 'Should have restored original stroke color');

// 3. Regenerate Entity
const regenCmd = createRegenerateEntityCommand('panel-0', 'ent-2', 77777);
current = stack.execute(regenCmd, current);
assert.strictEqual(current.panels[0].entities[1].geometry.seed, 77777, 'Should have new seed');

// Undo Regenerate
current = stack.undo(current);
assert.strictEqual(current.panels[0].entities[1].geometry.seed, 99, 'Should have restored previous seed');

// 4. Remove Entity
const removeCmd = createRemoveEntityCommand('panel-0', 'ent-2');
current = stack.execute(removeCmd, current);
assert.strictEqual(current.panels[0].entities.length, 1, 'Should have 1 entity after remove');

// Undo Remove
current = stack.undo(current);
assert.strictEqual(current.panels[0].entities.length, 2, 'Should have restored removed entity');
assert.strictEqual(current.panels[0].entities[1].id, 'ent-2');

console.log('✓ All Invertible Command Stack tests passed successfully!');
