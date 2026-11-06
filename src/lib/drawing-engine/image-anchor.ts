/**
 * Laava Image Generation & Anchor Extraction Interface (Decision 2)
 * 
 * Strictly vector-based for now. This module defines the contract and interface
 * for future optional raster/diffusion generation, disabled behind a feature flag.
 */

import type { SceneAnchor } from './types.ts';

export const ENABLE_IMAGE_GENERATION = false; // Disabled strictly behind flag per Decision 2

export interface GeneratedImageSpec {
  prompt: string;
  panelId: string;
  bounds: { x: number; y: number; w: number; h: number };
  styleHint?: 'pencil-sketch' | 'ink-lineart' | 'blueprint';
  desiredAnchors?: string[];
}

export interface PlacedImageResult {
  imageUrl: string;
  bounds: { x: number; y: number; w: number; h: number };
  extractedAnchors: SceneAnchor[];
  confidenceScore: number;
}

/**
 * Interface contract for placing an external generated illustration
 */
export async function placeGeneratedImage(
  spec: GeneratedImageSpec
): Promise<PlacedImageResult | null> {
  if (!ENABLE_IMAGE_GENERATION) {
    // Contract disabled per Decision 2: Strictly vector-based
    return null;
  }

  // Placeholder for future provider integration
  return {
    imageUrl: '',
    bounds: spec.bounds,
    extractedAnchors: (spec.desiredAnchors || []).map((name, i) => ({
      id: `imgAnchor.${name}`,
      x: spec.bounds.x + spec.bounds.w * (0.2 + 0.6 * (i / Math.max(1, (spec.desiredAnchors || []).length))),
      y: spec.bounds.y + spec.bounds.h * 0.5,
      normal: { dx: 0, dy: -1 }
    })),
    confidenceScore: 0
  };
}
