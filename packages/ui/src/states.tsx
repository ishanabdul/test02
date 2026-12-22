import type { ReactNode } from "react";
import { Icon, type IconName } from "./icon";

export function EmptyState({
  icon = "inbox",
  title,
  children,
}: {
  icon?: IconName;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <Icon name={icon} size={24} />
      <div className="empty__title">{title}</div>
      {children ? <div>{children}</div> : null}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="empty" role="alert">
      <Icon name="circle-alert" size={24} />
      <div className="empty__title">Something went wrong</div>
      <p>{message}</p>
      {onRetry ? (
        <button
          type="button"
          className="btn btn--secondary btn--sm"
          style={{ marginBlockStart: 12 }}
          onClick={onRetry}
        >
          <Icon name="refresh-cw" /> Try again
        </button>
      ) : null}
    </div>
  );
}

/** Table placeholder rows while loading. */
export function SkeletonRows({ columns, rows = 5 }: { columns: number; rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, r) => (
        <tr key={r} className="skeleton-row" aria-hidden="true">
          {Array.from({ length: columns }, (_, c) => (
            <td key={c}>
              <div className="skeleton" style={{ width: `${40 + ((r * 7 + c * 13) % 45)}%` }} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function Alert({
  tone,
  title,
  children,
}: {
  tone: "info" | "warning" | "danger" | "success";
  title?: string;
  children?: ReactNode;
}) {
  const icon: IconName =
    tone === "success"
      ? "circle-check"
      : tone === "info"
        ? "info"
        : tone === "warning"
          ? "triangle-alert"
          : "circle-alert";
  return (
    <div className={`alert alert--${tone}`} role={tone === "danger" ? "alert" : "status"}>
      <Icon name={icon} />
      <div>
        {title ? <div className="alert__title">{title}</div> : null}
        {children}
      </div>
    </div>
  );
}

export function Badge({
  tone,
  children,
}: {
  tone?: "success" | "warning" | "danger" | "info" | "brand" | "plain";
  children: ReactNode;
}) {
  return <span className={`badge${tone ? ` badge--${tone}` : ""}`}>{children}</span>;
}
