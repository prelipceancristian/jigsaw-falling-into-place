import { MAX_PIECE_COUNT, MIN_PIECE_COUNT } from "@jigsaw/shared";
import { describe, expect, it } from "vitest";
import { parseCreateRoomBody } from "./create-room-request.js";

const PRESETS = new Set(["harbour.png"]);

function parse(body: unknown) {
  return parseCreateRoomBody(body, PRESETS);
}

describe("parseCreateRoomBody", () => {
  it("accepts a preset room", () => {
    expect(parse({ source: "preset", id: "harbour.png", pieceCount: 48 })).toEqual(
      {
        ok: true,
        value: { image: { source: "preset", id: "harbour.png" }, pieceCount: 48 },
      },
    );
  });

  it("accepts an upload room", () => {
    expect(
      parse({ source: "upload", id: "V1StGXR8_Z5j", pieceCount: 96 }),
    ).toEqual({
      ok: true,
      value: {
        image: { source: "upload", id: "V1StGXR8_Z5j" },
        pieceCount: 96,
      },
    });
  });

  it.each([MIN_PIECE_COUNT, MAX_PIECE_COUNT])(
    "accepts the boundary count %i",
    (pieceCount) => {
      expect(parse({ source: "preset", id: "harbour.png", pieceCount }).ok).toBe(
        true,
      );
    },
  );

  it.each([
    ["below the minimum", MIN_PIECE_COUNT - 1],
    ["above the maximum", MAX_PIECE_COUNT + 1],
  ])("rejects a count %s", (_label, pieceCount) => {
    const result = parse({ source: "preset", id: "harbour.png", pieceCount });

    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ error: expect.stringContaining("between") });
  });

  it.each([
    ["a fraction", 48.5],
    ["a numeric string", "48"],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["missing", undefined],
  ])("rejects a pieceCount that is %s", (_label, pieceCount) => {
    expect(parse({ source: "preset", id: "harbour.png", pieceCount }).ok).toBe(
      false,
    );
  });

  it("rejects an image the server will not serve, before checking the count", () => {
    const result = parse({ source: "preset", id: "../secrets", pieceCount: 48 });

    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("id") });
  });

  it.each([
    ["null", null],
    ["a string", "source=preset"],
    ["an array", []],
    ["a number", 7],
  ])("rejects a body that is %s", (_label, body) => {
    expect(parse(body).ok).toBe(false);
  });
});
