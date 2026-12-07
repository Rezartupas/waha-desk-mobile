import { Show, createEffect, onCleanup } from "solid-js";
import type { JSX } from "solid-js";
import { IconClose } from "./Icons";

interface ModalSheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: JSX.Element;
}

export function ModalSheet(props: ModalSheetProps) {
  let sheetRef: HTMLDivElement | undefined;
  let previouslyFocused: HTMLElement | null = null;
  const titleId = `modal-title-${Math.random().toString(36).slice(2, 8)}`;

  createEffect(() => {
    if (!props.open) return;
    previouslyFocused = document.activeElement as HTMLElement | null;

    const getFocusable = () =>
      sheetRef
        ? Array.from(
            sheetRef.querySelectorAll<HTMLElement>(
              'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
            )
          )
        : [];

    const raf = requestAnimationFrame(() => {
      const items = getFocusable();
      if (items.length > 0) items[0].focus();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        props.onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const items = getFocusable();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    onCleanup(() => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown);
      if (previouslyFocused && typeof previouslyFocused.focus === "function") {
        previouslyFocused.focus();
      }
    });
  });

  return (
    <Show when={props.open}>
      <div
        class="modal-backdrop"
        onClick={(e) => {
          if (e.target === e.currentTarget) props.onClose();
        }}
      >
        <div
          ref={sheetRef}
          class="modal-sheet"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <div class="modal-header">
            <h2 id={titleId} class="modal-title">
              {props.title}
            </h2>
            <button
              type="button"
              class="icon-btn"
              aria-label="Tutup dialog"
              onClick={() => props.onClose()}
            >
              <IconClose size={20} />
            </button>
          </div>
          {props.children}
        </div>
      </div>
    </Show>
  );
}
