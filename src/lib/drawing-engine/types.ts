/**
 * Laava Scene Graph & Drawing DSL Type Definitions
 * 
 * Defines the retained scene graph, semantic panels, generic technical primitives,
 * anchor point bindings, layout constraints, and streamable NDJSON drawing actions.
 */

export const SCENE_GRAPH_VERSION = '2.0-scenegraph';

export interface SceneTheme {
  paper: string;
  inkPrimary: string;
  inkSecondary: string;
  inkAccent: string;
  inkPurple: string;
  gridColor: string;
  dotGrid: boolean;
}

export interface SceneAnchor {
  id: string; // e.g., 'hub.center', 'conduit.terminal', 'plot.peak', 'node.east'
  x: number;
  y: number;
  normal?: { dx: number; dy: number }; // Direction normal for clean leader line projection
  name?: string;
}

export type PreferredSide = 'top' | 'bottom' | 'left' | 'right' | 'auto';

export interface SceneLabel {
  id: string;
  text: string;
  isMath?: boolean;
  latex?: string;
  targetAnchorId: string;
  preferredSide: PreferredSide;
  fontSize: number; // Must be >= 12px
  color?: string;
  halo?: boolean;
  computedPlacement?: {
    x: number;
    y: number;
    textAnchor: 'start' | 'middle' | 'end';
    bbox: { minX: number; minY: number; maxX: number; maxY: number; w: number; h: number };
    leaderPath?: string; // e.g., M x1 y1 L x2 y2
  };
}

export interface EntityStyle {
  stroke?: string;
  strokeWidth: number;
  strokeDasharray?: string;
  strokeLinecap?: 'round' | 'square' | 'butt';
  strokeLinejoin?: 'round' | 'miter' | 'bevel';
  fill?: string;
  fillOpacity?: number;
  roughness?: number; // 0 for geometric, 1 for freehand jitter
}

export interface GenericGeometryParams {
  generator:
    | 'branchingTree'
    | 'segmentedTubeAlongPath'
    | 'closedOrganicBlob'
    | 'layeredMembraneAlongPath'
    | 'functionPlot'
    | 'gear'
    | 'coil'
    | 'shapePolygon'
    | 'shapeBox'
    | 'connector'
    | 'rightAngleMarker'
    | 'diagramLayout'
    | 'dimensionLine'
    | 'angleArc'
    | 'orthogonalEdge'
    | 'customPath';
  params: Record<string, any>;
  seed?: number;
}

export interface SceneEntity {
  id: string;
  type: string; // Semantic role, e.g., 'generator-blob', 'segmented-body', 'plot-curve', 'flow-node'
  panelId: string;
  parentId?: string;
  geometry: GenericGeometryParams;
  style: EntityStyle;
  anchors: SceneAnchor[];
  hidden?: boolean; // For quiz mode / step scrubbing
  renderedPaths?: { d: string; style?: Partial<EntityStyle> }[];
  metadata?: Record<string, any>;
}

export interface SceneConstraint {
  id: string;
  type: 'tangent' | 'coincident' | 'perpendicular' | 'equal-length' | 'offset' | 'snapped';
  anchorA: string;
  anchorB: string;
  value?: number;
}

export interface PanelDomain {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  xUnit?: string;
  yUnit?: string;
}

export interface PanelTimeVariable {
  current: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  label?: string;
}

export interface ScenePanel {
  id: string;
  title?: string;
  rect: { x: number; y: number; w: number; h: number }; // Pixel coordinate bounding box within canvas
  coordinateSpace: 'pixel' | 'linear' | 'log' | 'polar';
  domain?: PanelDomain;
  timeVariable?: PanelTimeVariable;
  entities: SceneEntity[];
  labels: SceneLabel[];
  constraints: SceneConstraint[];
  viewBox?: string;
}

export interface SceneGraph {
  id: string;
  version: string; // '2.0-scenegraph'
  title: string;
  subtitle: string;
  viewBox: string; // default: '0 0 640 400'
  theme: SceneTheme;
  panels: ScenePanel[];
  handwrittenNotes: string[];
  marginDoodle?: string;
  clarification?: {
    question: string;
    options: string[];
  } | null;
  metadata?: {
    createdAt?: string;
    domain?: string;
    twoStageConfidence?: number;
  };
}

/**
 * Streamable NDJSON Action format for progressive real-time rendering (Amendment B)
 */
export type DrawingAction =
  | { action: 'setMetadata'; title: string; subtitle: string; domain?: string }
  | { action: 'createPanel'; panel: Omit<ScenePanel, 'entities' | 'labels' | 'constraints'> }
  | { action: 'addEntity'; panelId: string; entity: SceneEntity }
  | { action: 'addLabel'; panelId: string; label: SceneLabel }
  | { action: 'addConstraint'; panelId: string; constraint: SceneConstraint }
  | { action: 'updateTime'; panelId: string; time: number }
  | { action: 'patchEntity'; panelId: string; entityId: string; patch: Partial<SceneEntity> }
  | { action: 'removeEntity'; panelId: string; entityId: string }
  | { action: 'complete'; handwrittenNotes: string[]; marginDoodle?: string; clarification?: any };

/**
 * Invertible command for undo/redo and live editing
 */
export interface InvertibleCommand {
  id: string;
  description: string;
  do: (scene: SceneGraph) => SceneGraph;
  undo: (scene: SceneGraph) => SceneGraph;
}
