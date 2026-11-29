import { createFileRoute, Outlet } from "@tanstack/react-router";
import { SHEET_PAPER } from "~/features/letters/sheet-tokens";
import sheetCss from "~/features/letters/sheet.css?inline";

// The letters layout. The public pages (/letters, /letters/$slug) are served
// as finished documents by their own server handlers and never reach this
// component; what renders here is the editor, inside the same sheet and the
// same stylesheet those documents inline.
export const Route = createFileRoute("/letters")({
  component: LettersLayout,
  head: () => ({
    meta: [{ name: "theme-color", content: SHEET_PAPER }],
    styles: [{ children: sheetCss }],
  }),
});

function LettersLayout() {
  return (
    <div className="sheet">
      <Outlet />
    </div>
  );
}
