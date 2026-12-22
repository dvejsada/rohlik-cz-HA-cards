import { describe, expect, it } from "vitest";
import { imageUrl } from "../src/core/thumb";

describe("imageUrl", () => {
  it("accepts only absolute http(s) URLs", () => {
    expect(imageUrl(" https://cdn.example.test/1.jpg ")).toBe("https://cdn.example.test/1.jpg");
    expect(imageUrl("relative.jpg")).toBeNull();
    expect(imageUrl("javascript:alert(1)")).toBeNull();
    expect(imageUrl(null)).toBeNull();
  });
});
