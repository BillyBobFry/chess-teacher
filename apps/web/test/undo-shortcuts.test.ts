import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stepKey } from "../src/game/useUndoShortcuts.ts";

/** A tag, a role, or both: `section`, `[role="menu"]`, `section[role="alertdialog"]`. */
function parse(selector: string) {
  const match = /^(\w*)(?:\[role="?(\w+)"?\])?$/.exec(selector.trim());
  if (!match || !(match[1] || match[2])) throw new Error(`can't read the selector ${selector}`);
  return { tag: match[1] || undefined, role: match[2] };
}

/**
 * An element inside `tags` (its own first, then its ancestors', each a tag with or without a
 * role), as `closest` sees it.
 */
class FakeElement extends EventTarget {
  readonly tags: string[];
  readonly isContentEditable: boolean;

  constructor(tags: string[], isContentEditable = false) {
    super();
    this.tags = tags;
    this.isContentEditable = isContentEditable;
  }

  closest(selectors: string) {
    const wanted = selectors.split(",").map(parse);
    const inside = this.tags
      .map(parse)
      .some((el) => wanted.some((w) => (!w.tag || w.tag === el.tag) && (!w.role || w.role === el.role)));
    return inside ? this : null;
  }
}

interface Press {
  key: string;
  ctrl?: boolean;
  meta?: boolean;
  shift?: boolean;
  alt?: boolean;
  /** Something earlier on the page already handled the key. */
  handled?: boolean;
}

const KEY_LOCATIONS = {
  DOM_KEY_LOCATION_STANDARD: 0,
  DOM_KEY_LOCATION_LEFT: 1,
  DOM_KEY_LOCATION_RIGHT: 2,
  DOM_KEY_LOCATION_NUMPAD: 3,
} as const;

/** What a key pressed on `target` asks the game to do. */
function step(press: Press, target: EventTarget = new FakeElement(["button", "main"])) {
  const event = Object.assign(new Event("keydown", { cancelable: true }), {
    key: press.key,
    code: "",
    ctrlKey: press.ctrl ?? false,
    metaKey: press.meta ?? false,
    shiftKey: press.shift ?? false,
    altKey: press.alt ?? false,
    charCode: 0,
    keyCode: 0,
    isComposing: false,
    location: 0,
    repeat: false,
    getModifierState: () => false,
    initKeyboardEvent: () => {},
    ...KEY_LOCATIONS,
    detail: 0,
    view: null,
    which: 0,
    initUIEvent: () => {},
  });
  let result: ReturnType<typeof stepKey> | undefined;
  const listener = () => {
    if (press.handled) event.preventDefault();
    result = stepKey(event);
  };
  target.addEventListener("keydown", listener);
  target.dispatchEvent(event);
  target.removeEventListener("keydown", listener);
  return result;
}

describe("the undo and redo shortcuts", () => {
  beforeEach(() => vi.stubGlobal("HTMLElement", FakeElement));
  afterEach(() => vi.unstubAllGlobals());

  it("undoes on Ctrl+Z and Cmd+Z", () => {
    expect(step({ key: "z", ctrl: true })).toBe("undo");
    expect(step({ key: "z", meta: true })).toBe("undo");
  });

  it("redoes on Ctrl+Shift+Z and Cmd+Shift+Z, whichever case the key reports", () => {
    expect(step({ key: "Z", ctrl: true, shift: true })).toBe("redo");
    expect(step({ key: "z", ctrl: true, shift: true })).toBe("redo");
    expect(step({ key: "Z", meta: true, shift: true })).toBe("redo");
  });

  it("redoes on Ctrl+Y, but leaves Cmd+Y, Ctrl+Cmd+Y and Ctrl+Shift+Y to the browser", () => {
    expect(step({ key: "y", ctrl: true })).toBe("redo");
    expect(step({ key: "y", meta: true })).toBeNull();
    expect(step({ key: "y", ctrl: true, meta: true })).toBeNull();
    expect(step({ key: "Y", ctrl: true, shift: true })).toBeNull();
  });

  it("ignores Z without Ctrl or Cmd, with Alt, or with another key", () => {
    expect(step({ key: "z" })).toBeNull();
    expect(step({ key: "z", shift: true })).toBeNull();
    expect(step({ key: "z", ctrl: true, alt: true })).toBeNull();
    expect(step({ key: "z", meta: true, alt: true })).toBeNull();
    expect(step({ key: "x", ctrl: true })).toBeNull();
  });

  it("leaves a key something else already handled", () => {
    expect(step({ key: "z", ctrl: true, handled: true })).toBeNull();
  });

  it.each(["input", "textarea", "select", "dialog"])(
    "leaves the keys to a %s and what is inside it",
    (tag) => {
      expect(step({ key: "z", ctrl: true }, new FakeElement([tag]))).toBeNull();
      expect(
        step({ key: "z", ctrl: true, shift: true }, new FakeElement(["button", tag, "main"])),
      ).toBeNull();
    },
  );

  it.each([
    ['section[role="alertdialog"]', "a confirm dialog"],
    ['section[role="dialog"]', "a dialog"],
    ['div[role="menu"]', "a menu"],
  ])("leaves the keys to %s (%s) and what is inside it", (container) => {
    expect(step({ key: "z", ctrl: true }, new FakeElement([container]))).toBeNull();
    expect(step({ key: "z", meta: true }, new FakeElement(["button", container, "body"]))).toBeNull();
    expect(step({ key: "y", ctrl: true }, new FakeElement(['div[role="menuitem"]', container]))).toBeNull();
  });

  it("still undoes inside an element with some other role", () => {
    expect(step({ key: "z", ctrl: true }, new FakeElement(['div[role="group"]', "main"]))).toBe("undo");
  });

  it("leaves the keys to editable text", () => {
    expect(step({ key: "z", ctrl: true }, new FakeElement(["div"], true))).toBeNull();
  });

  it("works when the key is pressed on the page rather than on an element", () => {
    expect(step({ key: "z", ctrl: true }, new EventTarget())).toBe("undo");
  });
});
