const MAX_ARRAY_ITEMS = 1_000;
const MAX_NODES = 10_000;
const MAX_DEPTH = 20;

export function hasBoundedStructure(...roots: unknown[]): boolean {
  const stack = roots.map((value) => ({ value, depth: 0 }));
  let nodes = 0;
  while (stack.length) {
    const { value, depth } = stack.pop()!;
    if (++nodes > MAX_NODES || depth > MAX_DEPTH || (Array.isArray(value) && value.length > MAX_ARRAY_ITEMS)) return false;
    if (value && typeof value === 'object' && !Buffer.isBuffer(value)) {
      for (const child of Object.values(value)) stack.push({ value: child, depth: depth + 1 });
    }
  }
  return true;
}
