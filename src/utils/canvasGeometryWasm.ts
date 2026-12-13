import {
  adjacent_pairs,
  smooth_pressure_stroke,
  transform_annotation_points,
} from '../../src-wasm/pkg/src_wasm.js';

export const adjacentPairsWasm = (rectangles: Float64Array, tolerance: number): Uint32Array =>
  adjacent_pairs(rectangles, tolerance);

export const smoothPressureStrokeWasm = (points: Float64Array, smoothing: number): Float64Array =>
  smooth_pressure_stroke(points, smoothing);

export const transformAnnotationPointsWasm = (
  points: Float64Array,
  originX: number,
  originY: number,
  scaleX: number,
  scaleY: number,
  rotation: number,
  translateX: number,
  translateY: number,
): Float64Array =>
  transform_annotation_points(
    points,
    originX,
    originY,
    scaleX,
    scaleY,
    rotation,
    translateX,
    translateY,
  );
