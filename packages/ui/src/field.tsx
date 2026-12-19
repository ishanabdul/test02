import { type ReactNode, useId } from "react";
import { Icon } from "./icon";

interface FieldProps {
  label: string;
  optional?: boolean;
  help?: ReactNode;
  error?: string;
  children: (props: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode;
}

/** Label above, control, help or error below (error says how to fix it). */
export function Field({ label, optional, help, error, children }: FieldProps) {
  const id = useId();
  const describedBy = error ? `${id}-err` : help ? `${id}-help` : undefined;
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label} {optional ? <span className="opt">(optional)</span> : null}
      </label>
      {children({
        id,
        ...(error ? { "aria-invalid": true as const } : {}),
        ...(describedBy ? { "aria-describedby": describedBy } : {}),
      })}
      {error ? (
        <div className="error-text" id={`${id}-err`}>
          <Icon name="circle-alert" /> {error}
        </div>
      ) : help ? (
        <div className="help" id={`${id}-help`}>
          {help}
        </div>
      ) : null}
    </div>
  );
}
