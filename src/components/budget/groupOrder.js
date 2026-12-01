export function reorderGroups(order, source, target, direction) {
  const groups = [...order];
  if (source === target) return groups;
  const from = groups.indexOf(source);
  if (from < 0) return groups;
  const to = target ? groups.indexOf(target) : Math.min(groups.length - 1, Math.max(0, from + (direction === 'up' ? -1 : 1)));
  if (to < 0 || to === from) return groups;
  groups.splice(from, 1);
  const insertion = target ? groups.indexOf(target) + (direction === 'after' ? 1 : 0) : to;
  groups.splice(insertion, 0, source);
  return groups;
}
