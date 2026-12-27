import type { CommitNode, GraphEdge, GraphRow } from '../types/index.js';

const PALETTE_SIZE = 6;

/**
 * Assigns topological lanes and parent edges to commits for GitKraken-style DAG rendering.
 * Expects commits in newest-first (topological) order.
 */
export function buildCommitGraph(commits: CommitNode[]): GraphRow[] {
  const rowByHash = new Map<string, number>();
  commits.forEach((c, idx) => rowByHash.set(c.hash, idx));

  // Each lane holds the commit hash it is currently expecting next
  const lanes: Array<string | null> = [];
  const laneColors: number[] = [];
  let nextColor = 0;

  const assignedLanes = new Map<string, { row: number; lane: number; colorIndex: number }>();

  const rows: GraphRow[] = commits.map((commit, row) => {
    // Find if an existing lane is expecting this commit
    let lane = lanes.findIndex((tip) => tip === commit.hash);
    let colorIndex: number;

    if (lane === -1) {
      // Allocate first free lane or append a new one
      const free = lanes.findIndex((tip) => tip === null);
      if (free !== -1) {
        lane = free;
      } else {
        lane = lanes.length;
        lanes.push(null);
        laneColors.push(0);
      }
      colorIndex = nextColor++ % PALETTE_SIZE;
      laneColors[lane] = colorIndex;
    } else {
      colorIndex = laneColors[lane];
    }

    // Clear any duplicate lanes that were also waiting on this same commit (merge convergence)
    for (let i = 0; i < lanes.length; i++) {
      if (i !== lane && lanes[i] === commit.hash) {
        lanes[i] = null;
      }
    }

    // First parent continues down the same lane; additional parents get their own lanes
    if (commit.parents.length > 0) {
      lanes[lane] = commit.parents[0];
      for (let pIdx = 1; pIdx < commit.parents.length; pIdx++) {
        const parentHash = commit.parents[pIdx];
        if (!lanes.includes(parentHash)) {
          const free = lanes.findIndex((tip) => tip === null);
          const pLane = free !== -1 ? free : lanes.length;
          if (free === -1) {
            lanes.push(parentHash);
            laneColors.push(nextColor++ % PALETTE_SIZE);
          } else {
            lanes[pLane] = parentHash;
            laneColors[pLane] = nextColor++ % PALETTE_SIZE;
          }
        }
      }
    } else {
      lanes[lane] = null;
    }

    assignedLanes.set(commit.hash, { row, lane, colorIndex });

    return {
      commit,
      row,
      lane,
      colorIndex,
      edges: [],
    };
  });

  // Populate edges using resolved row/lane positions
  for (const graphRow of rows) {
    const edges: GraphEdge[] = [];
    graphRow.commit.parents.forEach((parentHash, idx) => {
      const target = assignedLanes.get(parentHash);
      if (!target) return;
      edges.push({
        fromRow: graphRow.row,
        fromLane: graphRow.lane,
        toRow: target.row,
        toLane: target.lane,
        colorIndex: idx === 0 ? graphRow.colorIndex : target.colorIndex,
      });
    });
    graphRow.edges = edges;
  }

  return rows;
}
