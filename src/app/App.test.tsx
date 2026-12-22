import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { App } from "./App";

test("starts on Today", () => {
  render(<App />);
  expect(screen.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Today" })).toHaveAttribute("aria-current", "page");
});

test.each(["Calendar", "Courses", "Exams", "Add", "Settings"])("navigates to %s", async (name) => {
  render(<App />);
  await userEvent.click(screen.getByRole("button", { name }));
  expect(screen.getByRole("heading", { level: 1, name })).toBeVisible();
  expect(screen.getByRole("button", { name })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("button", { name: "Today" })).not.toHaveAttribute("aria-current");
});
