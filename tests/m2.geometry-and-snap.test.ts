import { describe, expect, it } from 'vitest';
import { CompositeManager } from '../src/core/gameplay/compositeGroup';
import { extractNormalizedAlphaContour, scaleNormalizedContour } from '../src/core/geometry/contour';
import { offsetPolygonOutward } from '../src/core/geometry/haloOffset';
import { polygonArea, type Polygon } from '../src/core/geometry/types';
import { generateVoronoiShatter } from '../src/core/geometry/voronoiShatter';

function createCircleAlphaGrid(size: number, radiusRatio = 0.42): Uint8Array {
  const grid = new Uint8Array(size * size);
  const cx = size / 2;
  const cy = size / 2;
  const r = size * radiusRatio;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (Math.hypot(x - cx, y - cy) <= r) {
        grid[y * size + x] = 255;
      }
    }
  }
  return grid;
}

describe('M2: Contour, Voronoi Shatter & Topology Graph', () => {
  it('extracts closed normalized contour from circular alpha mask and returns null for opaque rect', () => {
    const opaque = new Uint8Array(64 * 64).fill(255);
    expect(extractNormalizedAlphaContour(opaque, 64, 64)).toBeNull();

    const circle = createCircleAlphaGrid(96, 0.4);
    const contour = extractNormalizedAlphaContour(circle, 96, 96);
    expect(contour).not.toBeNull();
    expect(contour!.length).toBeGreaterThanOrEqual(12);
    expect(contour!.length).toBeLessThanOrEqual(96);
    const scaled = scaleNormalizedContour(contour!, 400, 400);
    const expectedArea = Math.PI * (400 * 0.4) ** 2;
    const actualArea = polygonArea(scaled);
    expect(actualArea).toBeGreaterThan(expectedArea * 0.88);
    expect(actualArea).toBeLessThan(expectedArea * 1.12);
  });

  it('shatters rectangular and irregular porcelain shapes with connected topology graph', () => {
    // 1. Rectangular artwork (16 fragments)
    const rectShatter = generateVoronoiShatter({
      width: 400,
      height: 500,
      fragmentCount: 16,
      seed: 2026,
    });
    expect(rectShatter.fragments.length).toBeGreaterThanOrEqual(12);
    expect(rectShatter.sharedEdges.size).toBeGreaterThan(rectShatter.fragments.length - 1);

    // Check full graph connectivity via BFS
    const visited = new Set<number>([rectShatter.fragments[0].id]);
    const queue = [rectShatter.fragments[0].id];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const nb of rectShatter.adjacency.get(cur) ?? []) {
        if (!visited.has(nb)) {
          visited.add(nb);
          queue.push(nb);
        }
      }
    }
    expect(visited.size).toBe(rectShatter.fragments.length);

    // 2. Irregular circular porcelain plate (20 fragments)
    const circleMask = createCircleAlphaGrid(96, 0.42);
    const normContour = extractNormalizedAlphaContour(circleMask, 96, 96)!;
    const boundary = scaleNormalizedContour(normContour, 400, 400);
    const plateShatter = generateVoronoiShatter({
      width: 400,
      height: 400,
      fragmentCount: 20,
      seed: 42,
      boundary,
    });
    expect(plateShatter.fragments.length).toBeGreaterThanOrEqual(14);
    const sumArea = plateShatter.fragments.reduce((acc, f) => acc + f.area, 0);
    expect(sumArea).toBeGreaterThan(polygonArea(boundary) * 0.94);
  });

  it('expands polygon outward along positive-area normals', () => {
    const square: Polygon = [
      [100, 100],
      [200, 100],
      [200, 200],
      [100, 200],
    ];
    const expanded = offsetPolygonOutward(square, 15);
    expect(polygonArea(expanded)).toBeGreaterThan(100 * 100 * 1.5);
    // All vertices should lie outside [100, 200]
    for (const [x, y] of expanded) {
      expect(x <= 100 || x >= 200 || y <= 100 || y >= 200).toBe(true);
    }
  });
});

describe('M2: Corrected Snap Overlap Algorithm & Composite Groups', () => {
  const defaultSnapParams = {
    haloExpandRange: 15,
    snapOverlapThreshold: 0.7,
    allowRotation: false,
    rotationSnapToleranceDeg: 15,
  };

  it('scores 1.00 at exact aligned pose and rejects stacked overlap on top of neighbor', () => {
    const shatter = generateVoronoiShatter({
      width: 360,
      height: 360,
      fragmentCount: 12,
      seed: 99,
    });
    const manager = new CompositeManager(shatter, 15);
    const firstEdge = [...shatter.sharedEdges.values()][0];
    const idA = firstEdge.a;
    const idB = firstEdge.b;

    // Move all other pieces far away so we isolate A and B
    for (const g of manager.getAllGroups()) {
      if (g.groupId !== idA && g.groupId !== idB) {
        manager.setGroupTransform(g.groupId, 2000 + g.groupId * 200, 2000);
      }
    }

    // 1. Exact aligned pose -> matchScore = 1.00 -> snaps!
    manager.setGroupTransform(idA, 100, 100, 0);
    manager.setGroupTransform(idB, 100, 100, 0);
    const exactEval = manager.evaluateSnap(idA, defaultSnapParams);
    expect(exactEval.bestSnap).not.toBeNull();
    expect(exactEval.bestSnap!.targetGroupId).toBe(idB);
    expect(exactEval.bestSnap!.matchScore).toBeCloseTo(1.0, 5);

    // 2. Small offset (6px < 0.6 * D) -> snaps!
    manager.setGroupTransform(idA, 104, 103, 0);
    const nearEval = manager.evaluateSnap(idA, defaultSnapParams);
    expect(nearEval.bestSnap).not.toBeNull();

    // 3. Stacked directly on top of B's centroid -> MUST NOT snap (anti-stacking)
    const fragA = manager.fragmentsById.get(idA)!;
    const fragB = manager.fragmentsById.get(idB)!;
    const stackDx = fragB.centroid[0] - fragA.centroid[0];
    const stackDy = fragB.centroid[1] - fragA.centroid[1];
    manager.setGroupTransform(idA, 100 + stackDx, 100 + stackDy, 0);
    const stackedEval = manager.evaluateSnap(idA, defaultSnapParams);
    expect(stackedEval.bestSnap).toBeNull();
  });

  it('enforces rotation tolerance when allow_rotation is enabled', () => {
    const shatter = generateVoronoiShatter({
      width: 360,
      height: 360,
      fragmentCount: 10,
      seed: 77,
    });
    const manager = new CompositeManager(shatter, 15);
    const firstEdge = [...shatter.sharedEdges.values()][0];
    const idA = firstEdge.a;
    const idB = firstEdge.b;

    for (const g of manager.getAllGroups()) {
      if (g.groupId !== idA && g.groupId !== idB) {
        manager.setGroupTransform(g.groupId, 3000 + g.groupId * 200, 3000);
      }
    }

    const rotParams = { ...defaultSnapParams, allowRotation: true, rotationSnapToleranceDeg: 15 };
    manager.setGroupTransform(idB, 100, 100, 0);
    manager.setGroupTransform(idA, 100, 100, 0);

    // Rotate A by 45 degrees -> must NOT snap
    manager.rotateGroupAroundCentroid(idA, (45 * Math.PI) / 180);
    expect(manager.evaluateSnap(idA, rotParams).bestSnap).toBeNull();

    // Rotate A back by -45 degrees -> snaps!
    manager.rotateGroupAroundCentroid(idA, (-45 * Math.PI) / 180);
    const aligned = manager.evaluateSnap(idA, rotParams);
    expect(aligned.bestSnap).not.toBeNull();
    expect(aligned.bestSnap!.matchScore).toBeGreaterThan(0.95);
  });

  it('supports logical penetration through occluding pieces & full merge to 1 component under 1ms', () => {
    const shatter = generateVoronoiShatter({
      width: 500,
      height: 500,
      fragmentCount: 60,
      seed: 202612,
    });
    const manager = new CompositeManager(shatter, 15);
    expect(manager.groupCount).toBeGreaterThanOrEqual(45);

    // Benchmark single-frame snap evaluation across 60 fragments
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) {
      manager.evaluateSnap(shatter.fragments[0].id, defaultSnapParams);
    }
    const avgMs = (performance.now() - t0) / 20;
    expect(avgMs).toBeLessThan(1.0);

    // Test penetration: put an unrelated piece C at higher zIndex on top of B, A still snaps to B
    const edge = [...shatter.sharedEdges.values()][0];
    const groupB = manager.getGroup(edge.b)!;
    const occluder = manager
      .getAllGroups()
      .find((g) => g.groupId !== edge.a && g.groupId !== edge.b)!;
    manager.setGroupTransform(occluder.groupId, groupB.tx, groupB.ty, 0);
    manager.bringToFront(occluder.groupId);
    expect(occluder.zIndex).toBeGreaterThan(groupB.zIndex);

    const penEval = manager.evaluateSnap(edge.a, defaultSnapParams);
    expect(penEval.bestSnap).not.toBeNull();

    // Merge all pieces step by step until connected components = 1
    let safety = 0;
    while (!manager.isCleared && safety++ < 200) {
      const pair = manager.findUnmergedAdjacentPair();
      expect(pair).not.toBeNull();
      const res = manager.mergeGroups(pair!.groupA.groupId, pair!.groupB.groupId);
      expect(res).not.toBeNull();
    }
    expect(manager.groupCount).toBe(1);
    expect(manager.isCleared).toBe(true);
    expect(manager.getAllSealedSegments().length).toBeGreaterThan(0);
  });
});
