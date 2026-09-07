import { describe, expect, it } from "vitest";
import { APP_NAME, APP_NAME_DISPLAY } from "@/config/constants";

describe("config/constants", () => {
  it("defines the Veben product name", () => {
    expect(APP_NAME).toBe("veben");
    expect(APP_NAME_DISPLAY).toBe("Veben");
  });
});