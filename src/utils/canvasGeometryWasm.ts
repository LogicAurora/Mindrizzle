import { adjacent_pairs } from '../../src-wasm/pkg/src_wasm.js';

export const adjacentPairsWasm = (rectangles: Float64Array, tolerance: number): Uint32Array =>
  adjacent_pairs(rectangles, tolerance);
