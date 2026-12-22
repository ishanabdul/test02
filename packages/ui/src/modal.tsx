"use client";
import { type ReactNode, useEffect, useId, useRef } from "react";
import { Icon } from "./icon";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Buttons for the footer. */
  footer?: ReactNode;
  /** Wrap body + footer in a form; Enter submits. */
  onSubmit?: () => void;
  variant?: "dialog" | "drawer";
  /** Prevent closing (e.g. while a request is in flight). */
  busy?: boolean;
}

/**
 * Modal dialog or side drawer on the native <dialog> element: the browser provides the focus trap,
 * Escape to close and an inert page behind it.
 */
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  onSubmit,
  variant = "dialog",
  busy = false,
}: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  const content = (
    <>
      <div className={variant === "drawer" ? "drawer__head" : "dialog__head row"}>
        <h2
          id={titleId}
          className={variant === "drawer" ? "drawer__title" : "dialog__title"}
          style={variant === "dialog" ? { flex: 1 } : undefined}
        >
          {title}
        </h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose} disabled={busy}>
          <Icon name="x" />
        </button>
      </div>
      <div className={variant === "drawer" ? "drawer__body" : "dialog__body"}>{children}</div>
      {footer ? <div className={variant === "drawer" ? "drawer__foot" : "dialog__foot"}>{footer}</div> : null}
    </>
  );

  return (
    <dialog
      ref={ref}
      className={variant}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        // Click on the backdrop (the dialog element itself, outside its content box) closes it.
        if (e.target === ref.current && !busy) onClose();
      }}
    >
      {open ? (
        onSubmit ? (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) onSubmit();
            }}
            style={variant === "dialog" ? { display: "block" } : undefined}
          >
            {content}
          </form>
        ) : (
          <div
            style={
              variant === "drawer" ? { display: "flex", flexDirection: "column", height: "100%" } : undefined
            }
          >
            {content}
          </div>
        )
      ) : null}
    </dialog>
  );
}
