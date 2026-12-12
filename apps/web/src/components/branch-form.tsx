"use client";
import { Field } from "@redbelt/ui";
import { useMemo } from "react";

export interface BranchFormValues {
  code: string;
  name: string;
  addressLine: string;
  city: string;
  region: string;
  phone: string;
  email: string;
  timezone: string;
  openedOn: string;
}

export const emptyBranch: BranchFormValues = {
  code: "",
  name: "",
  addressLine: "",
  city: "",
  region: "",
  phone: "",
  email: "",
  timezone: "Asia/Dubai",
  openedOn: "",
};

export function validateBranch(v: BranchFormValues, creating: boolean): Record<string, string> {
  const e: Record<string, string> = {};
  if (creating && !/^[A-Z0-9][A-Z0-9-]{1,15}$/.test(v.code.trim().toUpperCase()))
    e.code = "Use 2–16 letters, digits or dashes, e.g. SMNM. The code cannot be changed later.";
  if (v.name.trim().length < 2) e.name = "Enter the branch name.";
  if (v.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email))
    e.email = "Enter a valid email address, or leave it empty.";
  if (!v.timezone) e.timezone = "Choose a time zone.";
  return e;
}

/** Body for POST/PATCH: empty strings become null; code only on create. */
export function branchBody(v: BranchFormValues, creating: boolean) {
  const opt = (s: string) => (s.trim() ? s.trim() : null);
  return {
    ...(creating ? { code: v.code.trim().toUpperCase() } : {}),
    name: v.name.trim(),
    addressLine: opt(v.addressLine),
    city: opt(v.city),
    region: opt(v.region),
    phone: opt(v.phone),
    email: opt(v.email),
    timezone: v.timezone,
    openedOn: opt(v.openedOn),
  };
}

export function BranchFields({
  values,
  onChange,
  errors,
  creating,
}: {
  values: BranchFormValues;
  onChange: (v: BranchFormValues) => void;
  errors: Record<string, string>;
  creating: boolean;
}) {
  const zones = useMemo(() => {
    try {
      return Intl.supportedValuesOf("timeZone");
    } catch {
      return ["Asia/Dubai"];
    }
  }, []);
  const set = (k: keyof BranchFormValues) => (e: { target: { value: string } }) =>
    onChange({ ...values, [k]: e.target.value });

  return (
    <>
      {creating ? (
        <Field
          label="Branch code"
          help="Short code used on documents. It cannot be changed later."
          error={errors.code}
        >
          {(p) => (
            <input
              {...p}
              className="input mono"
              value={values.code}
              onChange={set("code")}
              maxLength={16}
              autoCapitalize="characters"
            />
          )}
        </Field>
      ) : null}
      <Field label="Name" error={errors.name}>
        {(p) => <input {...p} className="input" value={values.name} onChange={set("name")} maxLength={120} />}
      </Field>
      <Field label="Address" optional error={errors.addressLine}>
        {(p) => (
          <input
            {...p}
            className="input"
            value={values.addressLine}
            onChange={set("addressLine")}
            maxLength={200}
          />
        )}
      </Field>
      <div className="grid-2" style={{ marginBlockStart: 16 }}>
        <Field label="City" optional error={errors.city}>
          {(p) => (
            <input {...p} className="input" value={values.city} onChange={set("city")} maxLength={80} />
          )}
        </Field>
        <Field label="Emirate / region" optional error={errors.region}>
          {(p) => (
            <input {...p} className="input" value={values.region} onChange={set("region")} maxLength={80} />
          )}
        </Field>
      </div>
      <div className="grid-2" style={{ marginBlockStart: 16 }}>
        <Field label="Phone" optional error={errors.phone}>
          {(p) => (
            <input
              {...p}
              className="input"
              type="tel"
              value={values.phone}
              onChange={set("phone")}
              maxLength={32}
            />
          )}
        </Field>
        <Field label="Email" optional error={errors.email}>
          {(p) => (
            <input
              {...p}
              className="input"
              type="email"
              value={values.email}
              onChange={set("email")}
              maxLength={254}
            />
          )}
        </Field>
      </div>
      <div className="grid-2" style={{ marginBlockStart: 16 }}>
        <Field label="Time zone" help="Used for this branch's business dates." error={errors.timezone}>
          {(p) => (
            <select {...p} className="select" value={values.timezone} onChange={set("timezone")}>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Opened on" optional error={errors.openedOn}>
          {(p) => (
            <input {...p} className="input" type="date" value={values.openedOn} onChange={set("openedOn")} />
          )}
        </Field>
      </div>
      {creating ? (
        <p className="help" style={{ marginBlockStart: 16 }}>
          Currency: AED. It is fixed once the branch is created.
        </p>
      ) : null}
    </>
  );
}
