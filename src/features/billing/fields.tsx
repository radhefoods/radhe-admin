"use client";

import type { ComponentProps, ReactNode, Ref } from "react";
import { Field, useControlProps } from "@/components/form/form";
import { Input, Select, Textarea } from "@/components/ui/input";
import { cn } from "@/lib/cn";

// Controls for the forms of the area that hold their own state (the
// document form, the dialogs of a document). Each sits in a `Field`, so
// its label, hint and error are tied to it as everywhere in the panel.

interface Labelled {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  optional?: boolean;
  fieldClassName?: string;
}

function WiredInput({
  inputRef,
  ...props
}: ComponentProps<"input"> & { inputRef?: Ref<HTMLInputElement> }) {
  return <Input {...useControlProps()} {...props} ref={inputRef} />;
}

function WiredTextarea(props: ComponentProps<"textarea">) {
  return <Textarea {...useControlProps()} {...props} />;
}

function WiredSelect(props: ComponentProps<"select">) {
  return <Select {...useControlProps()} {...props} />;
}

/** A text field that reports what was typed. */
export function TextControl({
  label,
  hint,
  error,
  required,
  optional,
  fieldClassName,
  value,
  onValue,
  inputRef,
  className,
  ...input
}: Labelled &
  Omit<ComponentProps<"input">, "value" | "onChange"> & {
    value: string;
    onValue: (value: string) => void;
    inputRef?: Ref<HTMLInputElement>;
  }) {
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      required={required}
      optional={optional}
      className={fieldClassName}
    >
      <WiredInput
        autoComplete="off"
        {...input}
        inputRef={inputRef}
        className={className}
        value={value}
        onChange={(event) => onValue(event.target.value)}
      />
    </Field>
  );
}

/** An amount or a number: right for a thumb, figures in line. */
export function NumberControl({
  className,
  ...props
}: ComponentProps<typeof TextControl>) {
  return (
    <TextControl
      inputMode="decimal"
      {...props}
      className={cn("tabular", className)}
    />
  );
}

/** A day (`YYYY-MM-DD`), with the browser's own date picker. */
export function DayControl(props: ComponentProps<typeof TextControl>) {
  return <TextControl type="date" {...props} className="tabular" />;
}

export function TextareaControl({
  label,
  hint,
  error,
  required,
  optional,
  fieldClassName,
  value,
  onValue,
  ...input
}: Labelled &
  Omit<ComponentProps<"textarea">, "value" | "onChange"> & {
    value: string;
    onValue: (value: string) => void;
  }) {
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      required={required}
      optional={optional}
      className={fieldClassName}
    >
      <WiredTextarea
        {...input}
        value={value}
        onChange={(event) => onValue(event.target.value)}
      />
    </Field>
  );
}

export function SelectControl<T extends string>({
  label,
  hint,
  error,
  required,
  optional,
  fieldClassName,
  value,
  onValue,
  options,
  ...select
}: Labelled &
  Omit<ComponentProps<"select">, "value" | "onChange" | "children"> & {
    value: T;
    onValue: (value: T) => void;
    options: readonly { value: T; label: string }[];
  }) {
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      required={required}
      optional={optional}
      className={fieldClassName}
    >
      <WiredSelect
        {...select}
        value={value}
        onChange={(event) => onValue(event.target.value as T)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </WiredSelect>
    </Field>
  );
}
