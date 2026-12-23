"use client";
import { useState, useEffect } from "react";
import type { Dish, Feed } from "@/lib/domain";
import { DEFAULT_BROWSING_LOCATION } from "@/lib/default-location";
import { useApp, post, request } from "./providers";
import {
  useLoad,
  PageTitle,
  Empty,
  Notice,
  LoadingCards,
  DishCard,
  NeedLogin,
  Button,
} from "./app";
import { useCatalogClock } from "./catalog-clock";
import { Link } from "./page-motion";
export function CustomerFavorites() {
  const { user, location, revision, refresh, toast, setLocationOpen } =
    useApp();
  const browsingLocation = location || DEFAULT_BROWSING_LOCATION;
  const point =
    "lat=" + browsingLocation.lat + "&lng=" + browsingLocation.lng;
  const { data, error, reload } = useLoad(user ? "favorites?" + point : null, [
    revision,
  ]);
  const {
    data: feed,
    error: feedError,
    reload: reloadFeed,
  } = useLoad<Feed>(
    user ? "catalog?" + point + "&favorite=true&limit=20" : null,
    [revision],
  );
  useCatalogClock(feed, reloadFeed);
  const [items, setItems] = useState<Dish[]>([]),
    [cursor, setCursor] = useState<number | null>(null),
    [more, setMore] = useState(false),
    [moreError, setMoreError] = useState("");
  useEffect(() => {
    setItems(feed?.dishes || []);
    setCursor(feed?.cursor ?? null);
    setMoreError("");
  }, [feed]);
  const sourceKey = user?.id + point + revision;
  const source = useState(() => ({ key: sourceKey }))[0];
  source.key = sourceKey;
  async function loadMore() {
    if (more || cursor === null) return;
    const key = source.key;
    setMore(true);
    try {
      const f = await request<Feed>(
        "catalog?" + point + "&favorite=true&limit=20&cursor=" + cursor,
      );
      if (key !== source.key) return;
      setItems((old) => [
        ...new Map([...old, ...f.dishes].map((d) => [d.id, d])).values(),
      ]);
      setCursor(f.cursor);
      setMoreError("");
    } catch (e) {
      if (key === source.key) setMoreError((e as Error).message);
    } finally {
      setMore(false);
    }
  }
  if (!user) return <NeedLogin />;
  const available = new Set<string>(data?.availableIds || []);
  const inactive =
    data?.favorites.filter((p: any) => !available.has(p.id)) || [];
  return (
    <>
      <PageTitle title="Thích">
        <button className="text-button" onClick={() => setLocationOpen(true)}>
          Đổi địa chỉ
        </button>
      </PageTitle>
      <p className="user-location-caption">
        {location?.address || "Chọn địa chỉ giao hàng"}
      </p>
      {(error || feedError) && (
        <Notice error>
          {error || feedError}
          <button
            onClick={() => {
              reload();
              reloadFeed();
            }}
          >
            Thử lại
          </button>
        </Notice>
      )}
      {!data || !feed ? (
        error || feedError ? null : (
          <LoadingCards />
        )
      ) : !data.favorites.length ? (
        <Empty
          title="Chưa có món đã thích"
          body="Chạm trái tim trên món để lưu tại đây."
        >
          <Link href="/" className="button">
            Chọn món
          </Link>
        </Empty>
      ) : (
        <>
          {available.size > 0 && (
            <>
              <h2 className="user-section-heading">
                Đang nhận đặt <span>{available.size}</span>
              </h2>
              <div className="dish-grid">
                {items
                  .filter((d) => available.has(d.id))
                  .map((d, i) => (
                    <DishCard key={d.id} dish={d} eager={i < 2} />
                  ))}
              </div>
              {cursor !== null && (
                <Button secondary disabled={more} onClick={loadMore}>
                  {more ? "Đang tải…" : "Xem thêm món đã thích"}
                </Button>
              )}
              {moreError && <Notice error>{moreError}</Notice>}
            </>
          )}
          {inactive.length > 0 && (
            <details className="user-disclosure">
              <summary>Tạm chưa nhận đặt · {inactive.length}</summary>
              <div className="user-unavailable-list">
                {inactive.map((p: any) => (
                  <article key={p.id} className="user-unavailable">
                    <img src={p.image_url} alt="" loading="lazy" />
                    <div>
                      <strong>{p.name}</strong>
                      <p>{p.chef_name}</p>
                      <small>Chưa có lịch phù hợp tại địa chỉ này</small>
                      <Link href={"/chefs/" + p.chef_id}>Xem món của bếp</Link>
                    </div>
                    <button
                      className="icon-button"
                      aria-label={"Bỏ thích " + p.name}
                      onClick={async () => {
                        try {
                          await post("favorites", {
                            productId: p.id,
                            liked: false,
                          });
                          refresh();
                        } catch (e) {
                          toast((e as Error).message);
                        }
                      }}
                    >
                      ×
                    </button>
                  </article>
                ))}
              </div>
            </details>
          )}
        </>
      )}
    </>
  );
}
