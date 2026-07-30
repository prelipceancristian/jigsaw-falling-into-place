import { describe, expect, it } from "vitest";
import { handleMessage } from "./protocol.js";

describe("handleMessage", () => {
  it("responds to ping with pong", () => {
    expect(handleMessage({ type: "ping" })).toEqual({ type: "pong" });
  });
});
