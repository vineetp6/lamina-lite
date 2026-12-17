import type { Document, Id, Layer, Node } from './types';

/** Thrown when an operation references a missing id or would break scene invariants. */
export class SceneError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SceneError';
  }
}

type Container = Layer | Extract<Node, { type: 'group' }>;

/** Fields that can never be changed through `update`. */
const PROTECTED = new Set(['id', 'children', 'type']);

function isLayer(n: Node): n is Layer {
  return !('type' in n);
}

function isContainer(n: Node): n is Container {
  return isLayer(n) || n.type === 'group';
}

/**
 * Mutable scene store over a Document. Keeps an id index and a parent map in step
 * with the `children` lists (Req 2.4). Layers are children of the document root,
 * whose id is `null`.
 */
export class SceneStore {
  readonly document: Document;
  private readonly nodes = new Map<Id, Node>();
  private readonly parents = new Map<Id, Id | null>();

  constructor(document: Document) {
    this.document = document;
    for (const layer of document.layers) this.index(layer, null);
  }

  /** Returns the node with this id, or undefined. */
  get(id: Id): Node | undefined {
    return this.nodes.get(id);
  }

  has(id: Id): boolean {
    return this.nodes.has(id);
  }

  /** Parent id (`null` for a top-level Layer). Throws if `id` is missing. */
  parentOf(id: Id): Id | null {
    this.require(id);
    return this.parents.get(id)!;
  }

  /** Ordered children of a node, or of the document root when `parentId` is null. */
  childrenOf(parentId: Id | null): readonly Node[] {
    if (parentId === null) return this.document.layers;
    const parent = this.require(parentId);
    if (!isContainer(parent)) throw new SceneError(`Node ${parentId} cannot have children`);
    return parent.children;
  }

  /**
   * Inserts `node` (and its subtree) under `parentId` at `index` (default: end).
   * Top-level nodes must be Layers; Layers can only be top-level.
   */
  add(node: Node, parentId: Id | null, index?: number): void {
    const siblings = this.siblingsOf(parentId);
    if ((parentId === null) !== isLayer(node)) {
      throw new SceneError(parentId === null ? 'Only Layers can be top-level' : 'Layers cannot be nested');
    }
    const at = index ?? siblings.length;
    if (!Number.isInteger(at) || at < 0 || at > siblings.length) {
      throw new SceneError(`Index ${at} out of range`);
    }
    this.assertFresh(node);
    siblings.splice(at, 0, node);
    this.index(node, parentId);
  }

  /** Removes a node and its subtree; returns the removed node. */
  remove(id: Id): Node {
    const node = this.require(id);
    const siblings = this.siblingsOf(this.parents.get(id)!);
    siblings.splice(siblings.indexOf(node), 1);
    this.unindex(node);
    return node;
  }

  /** Moves a node to `newIndex` among its siblings, changing draw order. */
  reorder(id: Id, newIndex: number): void {
    const node = this.require(id);
    const siblings = this.siblingsOf(this.parents.get(id)!);
    if (!Number.isInteger(newIndex) || newIndex < 0 || newIndex >= siblings.length) {
      throw new SceneError(`Index ${newIndex} out of range`);
    }
    siblings.splice(siblings.indexOf(node), 1);
    siblings.splice(newIndex, 0, node);
  }

  /** Shallow-merges `patch` into a node. `id`, `type` and `children` cannot be patched. */
  update(id: Id, patch: Record<string, unknown>): void {
    const node = this.require(id);
    for (const key of Object.keys(patch)) {
      if (PROTECTED.has(key)) throw new SceneError(`Field "${key}" cannot be updated`);
    }
    Object.assign(node, patch);
  }

  /** Returns a list of consistency violations (empty when the store is sound). */
  checkConsistency(): string[] {
    const problems: string[] = [];
    const seen = new Set<Id>();
    const walk = (children: readonly Node[], parent: Id | null) => {
      for (const child of children) {
        if (seen.has(child.id)) problems.push(`Duplicate id ${child.id}`);
        seen.add(child.id);
        if (this.parents.get(child.id) !== parent) problems.push(`Parent mismatch for ${child.id}`);
        if (this.nodes.get(child.id) !== child) problems.push(`Index mismatch for ${child.id}`);
        if (isContainer(child)) walk(child.children, child.id);
      }
    };
    walk(this.document.layers, null);
    if (seen.size !== this.nodes.size || seen.size !== this.parents.size) problems.push('Stale index entries');
    return problems;
  }

  private require(id: Id): Node {
    const node = this.nodes.get(id);
    if (!node) throw new SceneError(`Node ${id} not found`);
    return node;
  }

  private siblingsOf(parentId: Id | null): Node[] {
    if (parentId === null) return this.document.layers;
    const parent = this.require(parentId);
    if (!isContainer(parent)) throw new SceneError(`Node ${parentId} cannot have children`);
    return parent.children;
  }

  private assertFresh(node: Node): void {
    const ids = new Set<Id>();
    const visit = (n: Node) => {
      if (this.nodes.has(n.id) || ids.has(n.id)) throw new SceneError(`Duplicate id ${n.id}`);
      ids.add(n.id);
      if (isContainer(n)) n.children.forEach(visit);
    };
    visit(node);
  }

  private index(node: Node, parentId: Id | null): void {
    this.nodes.set(node.id, node);
    this.parents.set(node.id, parentId);
    if (isContainer(node)) for (const c of node.children) this.index(c, node.id);
  }

  private unindex(node: Node): void {
    this.nodes.delete(node.id);
    this.parents.delete(node.id);
    if (isContainer(node)) for (const c of node.children) this.unindex(c);
  }
}
