use super::{Point, XY};

pub(super) fn hull(points: &[Point]) -> Vec<XY> {
    fn half(points: impl Iterator<Item = XY>) -> Vec<XY> {
        let mut edge: Vec<XY> = Vec::new();
        for [x, y] in points {
            while let [.., [ax, ay], [bx, by]] = edge.as_slice() {
                if (bx - ax) * (y - ay) - (by - ay) * (x - ax) > 0.0 {
                    break;
                }
                edge.pop();
            }
            edge.push([x, y]);
        }
        edge.pop();
        edge
    }
    let mut sorted: Vec<_> = points.iter().map(|p| p.xy()).collect();
    sorted.sort_by(|a, b| a[0].total_cmp(&b[0]).then(a[1].total_cmp(&b[1])));
    let mut edge = half(sorted.iter().copied());
    edge.extend(half(sorted.into_iter().rev()));
    edge
}

pub(super) fn mesh(hull: &[XY], predict: impl Fn(XY) -> f64) -> Vec<[Point; 3]> {
    let [rx, ry] = hull[0];
    let divisions = ((5500.0 / (hull.len() - 2) as f64).sqrt() as usize).clamp(2, 48);
    let mut triangles = Vec::new();
    for edge in hull[1..].windows(2) {
        let [a, b] = [edge[0], edge[1]];
        let rows: Vec<Vec<_>> = (0..=divisions)
            .map(|i| {
                (0..=divisions - i)
                    .map(|j| {
                        let x = rx
                            + ((a[0] - rx) * i as f64 + (b[0] - rx) * j as f64) / divisions as f64;
                        let y = ry
                            + ((a[1] - ry) * i as f64 + (b[1] - ry) * j as f64) / divisions as f64;
                        Point {
                            x,
                            y,
                            z: predict([x, y]),
                        }
                    })
                    .collect()
            })
            .collect();
        for i in 0..divisions {
            for j in 0..(divisions - i) {
                triangles.push([rows[i][j], rows[i + 1][j], rows[i][j + 1]]);
                if i + j + 1 < divisions {
                    triangles.push([rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]]);
                }
            }
        }
    }
    triangles
}
