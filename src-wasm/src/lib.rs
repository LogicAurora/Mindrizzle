mod utils;

use std::collections::HashSet;

use js_sys::{Float64Array, Uint32Array};
use wasm_bindgen::prelude::*;

#[derive(Clone, Copy)]
struct Edge {
    coordinate: f64,
    start: f64,
    end: f64,
    index: u32,
    is_end: bool,
}

fn ordered_pair(first: u32, second: u32) -> (u32, u32) {
    if first < second {
        (first, second)
    } else {
        (second, first)
    }
}

fn collect_pairs(edges: &mut [Edge], tolerance: f64, pairs: &mut HashSet<(u32, u32)>) {
    edges.sort_by(|first, second| first.coordinate.total_cmp(&second.coordinate));
    for first_index in 0..edges.len() {
        let first = edges[first_index];
        let mut second_index = first_index + 1;
        while second_index < edges.len() {
            let second = edges[second_index];
            if second.coordinate - first.coordinate > tolerance {
                break;
            }
            if first.index != second.index
                && first.is_end != second.is_end
                && first.start.max(second.start) < first.end.min(second.end)
            {
                pairs.insert(ordered_pair(first.index, second.index));
            }
            second_index += 1;
        }
    }
}

#[wasm_bindgen]
pub fn adjacent_pairs(rectangles: Float64Array, tolerance: f64) -> Result<Uint32Array, JsValue> {
    if rectangles.length() % 4 != 0 {
        return Err(JsValue::from_str("矩形数据长度必须是 4 的倍数"));
    }
    if !tolerance.is_finite() || tolerance < 0.0 {
        return Err(JsValue::from_str("边缘容差必须是非负有限数"));
    }
    let mut values = vec![0.0; rectangles.length() as usize];
    rectangles.copy_to(&mut values);
    if values
        .chunks_exact(4)
        .any(|rect| rect.iter().any(|value| !value.is_finite()) || rect[2] < 0.0 || rect[3] < 0.0)
    {
        return Err(JsValue::from_str("矩形坐标必须有限且尺寸非负"));
    }
    let (mut vertical_edges, mut horizontal_edges) = edges_of(&values);
    let mut pairs = HashSet::new();
    collect_pairs(&mut vertical_edges, tolerance, &mut pairs);
    collect_pairs(&mut horizontal_edges, tolerance, &mut pairs);
    let mut pairs = pairs.into_iter().collect::<Vec<_>>();
    pairs.sort_unstable();
    let mut flattened = Vec::with_capacity(pairs.len() * 2);
    for (first, second) in pairs {
        flattened.extend([first, second]);
    }
    let output = Uint32Array::new_with_length(flattened.len() as u32);
    output.copy_from(&flattened);
    Ok(output)
}

fn edges_of(values: &[f64]) -> (Vec<Edge>, Vec<Edge>) {
    let edge_capacity = values.len() / 2;
    let mut vertical = Vec::with_capacity(edge_capacity);
    let mut horizontal = Vec::with_capacity(edge_capacity);
    for (index, rect) in values.chunks_exact(4).enumerate() {
        let [x, y, width, height] = [rect[0], rect[1], rect[2], rect[3]];
        vertical.push(Edge {
            coordinate: x,
            start: y,
            end: y + height,
            index: index as u32,
            is_end: false,
        });
        vertical.push(Edge {
            coordinate: x + width,
            start: y,
            end: y + height,
            index: index as u32,
            is_end: true,
        });
        horizontal.push(Edge {
            coordinate: y,
            start: x,
            end: x + width,
            index: index as u32,
            is_end: false,
        });
        horizontal.push(Edge {
            coordinate: y + height,
            start: x,
            end: x + width,
            index: index as u32,
            is_end: true,
        });
    }
    (vertical, horizontal)
}

#[wasm_bindgen(start)]
pub fn start() {
    utils::set_panic_hook();
}

#[cfg(test)]
mod tests {
    use super::{collect_pairs, edges_of, Edge};
    use std::collections::HashSet;

    #[test]
    fn finds_vertical_and_horizontal_contacts() {
        let rectangles = [
            0.0, 0.0, 10.0, 10.0, 10.0, 2.0, 4.0, 4.0, 2.0, 10.0, 4.0, 3.0,
        ];
        let (mut vertical, mut horizontal) = edges_of(&rectangles);
        let mut pairs = HashSet::new();

        collect_pairs(&mut vertical, 0.0, &mut pairs);
        collect_pairs(&mut horizontal, 0.0, &mut pairs);

        assert_eq!(pairs, HashSet::from([(0, 1), (0, 2)]));
    }

    #[test]
    fn finds_touching_edges_with_overlapping_spans() {
        let mut edges = [
            edge(0.0, 0.0, 10.0, 0, false),
            edge(0.5, 5.0, 15.0, 1, true),
            edge(1.0, 10.0, 20.0, 2, true),
        ];
        let mut pairs = HashSet::new();

        collect_pairs(&mut edges, 1.0, &mut pairs);

        assert_eq!(pairs, HashSet::from([(0, 1)]));
    }

    #[test]
    fn ignores_edges_without_opposing_sides_or_positive_overlap() {
        let mut edges = [
            edge(0.0, 0.0, 10.0, 0, false),
            edge(0.0, 2.0, 8.0, 1, false),
            edge(1.0, 10.0, 20.0, 2, true),
        ];
        let mut pairs = HashSet::new();

        collect_pairs(&mut edges, 1.0, &mut pairs);

        assert!(pairs.is_empty());
    }

    fn edge(coordinate: f64, start: f64, end: f64, index: u32, is_end: bool) -> Edge {
        Edge {
            coordinate,
            start,
            end,
            index,
            is_end,
        }
    }
}
