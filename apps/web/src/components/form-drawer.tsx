"use client";
import { Alert, Field, Modal } from "@redbelt/ui";
import { type ReactNode, useState } from "react";
import { ApiError, errorMessage } from "@/lib/api";

/** Drawer with a form, a failure banner and Cancel / primary buttons. */
export function FormDrawer({
  title,
  action,
  busy,
  failure,
  danger,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  action: string;
  busy: boolean;
  failure: string | null;
  danger?: boolean;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <Modal
      variant="drawer"
      open
      onClose={onClose}
      title={title}
      busy={busy}
      onSubmit={onSubmit}
      footer={
        <>
          <button type="button" className="btn btn--secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className={`btn ${danger ? "btn--danger" : "btn--primary"}`} disabled={busy}>
            {busy ? "Saving…" : action}
          </button>
        </>
      }
    >
      {failure ? (
        <div style={{ marginBlockEnd: 16 }}>
          <Alert tone="danger">{failure}</Alert>
        </div>
      ) : null}
      <div className="stack">{children}</div>
    </Modal>
  );
}

export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setFailure(null);
    try {
      await fn();
    } catch (e) {
      if (e instanceof ApiError && e.code === "VALIDATION_FAILED") setErrors(e.fieldErrors());
      else setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, failure, errors, setErrors, setFailure, run };
}

export function ReasonDialog(props: {
  title: string;
  intro: string;
  action: string;
  danger?: boolean;
  onClose: () => void;
  send: (reason: string) => Promise<unknown>;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const f = useSubmit();
  return (
    <FormDrawer
      title={props.title}
      action={props.action}
      danger={props.danger}
      busy={f.busy}
      failure={f.failure}
      onClose={props.onClose}
      onSubmit={() => {
        if (reason.trim().length < 3)
          return f.setErrors({ reason: "Give a reason of at least 3 characters." });
        void f.run(async () => {
          await props.send(reason.trim());
          props.onDone();
        });
      }}
    >
      <p>{props.intro}</p>
      <Field label="Reason" error={f.errors.reason}>
        {(p) => (
          <textarea
            {...p}
            className="textarea"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
          />
        )}
      </Field>
    </FormDrawer>
  );
}
