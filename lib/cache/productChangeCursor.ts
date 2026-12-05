const cursors = new Map<string, number>();
const keyFor = (branchId?: string) => branchId || 'all';

export const getProductChangeCursor = (branchId?: string) =>
  cursors.get(keyFor(branchId)) ?? null;

export const setProductChangeCursor = (value: number, branchId?: string) => {
  if (!Number.isFinite(value)) return;
  const key = keyFor(branchId);
  cursors.set(key, Math.max(cursors.get(key) ?? 0, value));
  if (cursors.size > 64) cursors.delete(cursors.keys().next().value as string);
};
