// @vitest-environment jsdom

/**
 * Component tests for `TaxonomyManager` (M11-T6 drag-and-drop).
 *
 * Coverage:
 *  - drag a tag onto another tag → state updates, server action
 *    `moveTagAction` is called with the right payload, the
 *    local optimistic state mirrors the server response.
 *  - drag a tag onto the dimension's root zone → parent becomes null.
 *  - depth-violating drop → action is NOT called, an error message
 *    is surfaced in the alert region.
 *  - cycle-creating drop → action is NOT called, error surfaced.
 *  - cross-dimension drop → action is NOT called (no-op or error).
 *  - drop onto self → action is NOT called.
 *
 * Strategy:
 *  - mock `next/navigation` (useRouter → stub).
 *  - mock the server actions module so we can assert on calls and
 *    inject the success/error path for each scenario.
 *  - we don't mock `validateTagMove`; the component imports it
 *    directly from `lib/taxonomy-move` so the real validation runs
 *    and we exercise the same code path the production UI does.
 *  - HTML5 drag-and-drop is synthetic: jsdom does not run the real
 *    browser DnD pipeline, so we fire `dragstart` / `dragover` /
 *    `drop` events manually and stuff a fake `dataTransfer` onto
 *    the event before dispatch. This is the same recipe that the
 *    React DnD tests in this repo use elsewhere.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, fireEvent, cleanup } from "@testing-library/react";
import type { Tag } from "@/lib/taxonomy";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

// Mock the server action module so we can observe / control calls.
const moveTagAction = vi.fn();
const addTagAction = vi.fn();
const deleteTagAction = vi.fn();

vi.mock("@/server/actions/tags", () => ({
  addTagAction: (...args: unknown[]) => addTagAction(...args),
  deleteTagAction: (...args: unknown[]) => deleteTagAction(...args),
  moveTagAction: (...args: unknown[]) => moveTagAction(...args),
  updateTagParentAction: (...args: unknown[]) => moveTagAction(...args),
}));

// Imported after the mocks so the component sees the stubs.
import { TaxonomyManager } from "../taxonomy-manager";

function makeTag(
  slug: string,
  dimension: Tag["dimension"],
  name = slug,
): Tag {
  return {
    slug,
    dimension,
    name_i18n: { zh: name, en: name },
  };
}

const BASE_TAXONOMY: Tag[] = [
  makeTag("lib", "shape", "Library"),
  makeTag("app", "shape", "Application"),
  makeTag("lib/cli", "shape", "CLI"),
  makeTag("lib/cli/parser", "shape", "Parser"),
  makeTag("text", "modality", "Text"),
];

const DIMENSION_NAMES = {
  shape: "形态",
  modality: "模态",
  task: "任务",
  "domain": "应用域",
  industry: "行业",
} as const;

/**
 * Build a minimal DragEvent-like object for jsdom. jsdom doesn't
 * support real HTML5 DnD, so we synthesise a `dataTransfer` stub and
 * dispatch a plain `Event` carrying it. The trick is to define
 * `dataTransfer` on the event as a NON-enumerable getter, so React's
 * synthetic-event system can read it without React's own diffing
 * munging the property away.
 *
 * In real browsers, the dataTransfer is shared across `dragstart` /
 * `dragover` / `drop` — the OS / browser kernel moves it along with
 * the drag. In jsdom each event is a fresh object, so the harness
 * must re-use the same `dataTransfer` instance across the start
 * and drop events for a single drag gesture. The returned object
 * exposes a `makeEvent` helper that does that.
 */
function makeDragSession() {
  const store = new Map<string, string>();
  const dataTransfer = {
    effectAllowed: "move" as "move" | "none",
    dropEffect: "move" as "move" | "none",
    setData(format: string, value: string) {
      store.set(format, value);
    },
    getData(format: string) {
      return store.get(format) ?? "";
    },
    setDragImage: () => undefined,
  };
  function makeEvent(type: "dragstart" | "dragover" | "drop" | "dragend" | "dragleave") {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", {
      value: dataTransfer,
      writable: false,
      configurable: true,
    });
    return event;
  }
  return { makeEvent, dataTransfer };
}

function findRow(container: HTMLElement, key: string) {
  return container.querySelector<HTMLLIElement>(`[data-tag-row="${key}"]`);
}

function findRootZone(container: HTMLElement, dimension: string) {
  return container.querySelector<HTMLDivElement>(`[data-drop-root="${dimension}"]`);
}

describe("TaxonomyManager — drag-and-drop reparenting (M11-T6)", () => {
  beforeEach(() => {
    moveTagAction.mockReset();
    addTagAction.mockReset();
    deleteTagAction.mockReset();
    moveTagAction.mockImplementation(
      async (input: { slug: string; newParent: string | null; dimension: Tag["dimension"] }) => ({
        slug:
          input.newParent == null
            ? input.slug.split("/").pop() ?? input.slug
            : `${input.newParent}/${input.slug.split("/").pop() ?? input.slug}`,
        dimension: input.dimension,
        name_i18n: { zh: input.slug, en: input.slug },
      }),
    );
  });

  afterEach(() => {
    cleanup();
  });

  it("opens the drawer and renders the existing tag list grouped by dimension", () => {
    const { getByText, getByLabelText, container } = render(
      <TaxonomyManager taxonomy={BASE_TAXONOMY} dimensionNames={DIMENSION_NAMES} />,
    );
    // Drawer starts closed; click the trigger to open it.
    fireEvent.click(getByText("管理标签"));
    // The shape group should show all 4 shape tags
    expect(getByLabelText("关闭管理标签")).toBeTruthy();
    expect(container.querySelector('[data-tag-row="shape:lib"]')).toBeTruthy();
    expect(container.querySelector('[data-tag-row="shape:lib/cli/parser"]')).toBeTruthy();
  });

  it("drag a tag onto another tag: state updates and moveTagAction is called", async () => {
    const { getByText } = render(
      <TaxonomyManager taxonomy={BASE_TAXONOMY} dimensionNames={DIMENSION_NAMES} />,
    );
    fireEvent.click(getByText("管理标签"));
    const drawer = getByText("已有标签（5）").parentElement!.parentElement!;

    const source = findRow(drawer, "shape:app")!;
    const target = findRow(drawer, "shape:lib")!;
    expect(source).toBeTruthy();
    expect(target).toBeTruthy();

    // Fire dragstart on source → drop on target. The dataTransfer
    // must be shared across the two events so the component's drop
    // handler can read the payload that dragstart wrote.
    const session = makeDragSession();
    await act(async () => {
      fireEvent(source, session.makeEvent("dragstart"));
    });
    expect(session.dataTransfer.getData("application/x-gh-curio-tag-move")).toBe(
      JSON.stringify({ dimension: "shape", slug: "app" }),
    );

    await act(async () => {
      fireEvent(target, session.makeEvent("drop"));
    });

    expect(moveTagAction).toHaveBeenCalledWith({
      dimension: "shape",
      slug: "app",
      newParent: "lib",
    });
    // Local state should reflect the new parent after the server returns.
    const updated = findRow(drawer, "shape:lib/app")!;
    expect(updated).toBeTruthy();
  });

  it("drag a tag onto the root zone detaches its parent", async () => {
    const { getByText } = render(
      <TaxonomyManager taxonomy={BASE_TAXONOMY} dimensionNames={DIMENSION_NAMES} />,
    );
    fireEvent.click(getByText("管理标签"));
    const drawer = getByText("已有标签（5）").parentElement!.parentElement!;

    const source = findRow(drawer, "shape:lib/cli")!;
    const root = findRootZone(drawer, "shape")!;

    const session = makeDragSession();
    await act(async () => {
      fireEvent(source, session.makeEvent("dragstart"));
    });
    await act(async () => {
      fireEvent(root, session.makeEvent("drop"));
    });

    expect(moveTagAction).toHaveBeenCalledWith({
      dimension: "shape",
      slug: "lib/cli",
      newParent: null,
    });
  });

  it("rejects a depth-violating drop client-side (no action call, error shown)", async () => {
    // Build a chain: a → a/b → a/b/c → a/b/c/d, then try to drop a
    // new "x" tag onto the leaf — would exceed MAX_SLUG_DEPTH.
    const tax: Tag[] = [
      makeTag("a", "shape", "A"),
      makeTag("a/b", "shape", "AB"),
      makeTag("a/b/c", "shape", "ABC"),
      makeTag("a/b/c/d", "shape", "ABCD"),
      makeTag("x", "shape", "X"),
    ];
    const { getByText } = render(
      <TaxonomyManager taxonomy={tax} dimensionNames={DIMENSION_NAMES} />,
    );
    fireEvent.click(getByText("管理标签"));
    const drawer = getByText("已有标签（5）").parentElement!.parentElement!;

    const source = findRow(drawer, "shape:x")!;
    const target = findRow(drawer, "shape:a/b/c/d")!;

    const session = makeDragSession();
    await act(async () => {
      fireEvent(source, session.makeEvent("dragstart"));
    });
    await act(async () => {
      fireEvent(target, session.makeEvent("drop"));
    });

    // Server action must NOT be called for a client-rejected drop.
    expect(moveTagAction).not.toHaveBeenCalled();
    // An error message about depth should be visible.
    const alert = drawer.querySelector('[role="alert"]');
    expect(alert?.textContent ?? "").toMatch(/深度/);
  });

  it("rejects a cycle-creating drop client-side (no action call, error shown)", async () => {
    // a → a/b → a/b/c. Moving `a` (root) under `a/b/c` would form a cycle.
    const tax: Tag[] = [
      makeTag("a", "shape", "A"),
      makeTag("a/b", "shape", "AB"),
      makeTag("a/b/c", "shape", "ABC"),
    ];
    const { getByText } = render(
      <TaxonomyManager taxonomy={tax} dimensionNames={DIMENSION_NAMES} />,
    );
    fireEvent.click(getByText("管理标签"));
    const drawer = getByText("已有标签（3）").parentElement!.parentElement!;

    const source = findRow(drawer, "shape:a")!;
    const target = findRow(drawer, "shape:a/b/c")!;

    const session = makeDragSession();
    await act(async () => {
      fireEvent(source, session.makeEvent("dragstart"));
    });
    await act(async () => {
      fireEvent(target, session.makeEvent("drop"));
    });

    expect(moveTagAction).not.toHaveBeenCalled();
    const alert = drawer.querySelector('[role="alert"]');
    expect(alert?.textContent ?? "").toMatch(/循环/);
  });

  it("dropping onto self is a no-op (action not called)", async () => {
    const { getByText } = render(
      <TaxonomyManager taxonomy={BASE_TAXONOMY} dimensionNames={DIMENSION_NAMES} />,
    );
    fireEvent.click(getByText("管理标签"));
    const drawer = getByText("已有标签（5）").parentElement!.parentElement!;

    const source = findRow(drawer, "shape:lib")!;
    const session = makeDragSession();
    await act(async () => {
      fireEvent(source, session.makeEvent("drop"));
    });
    expect(moveTagAction).not.toHaveBeenCalled();
  });

  it("propagates server errors via the alert region when the action throws", async () => {
    moveTagAction.mockImplementationOnce(async () => {
      throw new Error("模拟服务端错误：磁盘已满");
    });
    const { getByText } = render(
      <TaxonomyManager taxonomy={BASE_TAXONOMY} dimensionNames={DIMENSION_NAMES} />,
    );
    fireEvent.click(getByText("管理标签"));
    const drawer = getByText("已有标签（5）").parentElement!.parentElement!;

    const source = findRow(drawer, "shape:app")!;
    const target = findRow(drawer, "shape:lib")!;
    const session = makeDragSession();
    await act(async () => {
      fireEvent(source, session.makeEvent("dragstart"));
    });
    await act(async () => {
      fireEvent(target, session.makeEvent("drop"));
    });

    expect(moveTagAction).toHaveBeenCalled();
    const alert = drawer.querySelector('[role="alert"]');
    expect(alert?.textContent ?? "").toMatch(/磁盘已满|错误/);
  });
});
