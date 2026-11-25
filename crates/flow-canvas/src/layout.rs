//! Laying a graph out by itself: layers downward along the flow (each node one step past its furthest parent), the
//! nodes of a layer ordered to keep edges short (barycentre sweeps), each layer centred horizontally. Enough for
//! workflows and pipelines; a cycle is laid out as if its closing edge weren't there.

use std::collections::{HashMap, HashSet};

use crate::{
    geometry::{Point, point},
    graph::{Graph, NodeId},
};

/// Spacing between layers and between nodes of one layer (canvas units).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spacing {
    pub layers: f32,
    pub nodes: f32,
}

impl Default for Spacing {
    fn default() -> Self {
        Self {
            layers: 64.,
            nodes: 40.,
        }
    }
}

/// Every node's position for a downward layered layout (top-left corners, the first layer at y = 0).
pub fn layered<N>(g: &Graph<N>, spacing: Spacing) -> Vec<(NodeId, Point)> {
    let ids: Vec<NodeId> = g.nodes().iter().map(|n| n.id().clone()).collect();
    let index: HashMap<&NodeId, usize> = ids.iter().enumerate().map(|(i, id)| (id, i)).collect();
    let mut children: Vec<Vec<usize>> = vec![Vec::new(); ids.len()];
    let mut parents: Vec<Vec<usize>> = vec![Vec::new(); ids.len()];
    for e in g.edges() {
        if let (Some(&s), Some(&t)) = (index.get(e.source()), index.get(e.target()))
            && s != t
        {
            children[s].push(t);
        }
    }
    // Drop the edges that close a cycle (found by a depth-first walk from each node in order).
    let mut state = vec![0u8; ids.len()]; // 0 new, 1 on the path, 2 done
    let mut kept: HashSet<(usize, usize)> = HashSet::new();
    for start in 0..ids.len() {
        visit(start, &children, &mut state, &mut kept);
    }
    for &(s, t) in &kept {
        parents[t].push(s);
    }
    let children: Vec<Vec<usize>> = (0..ids.len())
        .map(|s| {
            children[s]
                .iter()
                .copied()
                .filter(|t| kept.contains(&(s, *t)))
                .collect()
        })
        .collect();

    // Layers: longest path from a root.
    let mut layer = vec![0usize; ids.len()];
    for v in topological(&children, &parents) {
        for &c in &children[v] {
            layer[c] = layer[c].max(layer[v] + 1);
        }
    }
    let depth = layer.iter().copied().max().map_or(0, |m| m + 1);
    let mut rows: Vec<Vec<usize>> = vec![Vec::new(); depth];
    for v in 0..ids.len() {
        rows[layer[v]].push(v);
    }

    // Order: barycentre of the neighbours in the layer before, then after, twice.
    for _ in 0..2 {
        for l in 1..depth {
            order_by(&mut rows, l, l - 1, &parents);
        }
        for l in (0..depth.saturating_sub(1)).rev() {
            order_by(&mut rows, l, l + 1, &children);
        }
    }

    let mut out = Vec::with_capacity(ids.len());
    let mut flow = 0.;
    for row in &rows {
        let thickness = row.iter().map(|&v| g.nodes()[v].rect().size.height).fold(0., f32::max);
        let width: f32 = row.iter().map(|&v| g.nodes()[v].rect().size.width).sum::<f32>()
            + spacing.nodes * row.len().saturating_sub(1) as f32;
        let mut across = -width / 2.;
        for &v in row {
            let w = g.nodes()[v].rect().size.width;
            out.push((ids[v].clone(), point(across, flow)));
            across += w + spacing.nodes;
        }
        flow += thickness + spacing.layers;
    }
    out
}

fn visit(v: usize, children: &[Vec<usize>], state: &mut [u8], kept: &mut HashSet<(usize, usize)>) {
    if state[v] != 0 {
        return;
    }
    state[v] = 1;
    for &c in &children[v] {
        if state[c] != 1 {
            kept.insert((v, c));
            visit(c, children, state, kept);
        }
    }
    state[v] = 2;
}

fn topological(children: &[Vec<usize>], parents: &[Vec<usize>]) -> Vec<usize> {
    let mut waiting: Vec<usize> = parents.iter().map(Vec::len).collect();
    let mut ready: Vec<usize> = (0..children.len()).filter(|&v| waiting[v] == 0).rev().collect();
    let mut out = Vec::with_capacity(children.len());
    while let Some(v) = ready.pop() {
        out.push(v);
        for &c in children[v].iter().rev() {
            waiting[c] -= 1;
            if waiting[c] == 0 {
                ready.push(c);
            }
        }
    }
    out
}

/// Sorts layer `l` by the mean position of each node's neighbours in layer `by` (a node with none keeps its place).
fn order_by(rows: &mut [Vec<usize>], l: usize, by: usize, neighbours: &[Vec<usize>]) {
    let place: HashMap<usize, usize> = rows[by].iter().enumerate().map(|(i, &v)| (v, i)).collect();
    let mut keyed: Vec<(f32, usize)> = rows[l]
        .iter()
        .enumerate()
        .map(|(i, &v)| {
            let near: Vec<f32> = neighbours[v]
                .iter()
                .filter_map(|n| place.get(n))
                .map(|&p| p as f32)
                .collect();
            let key = if near.is_empty() {
                i as f32
            } else {
                near.iter().sum::<f32>() / near.len() as f32
            };
            (key, v)
        })
        .collect();
    keyed.sort_by(|a, b| a.0.total_cmp(&b.0));
    rows[l] = keyed.into_iter().map(|(_, v)| v).collect();
}

#[cfg(test)]
mod tests {
    use crate::{
        geometry::{Point, point, size},
        graph::{Edge, Graph, Node},
    };

    use super::{Spacing, layered};

    fn n(id: &'static str) -> Node<()> {
        Node::new(id, point(0., 0.), ()).size(size(100., 40.))
    }

    #[test]
    fn layers_follow_the_flow_and_centre_on_its_axis() {
        // a → b, a → c, b → d, c → d: a diamond.
        let g = Graph::new(
            vec![n("a"), n("b"), n("c"), n("d")],
            vec![
                Edge::new("1", "a", "b"),
                Edge::new("2", "a", "c"),
                Edge::new("3", "b", "d"),
                Edge::new("4", "c", "d"),
            ],
        );
        let at: std::collections::HashMap<String, Point> = layered(&g, Spacing::default())
            .into_iter()
            .map(|(id, p)| (id.as_str().to_string(), p))
            .collect();
        assert_eq!(at["a"], point(-50., 0.));
        assert_eq!(at["b"].y, 104.);
        assert_eq!(at["c"].y, 104.);
        assert_eq!((at["b"].x, at["c"].x), (-120., 20.)); // side by side, centred
        assert_eq!(at["d"], point(-50., 208.));
    }

    #[test]
    fn a_cycle_still_lays_out_downward() {
        let g = Graph::new(
            vec![n("a"), n("b"), n("c")],
            vec![
                Edge::new("1", "a", "b"),
                Edge::new("2", "b", "c"),
                Edge::new("3", "c", "a"),
            ],
        );
        let at = layered(
            &g,
            Spacing {
                layers: 50.,
                nodes: 10.,
            },
        );
        let ys: Vec<f32> = at.iter().map(|(_, p)| p.y).collect();
        assert_eq!(ys, vec![0., 90., 180.]);
        assert!(at.iter().all(|(_, p)| p.x == -50.));
    }
}
