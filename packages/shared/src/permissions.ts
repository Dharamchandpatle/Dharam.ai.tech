/** Legacy publishing and import-management grants retain the narrower operations they previously authorized. */
const inherited: Record<string, string> = { 'job:approve': 'job:publish', 'job:reject': 'job:publish',
  'import:import': 'import:update', 'import:reject': 'import:approve' };
export function hasPermission(granted: readonly string[] | undefined, permission: string): boolean {
  const keys = new Set(granted);
  return keys.has('*:manage') || keys.has(permission) || keys.has(permission.split(':')[0] + ':manage') || keys.has(inherited[permission] ?? '');
}
