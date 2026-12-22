"use client";
import { Icon } from "@redbelt/ui";
import { type InputHTMLAttributes, useState } from "react";

export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [shown, setShown] = useState(false);
  return (
    <div className="pw">
      <input {...props} className="input" type={shown ? "text" : "password"} />
      <button
        type="button"
        className="icon-btn"
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        onClick={() => setShown((s) => !s)}
      >
        <Icon name="eye" />
      </button>
    </div>
  );
}
