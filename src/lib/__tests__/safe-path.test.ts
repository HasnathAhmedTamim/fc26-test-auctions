import { describe, expect, it } from "vitest";
import { getSafePath } from "@/lib/safe-path";

describe("getSafePath", () => {
  it("accepts internal paths", () => {
    expect(getSafePath("/dashboard")).toBe("/dashboard");
    expect(getSafePath("/auction/abc?x=1#y")).toBe("/auction/abc?x=1#y");
  });

  it("rejects auth pages, empty values and non-paths", () => {
    expect(getSafePath("/login")).toBeUndefined();
    expect(getSafePath("/register/")).toBeUndefined();
    expect(getSafePath("")).toBeUndefined();
    expect(getSafePath(undefined)).toBeUndefined();
    expect(getSafePath("dashboard")).toBeUndefined();
  });

  it("rejects open-redirect vectors", () => {
    expect(getSafePath("//evil.com")).toBeUndefined();
    expect(getSafePath("/\\evil.com")).toBeUndefined();
    expect(getSafePath("/%5Cevil.com")).toBeUndefined();
    expect(getSafePath("/\t/evil.com")).toBeUndefined();
    expect(getSafePath("javascript:alert(1)")).toBeUndefined();
    expect(getSafePath("https://evil.com")).toBeUndefined();
  });
});
