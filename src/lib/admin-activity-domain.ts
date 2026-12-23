export type ActivityKind = "orders" | "payments";
export type ActivityItem = { id: string; entityId: string; revision: number };
export type ActivityGroup = {
  count: number;
  version: number;
  items: ActivityItem[];
  nextCursor: string | null;
};
export type ActivityAlerts = Record<ActivityKind, ActivityGroup>;
export type ActivitySnapshot = { kind: ActivityKind; items: ActivityItem[] };
export const activityBadge = (count: number) =>
  count > 99 ? "99+" : `+${count}`;
export const activityMessage = (kind: ActivityKind, count: number) =>
  kind === "orders"
    ? `Có ${count} đơn hàng mới`
    : `Có ${count} hồ sơ đối soát mới hoặc vừa cập nhật`;
export const emptyActivity = (): ActivityAlerts => ({
  orders: { count: 0, version: 0, items: [], nextCursor: null },
  payments: { count: 0, version: 0, items: [], nextCursor: null },
});
export function matchingActivity(items: ActivityItem[], displayed: string[]) {
  const ids = new Set(displayed);
  return items.filter((item) => ids.has(item.entityId));
}
export function pendingActivityCount(
  group: ActivityGroup,
  pending: ActivityItem[],
) {
  // Keep newer revisions visible while an earlier read request is pending.
  const newest = Math.max(0, ...pending.map((v) => v.revision));
  const versions = new Map(pending.map((v) => [v.id, v.revision]));
  const subtract =
    group.version > newest
      ? group.items.filter((v) => versions.get(v.id) === v.revision).length
      : pending.length;
  return Math.max(0, group.count - subtract);
}
