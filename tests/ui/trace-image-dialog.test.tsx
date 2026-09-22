// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TraceImageDialog } from "../../apps/desktop/src/renderer/src/components/TraceImageDialog";
import type { Translator } from "../../apps/desktop/src/renderer/src/i18n";

const mocks = vi.hoisted(() => ({ traceImage: vi.fn() }));
vi.mock("../../apps/desktop/src/renderer/src/platform", () => ({ getBridge: () => mocks }));

const translator = new Proxy({}, { get: (_target, property) => String(property) }) as Translator;
const raster = {
  id: "image-1",
  name: "image.png",
  layerId: "layer-1",
  type: "raster" as const,
  widthMm: 40,
  heightMm: 20,
  mimeType: "image/png" as const,
  dataBase64: "AAAA",
  transform: [1, 0, 0, -1, 0, 20] as [number, number, number, number, number, number]
};

describe("TraceImageDialog", () => {
  afterEach(() => {
    cleanup();
    mocks.traceImage.mockReset();
  });

  it("requests a preview and applies the returned paths", async () => {
    const onApply = vi.fn();
    mocks.traceImage.mockResolvedValue({ sourceWidthPx: 2, sourceHeightPx: 2, paths: [{ closed: true, pointsMm: [[0, 0], [40, 0], [40, 20], [0, 20]] }] });
    render(<TraceImageDialog raster={raster} onClose={vi.fn()} onApply={onApply} t={translator} />);

    const apply = await screen.findByRole("button", { name: "traceApply" });
    await waitFor(() => expect((apply as HTMLButtonElement).disabled).toBe(false));
    await userEvent.click(apply);

    expect(mocks.traceImage).toHaveBeenCalled();
    expect(onApply).toHaveBeenCalledWith([{ closed: true, pointsMm: [[0, 0], [40, 0], [40, 20], [0, 20]] }], false);
  });
});
