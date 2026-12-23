import { screen, fireEvent, within } from "@testing-library/react";

/* Waits for the site's message box (src/Dialog.jsx), presses the button with this label, and returns what the box said. */
export async function answer(label) {
  const box = await screen.findByRole("alertdialog");
  const said = box.textContent;
  fireEvent.click(within(box).getByRole("button", { name: label }));
  return said;
}
