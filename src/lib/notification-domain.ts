export type NotificationScope = "customer" | "chef" | "shared" | "admin";
export type InboxScope = Exclude<NotificationScope, "shared">;
export const emptyInboxCounts = () => ({
  order: 0,
  news: 0,
  promotion: 0,
  reconciliation: 0,
  system: 0,
  total: 0,
});
export function notificationGroup(
  n: { category: string; event_type?: string },
  scope: InboxScope,
) {
  if (scope === "chef")
    return n.event_type?.startsWith("REFUND") ||
      n.event_type === "PAYMENT_REVIEW"
      ? "reconciliation"
      : n.category === "order"
        ? "order"
        : "system";
  return n.category === "order"
    ? "order"
    : n.category === "promotion"
      ? "promotion"
      : "news";
}
export function notificationInbox(scope: NotificationScope | string) {
  return scope === "chef" ? "/chef/notifications" : "/notifications";
}
export function notificationDestination(n: {
  scope: string;
  href: string;
  order_id?: string | null;
}) {
  const href = n.href;
  if (
    !href?.startsWith("/") ||
    href.startsWith("//") ||
    /[\\\u0000-\u001f]/.test(href)
  )
    return notificationInbox(n.scope);
  if (n.scope === "chef" && /^\/orders\/[\w-]+$/.test(href))
    return "/chef?tab=orders&order=" + encodeURIComponent(href.split("/")[2]);
  if (href.split("?")[0] === "/notifications")
    return notificationInbox(n.scope);
  return href;
}
