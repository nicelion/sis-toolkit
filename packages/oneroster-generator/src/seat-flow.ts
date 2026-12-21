// Each edge carries an integer number of seats. Reserve lower bounds, then
// route the resulting imbalances through spare capacity and reverse edges.
interface Edge {
  to: Node;
  remaining: number;
  reverse: Edge;
}
interface Node {
  balance: number;
  edges: Edge[];
}

export class SeatFlow {
  private nodes: Node[] = [];
  private relax: (() => void)[] = [];
  private fallback: (() => void)[] = [];
  private possible = true;

  node(): Node {
    const node = { balance: 0, edges: [] };
    this.nodes.push(node);
    return node;
  }

  connect(from: Node, to: Node, min: number, max = min, preferred = max) {
    if (max < min || min < 0) this.possible = false;
    from.balance -= min;
    to.balance += min;
    const first = Math.max(min, Math.min(max, preferred));
    const forward = { to, remaining: first - min } as Edge;
    const reverse = { to: from, remaining: 0, reverse: forward };
    forward.reverse = reverse;
    from.edges.push(forward);
    to.edges.push(reverse);
    if (first < max) this.relax.push(() => { forward.remaining += max - first; });
    return () => min + reverse.remaining;
  }

  // First try to meet every target, allowing spare seats above it. Only
  // return unused demand to the root when no augmenting path remains.
  demand(root: Node, node: Node, min: number, target: number, max: number) {
    this.connect(root, node, target, max, target);
    if (target > min) this.fallback.push(() => this.connect(node, root, 0, target - min));
  }

  solve() {
    if (!this.possible) return false;
    const source = this.node(), sink = this.node();
    let needed = 0;
    for (const node of this.nodes) {
      if (node.balance > 0) {
        this.connect(source, node, 0, node.balance);
        needed += node.balance;
      } else if (node.balance < 0) this.connect(node, sink, 0, -node.balance);
    }
    function augment(node: Node, amount: number, seen: Set<Node>): number {
      if (node === sink) return amount;
      seen.add(node);
      for (const edge of node.edges) {
        if (!edge.remaining || seen.has(edge.to)) continue;
        const used = augment(edge.to, Math.min(amount, edge.remaining), seen);
        if (!used) continue;
        edge.remaining -= used;
        edge.reverse.remaining += used;
        return used;
      }
      return 0;
    }
    for (const stage of [[], this.relax, this.fallback]) {
      for (const relax of stage) relax();
      while (needed) {
        const used = augment(source, needed, new Set());
        if (!used) break;
        needed -= used;
      }
      if (!needed) return true;
    }
    return false;
  }
}
