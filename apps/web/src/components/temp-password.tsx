"use client";
import { Alert, Icon } from "@redbelt/ui";
import { useState } from "react";

/** Shows a one-time temporary password. It is never stored by the app; closing hides it for good. */
export function TempPassword({ email, password }: { email: string; password: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="stack">
      <Alert tone="warning" title="Shown only once">
        Give this temporary password to the person securely, for example in person. They must change it when
        they first sign in. It cannot be shown again; if it is lost, reset the password.
      </Alert>
      <div>
        <div className="label">Email</div>
        <div>{email}</div>
      </div>
      <div>
        <div className="label">Temporary password</div>
        <div className="row" style={{ gap: 8 }}>
          <code className="secret mono" data-testid="temp-password">
            {password}
          </code>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => {
              void navigator.clipboard?.writeText(password).then(
                () => setCopied(true),
                () => setCopied(false),
              );
            }}
          >
            <Icon name={copied ? "check" : "file-text"} /> {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
    </div>
  );
}
