import { describe, expect, it } from "vitest";
import { statusText } from "./status-text";

describe("statusText", () => {
  it("renders each connection status", () => {
    expect(statusText("connecting")).toContain("connecting");
    expect(statusText("connected")).toContain("connected");
    expect(statusText("disconnected")).toContain("disconnected");
  });
});
