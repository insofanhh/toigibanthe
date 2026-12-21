type Lock = {
  owners: Set<symbol>;
  body: HTMLElement;
  previous: { position: string; top: string; width: string };
  scrollX: number;
  scrollY: number;
  lockedTop: string;
};
const locks = new WeakMap<Document, Lock>();

/** Nested pickers share one lock; only the last owner restores the page. */
export function lockPageScroll(doc: Document = document) {
  const win = doc.defaultView;
  if (!win) return () => {};
  let lock = locks.get(doc);
  if (!lock) {
    const body = doc.body;
    lock = {
      owners: new Set(),
      body,
      previous: {
        position: body.style.position,
        top: body.style.top,
        width: body.style.width,
      },
      scrollX: win.scrollX,
      scrollY: win.scrollY,
      lockedTop: "",
    };
    body.style.position = "fixed";
    body.style.top = `${-lock.scrollY}px`;
    body.style.width = "100%";
    // Read CSSOM's normalized value: -0px is stored as 0px by browsers.
    lock.lockedTop = body.style.top;
    locks.set(doc, lock);
  }
  const owner = Symbol("page-scroll-lock");
  lock.owners.add(owner);
  const current = lock;
  return () => {
    if (!current.owners.delete(owner) || current.owners.size) return;
    locks.delete(doc);
    // An enclosing dialog may already have restored the body while unmounting.
    if (
      current.body.style.position !== "fixed" ||
      current.body.style.top !== current.lockedTop
    )
      return;
    Object.assign(current.body.style, current.previous);
    win.scrollTo({
      left: current.scrollX,
      top: current.scrollY,
      behavior: "instant",
    });
  };
}
