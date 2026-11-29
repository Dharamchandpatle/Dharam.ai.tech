/**
 * Whether a permission set grants `permission` (`resource:action`). `*:manage` grants everything, and `resource:manage`
 * grants every action on that resource. Routes and services share this one rule, so they cannot disagree.
 */
export function hasPermission(granted: readonly string[] | undefined, permission: string): boolean {
  const set = new Set(granted ?? []);
  if (set.has('*:manage')) return true;
  return set.has(permission) || set.has(`${permission.split(':')[0]}:manage`);
}
