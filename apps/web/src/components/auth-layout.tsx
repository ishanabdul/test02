import type { ReactNode } from "react";
import { BeltArt, Brandmark } from "./brand";

/** Sign-in and password screens: an indigo panel with the belt, the form on the right. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth-split">
      <aside className="auth-panel" aria-hidden="true">
        <BeltArt />
        <Brandmark />
        <p className="auth-panel__line">The staff workspace for every Red Belt branch.</p>
      </aside>
      <div className="auth-page">{children}</div>
    </div>
  );
}
