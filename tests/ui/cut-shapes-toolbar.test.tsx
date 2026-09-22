// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { ToolRail } from "../../apps/desktop/src/renderer/src/components/ToolRail";

describe("Trim Shapes toolbar command", () => {
  it("activates the scissors tool and documents intersection-aware trimming", () => {
    const onTool = vi.fn();
    render(<ToolRail onTool={onTool} />);
    const button = screen.getByRole("button", { name: "Trim Shapes" });
    expect(button.getAttribute("title")).toBe("Remove the hovered vector interval to the next intersection, or delete an unconnected shape.");
    fireEvent.click(button);
    expect(onTool).toHaveBeenCalledWith("cut");
  });
});
