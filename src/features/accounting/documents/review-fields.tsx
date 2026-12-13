"use client";

import type { ComponentProps, ReactNode } from "react";
import { get, type FieldPath } from "react-hook-form";
import { Field, useControlProps } from "@/components/form/form";
import { Badge } from "@/components/ui/badge";
import { Input, Select, Textarea } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import type { Mark, ReviewFormApi, ReviewValues } from "./review-model";

// The fields of the review form. A field the reader was not sure of, or
// did not find, is marked: a word next to its label, a sentence under it,
// and a tinted frame. The mark never depends on the colour alone.

const MARK_TEXT: Record<Mark, { badge: string; hint: string }> = {
  uncertain: {
    badge: "Check",
    hint: "The reader was not sure of this. Compare it with the file.",
  },
  missing: {
    badge: "Not found",
    hint: "The reader did not find this. Type it in from the file.",
  },
};

/** The frame of a marked control. */
const markClass = "border-gold-line bg-gold-soft";

/** The message of a field of the form, if it has one. */
export function fieldError(
  form: ReviewFormApi,
  name: FieldPath<ReviewValues>,
): string | null {
  const error = get(form.formState.errors, name) as
    { message?: unknown } | undefined;
  return typeof error?.message === "string" ? error.message : null;
}

export interface MarkedProps {
  form: ReviewFormApi;
  name: FieldPath<ReviewValues>;
  label: ReactNode;
  /** What the reader said about this field. */
  mark?: Mark | null;
  /** What the reader read, when the field says something else now. */
  read?: string | null;
  hint?: ReactNode;
  required?: boolean;
  fieldClassName?: string;
}

type ControlProps = ReturnType<typeof useControlProps>;

function Wired({ children }: { children: (props: ControlProps) => ReactNode }) {
  return <>{children(useControlProps())}</>;
}

function Frame({
  form,
  name,
  label,
  mark,
  read,
  hint,
  required,
  fieldClassName,
  children,
}: MarkedProps & { children: (props: ControlProps) => ReactNode }) {
  const note = mark ? MARK_TEXT[mark] : null;
  const under =
    note || hint || read ? (
      <>
        {note ? (
          <span className="block text-ink-muted">{note.hint}</span>
        ) : null}
        {hint ? <span className="block">{hint}</span> : null}
        {read ? (
          <span className="block">Read from the file: {read}</span>
        ) : null}
      </>
    ) : undefined;
  return (
    <Field
      label={label}
      required={required}
      error={fieldError(form, name)}
      hint={under}
      aside={note ? <Badge tone="attention">{note.badge}</Badge> : undefined}
      className={fieldClassName}
    >
      <Wired>{children}</Wired>
    </Field>
  );
}

/** A line of text, a day (`type="date"`), or a number typed as text. */
export function MarkedInput({
  form,
  name,
  label,
  mark,
  read,
  hint,
  required,
  fieldClassName,
  before,
  after,
  className,
  ...input
}: MarkedProps &
  Omit<ComponentProps<"input">, "name" | "form"> & {
    /** Before the value inside the frame: `€`. */
    before?: string;
    /** After the value inside the frame: `%`. */
    after?: string;
  }) {
  return (
    <Frame
      form={form}
      name={name}
      label={label}
      mark={mark}
      read={read}
      hint={hint}
      required={required}
      fieldClassName={fieldClassName}
    >
      {(control) => (
        <div className="relative">
          {before ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-subtle"
            >
              {before}
            </span>
          ) : null}
          <Input
            autoComplete="off"
            className={cn(
              before && "pl-7",
              after && "pr-9",
              (before || after || input.type === "date") && "tabular",
              mark && markClass,
              className,
            )}
            {...control}
            {...input}
            {...form.register(name)}
          />
          {after ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-13 text-ink-subtle"
            >
              {after}
            </span>
          ) : null}
        </div>
      )}
    </Frame>
  );
}

/** A euro amount, typed by the person. The panel works none out. */
export function MarkedMoney(
  props: MarkedProps & Omit<ComponentProps<"input">, "name" | "form" | "type">,
) {
  return (
    <MarkedInput inputMode="decimal" placeholder="0.00" before="€" {...props} />
  );
}

export function MarkedTextarea({
  form,
  name,
  label,
  mark,
  read,
  hint,
  required,
  fieldClassName,
  className,
  ...textarea
}: MarkedProps & Omit<ComponentProps<"textarea">, "name" | "form">) {
  return (
    <Frame
      form={form}
      name={name}
      label={label}
      mark={mark}
      read={read}
      hint={hint}
      required={required}
      fieldClassName={fieldClassName}
    >
      {(control) => (
        <Textarea
          className={cn(mark && markClass, className)}
          {...control}
          {...textarea}
          {...form.register(name)}
        />
      )}
    </Frame>
  );
}

export function MarkedSelect({
  form,
  name,
  label,
  mark,
  read,
  hint,
  required,
  fieldClassName,
  className,
  children,
  ...select
}: MarkedProps & Omit<ComponentProps<"select">, "name" | "form">) {
  return (
    <Frame
      form={form}
      name={name}
      label={label}
      mark={mark}
      read={read}
      hint={hint}
      required={required}
      fieldClassName={fieldClassName}
    >
      {(control) => (
        <Select
          className={cn(mark && markClass, className)}
          {...control}
          {...select}
          {...form.register(name)}
        >
          {children}
        </Select>
      )}
    </Frame>
  );
}
