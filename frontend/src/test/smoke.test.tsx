import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

describe("frontend test setup", () => {
  it("renders and queries an accessible element", () => {
    render(<button type="button">Testing is ready</button>);

    expect(screen.getByRole("button", { name: "Testing is ready" })).toBeInTheDocument();
  });
});
