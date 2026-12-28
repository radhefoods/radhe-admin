"use client";

import { ArrowDown, ArrowUp, ChevronDown, Plus, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { useFieldArray } from "react-hook-form";
import { ActionButton } from "@/components/domain/permission";
import { DateTime } from "@/components/domain/values";
import {
  BilingualField,
  UnitField,
  UnsavedGuard,
} from "@/components/form/fields";
import {
  FormError,
  TextareaField,
  TextField,
  fieldMessage,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/controls";
import { Input } from "@/components/ui/input";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Skeleton,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { useFollowSaved } from "@/features/settings/queries";
import { LockableFields, SettingRow } from "@/features/settings/settings-card";
import { errorMessage } from "@/lib/api/error-text";
import { fieldProblems, hasErrorCode } from "@/lib/api/errors";
import { CHATBOT_RULES as R, type Chatbot } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { pageFailed } from "@/lib/query/page-state";
import { SETUP_GUIDE, chatbotState, failureText, formatUsd } from "./chatbot";
import { PromptDialog } from "./prompt-dialog";
import { useChatbot, useSaveChatbot } from "./queries";
import {
  chatbotDefaults,
  chatbotPatch,
  chatbotSettingsSchema,
} from "./settings-schema";

const range = ({ min, max }: { min: number; max: number }) =>
  `${min.toLocaleString("en")} to ${max.toLocaleString("en")}.`;

// --- The state ---------------------------------------------------------------

/**
 * Whether the assistant answers, in words, with the main switch. The
 * switch saves at once: switching on asks first, because customers see the
 * chat from that moment.
 */
function StateCard({ chatbot }: { chatbot: Chatbot }) {
  const { settings, status } = chatbot;
  const state = chatbotState(chatbot);
  const manage = useCan()("chatbot.manage");
  const save = useSaveChatbot();
  const [asking, setAsking] = useState(false);
  const switchId = useId();

  async function set(enabled: boolean): Promise<void> {
    const saved = await save.mutateAsync({ enabled });
    notify.success(
      enabled ? "Assistant switched on" : "Assistant switched off",
      enabled
        ? saved.status.active
          ? "Customers see the chat in the shop."
          : "It answers as soon as the server is connected to AWS."
        : "The shop shows no chat.",
    );
  }

  return (
    <Card aria-label="State of the assistant" className="max-w-4xl">
      <CardHeader
        title="State"
        actions={<Badge tone={state.tone}>{state.label}</Badge>}
      />
      <CardBody className="flex flex-col gap-4">
        <p className="text-sm text-ink">{state.text}</p>

        {state.key === "not_connected" ? (
          <Alert tone="warning" title="What is missing">
            The server needs AWS keys with the right to ask the model. The steps
            are in the AWS setup guide of the API (<code>{SETUP_GUIDE}</code>).
            No key is entered in the panel.
          </Alert>
        ) : null}

        {status.lastFailure ? (
          <Alert tone="warning" title="The model did not answer">
            <p>
              <DateTime value={status.lastFailure.at} />:{" "}
              {failureText(status.lastFailure.reason)}.
            </p>
            {status.lastFailure.message ? (
              <p className="mt-1 text-xs break-words opacity-80">
                {status.lastFailure.message}
              </p>
            ) : null}
          </Alert>
        ) : null}

        <div className="flex items-start gap-3 border-t border-line pt-4">
          <Switch
            id={switchId}
            checked={settings.enabled}
            disabled={!manage || !status.configured || save.isPending}
            aria-describedby={`${switchId}-hint`}
            onCheckedChange={(next) => {
              if (next) setAsking(true);
              else
                void set(false).catch((error: unknown) =>
                  notify.error(error, "The assistant was not switched off"),
                );
            }}
          />
          <div className="flex min-w-0 flex-col gap-0.5">
            <label htmlFor={switchId} className="text-13 font-medium text-ink">
              Assistant on
            </label>
            <p id={`${switchId}-hint`} className="text-13 text-ink-muted">
              {!status.configured
                ? "It can be switched on once the server is connected to AWS."
                : !manage
                  ? "Your role can read the settings, not change them."
                  : "On: the shop shows the chat and the assistant answers customers."}
            </p>
          </div>
        </div>
      </CardBody>

      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Switch the assistant on?"
        description="Customers will see the chat in the shop."
        confirmLabel="Switch on"
        onConfirm={() => set(true)}
      />
    </Card>
  );
}

// --- The form ----------------------------------------------------------------

/** One group of settings inside the form, with its heading. */
function Group({
  title,
  description,
  children,
}: {
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-4 border-t border-line pt-5 first:border-t-0 first:pt-0"
    >
      <div className="flex flex-col gap-0.5">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        <p className="text-13 text-ink-muted">{description}</p>
      </div>
      {children}
    </section>
  );
}

/** The fixed rules of the assistant, folded away until asked for. Read-only. */
function FixedRules({ rules }: { rules: string }) {
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState(false);
  const id = useId();
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line bg-sunken/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="flex items-center gap-1.5 rounded-sm text-13 font-semibold text-ink"
        >
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-4 text-ink-subtle transition-transform duration-200",
              !open && "-rotate-90",
            )}
          />
          Fixed rules
        </button>
        <Button variant="link" onClick={() => setPrompt(true)}>
          Show everything the assistant is told
        </Button>
      </div>
      <p className="text-13 text-ink-muted">
        These rules always apply. Your instructions are added to them.
      </p>
      <pre
        id={id}
        hidden={!open}
        tabIndex={open ? 0 : undefined}
        aria-label="Fixed rules of the assistant"
        className="max-h-96 overflow-auto rounded-md border border-line bg-surface p-3 font-sans text-13 whitespace-pre-wrap text-ink"
      >
        {rules}
      </pre>
      <PromptDialog open={prompt} onOpenChange={setPrompt} />
    </div>
  );
}

function ChatbotForm({ chatbot }: { chatbot: Chatbot }) {
  const saved = chatbot.settings;
  const { spend } = chatbot.status;
  const defaults = chatbotDefaults(saved);
  const form = useZodForm(chatbotSettingsSchema, { defaultValues: defaults });
  useFollowSaved(form, defaults);
  const questions = useFieldArray({
    control: form.control,
    name: "suggestions",
  });
  const save = useSaveChatbot();
  const manage = useCan()("chatbot.manage");
  const dirty = form.formState.isDirty;

  const [refusal, setRefusal] = useState<string | null>(null);

  const { onSubmit, state, pending } = useSubmit(form, async (values) => {
    setRefusal(null);
    const patch = chatbotPatch(values, saved);
    if (Object.keys(patch).length === 0) {
      form.reset(chatbotDefaults(saved));
      return;
    }
    try {
      const result = await save.mutateAsync(patch);
      form.reset(chatbotDefaults(result.settings));
      notify.success(
        "Settings of the assistant saved",
        "They apply from the next question of a customer.",
      );
    } catch (error) {
      // The API names the rule that was broken (a month below a day) as a
      // sentence, not as the problem of a field: show its sentence.
      if (
        hasErrorCode(error, "VALIDATION_FAILED") &&
        Object.keys(fieldProblems(error)).length === 0 &&
        error.message
      ) {
        setRefusal(error.message);
        return;
      }
      throw error;
    }
  });

  const instructions = form.watch("instructions");
  const listError = fieldMessage(form, "suggestions");

  return (
    <Card className="max-w-4xl">
      <form onSubmit={onSubmit} noValidate>
        <CardHeader
          title="Settings of the assistant"
          description="What the assistant is called and says first, what it is told, the model it asks and the limits that keep the cost small. Only what was changed is saved."
        />
        <CardBody className="flex flex-col gap-5">
          <UnsavedGuard when={dirty} />

          <Group
            title="Name and welcome"
            description="Shown in the chat window of the shop, in the language of the customer."
          >
            <LockableFields locked={!manage}>
              <BilingualField
                form={form}
                name="name"
                label="Name"
                maxLength={R.nameMax}
                hint={`Both languages, up to ${R.nameMax} characters.`}
              />
              <BilingualField
                form={form}
                name="welcome"
                label="Welcome message"
                multiline
                rows={3}
                maxLength={R.welcomeMax}
                counter
                hint="Keep the words AI assistant / KI-Assistent: customers must be told that an AI answers."
              />
            </LockableFields>
          </Group>

          <Group
            title="Suggested questions"
            description={`Buttons a customer can press instead of typing: up to ${R.suggestionsMax}, in this order, each in English and German.`}
          >
            <LockableFields locked={!manage} className="gap-3">
              {questions.fields.length === 0 ? (
                <p className="text-13 text-ink-muted">
                  No question is suggested: the chat starts with the welcome
                  message alone.
                </p>
              ) : (
                <ol className="flex flex-col gap-3">
                  {questions.fields.map((field, index) => {
                    const number = index + 1;
                    return (
                      <li
                        key={field.id}
                        aria-label={`Question ${number}`}
                        className="flex items-start gap-2"
                      >
                        <span
                          aria-hidden="true"
                          className="flex h-ctl w-5 shrink-0 items-center text-13 text-ink-subtle tabular"
                        >
                          {number}
                        </span>
                        <div className="grid min-w-0 flex-1 gap-2 md:grid-cols-2">
                          {(["en", "de"] as const).map((language) => {
                            const path =
                              `suggestions.${index}.${language}` as const;
                            const error = fieldMessage(form, path);
                            return (
                              <div
                                key={language}
                                className="flex min-w-0 flex-col gap-1"
                              >
                                <Input
                                  lang={language}
                                  aria-label={`Question ${number} in ${language === "en" ? "English" : "German"}`}
                                  aria-invalid={error ? true : undefined}
                                  placeholder={
                                    language === "en" ? "English" : "German"
                                  }
                                  maxLength={R.suggestionMax}
                                  autoComplete="off"
                                  {...form.register(path)}
                                />
                                {error ? (
                                  <p className="text-13 text-danger-fg">
                                    {error}
                                  </p>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                        {manage ? (
                          <div className="flex shrink-0 items-center">
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Move question ${number} up`}
                              disabled={index === 0}
                              onClick={() => questions.move(index, index - 1)}
                            >
                              <ArrowUp />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Move question ${number} down`}
                              disabled={index === questions.fields.length - 1}
                              onClick={() => questions.move(index, index + 1)}
                            >
                              <ArrowDown />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Remove question ${number}`}
                              onClick={() => questions.remove(index)}
                            >
                              <X />
                            </Button>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
              )}
              {listError ? (
                <p role="alert" className="text-13 text-danger-fg">
                  {listError}
                </p>
              ) : null}
              {manage ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-13 text-ink-subtle tabular">
                    {questions.fields.length} of {R.suggestionsMax} questions
                  </p>
                  {questions.fields.length < R.suggestionsMax ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<Plus />}
                      onClick={() => questions.append({ en: "", de: "" })}
                    >
                      Add a question
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </LockableFields>
          </Group>

          <Group
            title="Instructions"
            description="What the assistant should know or do beyond its fixed rules: the tone, what to recommend, what to leave out."
          >
            <FixedRules rules={chatbot.rules} />
            <LockableFields locked={!manage}>
              <TextareaField
                form={form}
                name="instructions"
                label="Instructions"
                rows={8}
                maxLength={R.instructionsMax}
                optional
                aside={
                  <span className="text-xs text-ink-subtle tabular">
                    {instructions.length.toLocaleString("en")} of{" "}
                    {R.instructionsMax.toLocaleString("en")} characters
                  </span>
                }
                hint="They never override the fixed rules."
              />
            </LockableFields>
          </Group>

          <Group
            title="Model"
            description="Which model at Amazon Bedrock is asked, and what it costs. The prices are only used to count the cost."
          >
            <LockableFields locked={!manage}>
              <Alert tone="info">
                Change these only with the AWS setup guide (
                <code>{SETUP_GUIDE}</code>).
              </Alert>
              <TextField
                form={form}
                name="model.id"
                label="Model id"
                autoComplete="off"
                spellCheck={false}
                maxLength={R.modelIdMax}
                className="font-mono text-13"
                hint="A model id or inference profile id of Amazon Bedrock."
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <UnitField
                  form={form}
                  name="model.temperature"
                  label="Temperature"
                  decimal
                  hint={`${range(R.temperature)} 0 gives the same answer to the same question.`}
                />
                <UnitField
                  form={form}
                  name="model.maxOutputTokens"
                  label="Longest answer"
                  unit="tokens"
                  hint={range(R.maxOutputTokens)}
                />
                <UnitField
                  form={form}
                  name="model.inputPricePerMillion"
                  label="Price per million tokens read"
                  unit="US$"
                  decimal
                  hint={`US dollars, ${range(R.price)}`}
                />
                <UnitField
                  form={form}
                  name="model.outputPricePerMillion"
                  label="Price per million tokens written"
                  unit="US$"
                  decimal
                  hint={`US dollars, ${range(R.price)}`}
                />
              </div>
            </LockableFields>
          </Group>

          <Group
            title="Limits"
            description="How much a customer can write, how much the model is given, and what it may cost. When a budget is used up, customers are pointed to customer support."
          >
            <LockableFields locked={!manage}>
              <div className="grid gap-4 sm:grid-cols-3">
                <UnitField
                  form={form}
                  name="limits.messageLength"
                  label="Characters per message"
                  unit="chars"
                  hint={range(R.messageLength)}
                />
                <UnitField
                  form={form}
                  name="limits.messagesPerConversation"
                  label="Messages per conversation"
                  hint={range(R.messagesPerConversation)}
                />
                <UnitField
                  form={form}
                  name="limits.historyMessages"
                  label="Earlier messages for the model"
                  hint={range(R.historyMessages)}
                />
              </div>
              <SettingRow
                explanation={
                  <>
                    Spent today:{" "}
                    <strong className="font-semibold text-ink tabular">
                      {formatUsd(spend.todayUsd)}
                    </strong>{" "}
                    of {formatUsd(spend.dailyBudgetUsd)}.
                  </>
                }
              >
                <UnitField
                  form={form}
                  name="limits.dailyBudgetUsd"
                  label="Budget per day"
                  unit="US$"
                  decimal
                  hint={`US dollars, ${range(R.dailyBudgetUsd)}`}
                />
              </SettingRow>
              <SettingRow
                explanation={
                  <>
                    Spent this month:{" "}
                    <strong className="font-semibold text-ink tabular">
                      {formatUsd(spend.monthUsd)}
                    </strong>{" "}
                    of {formatUsd(spend.monthlyBudgetUsd)}.
                  </>
                }
              >
                <UnitField
                  form={form}
                  name="limits.monthlyBudgetUsd"
                  label="Budget per month"
                  unit="US$"
                  decimal
                  hint={`US dollars, ${range(R.monthlyBudgetUsd)} Not below the budget of a day.`}
                />
              </SettingRow>
              <SettingRow explanation="A conversation is deleted this many days after its last message. The figures stay: they name nobody.">
                <UnitField
                  form={form}
                  name="retentionDays"
                  label="Conversations are kept"
                  unit="days"
                  hint={range(R.retentionDays)}
                />
              </SettingRow>
            </LockableFields>
          </Group>

          {refusal ? (
            <Alert tone="danger" title="The API refused the settings">
              {refusal}
            </Alert>
          ) : null}
          <FormError state={state} />
        </CardBody>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line px-4 py-3 sm:px-5">
          <p className="text-13 text-ink-subtle" aria-live="polite">
            {!manage
              ? "Your role can read the settings, not change them."
              : dirty
                ? "Changes are not saved yet."
                : "No unsaved changes."}
          </p>
          {manage ? (
            <ActionButton
              permission="chatbot.manage"
              type="submit"
              variant="primary"
              loading={pending}
              disabled={!dirty}
            >
              Save the settings
            </ActionButton>
          ) : null}
        </div>
      </form>
    </Card>
  );
}

/** The tab "Settings": the state with the main switch, then the form. */
export function SettingsTab() {
  const query = useChatbot();
  if (pageFailed(query)) {
    return (
      <Alert
        tone="danger"
        title="The settings of the assistant could not be loaded"
        actions={
          <Button size="sm" onClick={() => void query.refetch()}>
            Try again
          </Button>
        }
      >
        {errorMessage(query.error)}
      </Alert>
    );
  }
  if (!query.data) {
    return (
      <div className="flex max-w-4xl flex-col gap-4" aria-busy="true">
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-[32rem] w-full" />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <StateCard chatbot={query.data} />
      <ChatbotForm chatbot={query.data} />
    </div>
  );
}
