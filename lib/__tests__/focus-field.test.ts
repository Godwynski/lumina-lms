import { afterEach, describe, expect, it, vi } from "vitest";
import { focusField } from "@/lib/focus-field";

afterEach(() => { document.body.replaceChildren(); });

describe("focusField", () => {
  it("focuses the field and scrolls it to the middle, because Safari on phones does not scroll on focus", () => {
    const input = document.body.appendChild(document.createElement("input"));
    const focus = vi.spyOn(input, "focus");
    input.scrollIntoView = vi.fn();

    focusField(input);

    expect(document.activeElement).toBe(input);
    // Only one scroll: the browser's own would fight with ours.
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(input.scrollIntoView).toHaveBeenCalledWith({ block: "center" });
  });

  it("does nothing when there is no field to correct", () => {
    expect(() => focusField(null)).not.toThrow();
    expect(() => focusField(undefined)).not.toThrow();
    expect(document.activeElement).toBe(document.body);
  });

  it("still focuses where the browser cannot scroll to a field", () => {
    const input = document.body.appendChild(document.createElement("input"));
    Object.defineProperty(input, "scrollIntoView", { value: undefined });
    focusField(input);
    expect(document.activeElement).toBe(input);
  });
});
