"use client";

import { useId, useState, type FormEvent } from "react";
import { ActionButton } from "@/components/domain/permission";
import { DateTime } from "@/components/domain/values";
import {
  BilingualField,
  SwitchField,
  UnitField,
  UnsavedGuard,
} from "@/components/form/fields";
import { useSubmit, useZodForm } from "@/components/form/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Skeleton,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import {
  FigureTile,
  formatCount,
  formatPercent,
} from "@/features/analytics/kpi";
import {
  customProblem,
  queryOf,
  spanText,
  type RangeState,
} from "@/features/analytics/range";
import { RangePicker } from "@/features/analytics/range-picker";
import {
  COOKIE_ACTION_LABEL,
  COOKIE_CATEGORY_LABEL,
  COOKIE_SOURCE_LABEL,
  COOKIE_TEXT_MAX,
  cookieConsentDefaults,
  cookieConsentSchema,
  isConsentId,
  kindsSwitchedOn,
  listOf,
  toCookieConsentInput,
  type CookieConsentValues,
} from "@/features/cookie-consent/cookie-consent";
import {
  useCookieConsent,
  useCookieConsentRecords,
  useCookieConsentStats,
  useSaveCookieConsent,
} from "@/features/cookie-consent/queries";
import { describeError } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import {
  COOKIE_CATEGORIES,
  DEFAULT_ANALYTICS_PRESET,
  type CookieCategory,
  type CookieConsentRecord,
  type CookieConsentSettings,
  type CookieShare,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format/names";
import { useFollowSaved } from "./queries";
import { SettingRow, SettingsFormCard } from "./settings-card";

const KIND_EXPLANATION: Record<CookieCategory, string> = {
  personalization:
    "Off: the banner does not offer this kind, and it counts as refused for every visitor.",
  marketing:
    "Off: the banner does not offer this kind, and it counts as refused for every visitor.",
  analytics:
    "Off: the banner does not offer this kind, and it counts as refused. The carts of visitors are then no longer recorded.",
};

function CookieConsentForm({ saved }: { saved: CookieConsentSettings }) {
  const defaults = cookieConsentDefaults(saved);
  const form = useZodForm(cookieConsentSchema, { defaultValues: defaults });
  useFollowSaved(form, defaults);
  const save = useSaveCookieConsent();
  /** The values that wait for the admin's yes: they switch a kind on. */
  const [waiting, setWaiting] = useState<CookieConsentValues | null>(null);

  const store = async (values: CookieConsentValues) => {
    const { cookieConsent } = await save.mutateAsync(
      toCookieConsentInput(values),
    );
    form.reset(cookieConsentDefaults(cookieConsent));
    notify.success(
      "Cookie consent saved",
      cookieConsent.version !== saved.version
        ? `Version ${cookieConsent.version}: every visitor is asked again.`
        : "The banner of the shop shows it at once.",
    );
  };
  const { onSubmit, state, pending } = useSubmit(form, async (values) => {
    // A kind that was off and is switched on asks every visitor again: say so first.
    if (kindsSwitchedOn(saved, values).length > 0) {
      setWaiting(values);
      return;
    }
    await store(values);
  });
  const switchedOn = waiting ? kindsSwitchedOn(saved, waiting) : [];

  return (
    <>
      <SettingsFormCard
        title="Cookie consent"
        description="What the cookie banner of the shop asks. Required cookies are always on; the other three kinds a visitor can refuse."
        onSubmit={onSubmit}
        state={state}
        pending={pending}
        dirty={form.formState.isDirty}
        saveLabel="Save the cookie consent"
        className="max-w-4xl"
      >
        <UnsavedGuard when={form.formState.isDirty} />
        <SettingRow explanation="Off: the shop shows no banner and uses required cookies only.">
          <SwitchField
            form={form}
            name="enabled"
            label="Show the cookie banner"
          />
        </SettingRow>

        <fieldset className="flex min-w-0 flex-col gap-3 border-t border-line pt-5">
          <legend className="sr-only">Required cookies</legend>
          <div className="flex flex-wrap items-center gap-2">
            <p aria-hidden="true" className="text-sm font-semibold text-ink">
              Required cookies
            </p>
            <Badge tone="success" dot={false}>
              Always on
            </Badge>
          </div>
          <BilingualField
            form={form}
            name="required.title"
            label="Title"
            requiredEn
            maxLength={COOKIE_TEXT_MAX}
          />
          <BilingualField
            form={form}
            name="required.description"
            label="Description"
            requiredEn
            multiline
            maxLength={COOKIE_TEXT_MAX}
          />
        </fieldset>

        {COOKIE_CATEGORIES.map((category) => (
          <fieldset
            key={category}
            className="flex min-w-0 flex-col gap-3 border-t border-line pt-5"
          >
            <legend className="sr-only">
              {COOKIE_CATEGORY_LABEL[category]}
            </legend>
            <p aria-hidden="true" className="text-sm font-semibold text-ink">
              {COOKIE_CATEGORY_LABEL[category]}
            </p>
            <SettingRow explanation={KIND_EXPLANATION[category]}>
              <SwitchField
                form={form}
                name={`categories.${category}.enabled`}
                label={`Offer ${COOKIE_CATEGORY_LABEL[category]}`}
              />
            </SettingRow>
            <BilingualField
              form={form}
              name={`categories.${category}.title`}
              label="Title"
              requiredEn
              maxLength={COOKIE_TEXT_MAX}
            />
            <BilingualField
              form={form}
              name={`categories.${category}.description`}
              label="Description"
              requiredEn
              multiline
              maxLength={COOKIE_TEXT_MAX}
            />
          </fieldset>
        ))}

        <fieldset className="flex min-w-0 flex-col gap-5 border-t border-line pt-5">
          <legend className="sr-only">Periods</legend>
          <SettingRow explanation="A choice older than this is asked again.">
            <UnitField
              form={form}
              name="renewAfterDays"
              label="Ask again after"
              unit="days"
              required
              hint="1 to 730 days."
            />
          </SettingRow>
          <SettingRow explanation="Every decision of a visitor is kept this long as its proof, then deleted.">
            <UnitField
              form={form}
              name="keepRecordsDays"
              label="Keep records for"
              unit="days"
              required
              hint="30 to 3,650 days."
            />
          </SettingRow>
        </fieldset>
        <p className="border-t border-line pt-4 text-13 text-ink-muted">
          An empty German text falls back to the English one. Switching a kind
          on that was off asks every visitor again.
        </p>
      </SettingsFormCard>

      <ConfirmDialog
        open={waiting !== null}
        onOpenChange={(open) => (open ? undefined : setWaiting(null))}
        title="Every visitor will be asked again"
        description={
          <>
            You switch on{" "}
            {listOf(switchedOn.map((kind) => COOKIE_CATEGORY_LABEL[kind]))},
            which was off. Nobody decided about a kind that was not offered, so
            the shop shows the banner again to every visitor, whatever they
            chose before.
          </>
        }
        confirmLabel="Save and ask again"
        onConfirm={async () => {
          if (waiting) await store(waiting);
        }}
      />
    </>
  );
}

/** The version of the banner, and the button that asks everybody again. */
function VersionCard({ saved }: { saved: CookieConsentSettings }) {
  const save = useSaveCookieConsent();
  const [asking, setAsking] = useState(false);
  return (
    <Card className="max-w-4xl">
      <CardHeader
        title="Version"
        description="A choice made under an older version does not count any more: the shop asks that visitor again."
        actions={
          <ActionButton
            permission="settings.manage"
            onClick={() => setAsking(true)}
          >
            Ask all visitors again
          </ActionButton>
        }
      />
      <CardBody>
        <p className="text-sm text-ink">
          The banner is at{" "}
          <span className="font-semibold tabular">version {saved.version}</span>
          . The API raises it by itself when a kind is switched on that was off,
          and with this button.
        </p>
      </CardBody>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Ask all visitors again?"
        description="The shop shows the cookie banner again to every visitor, whatever they chose before. The settings stay as they are saved. This cannot be undone."
        facts={[
          { label: "Version now", value: saved.version },
          { label: "Version after", value: saved.version + 1 },
        ]}
        confirmLabel="Ask all visitors again"
        onConfirm={async () => {
          const { cookieConsent } = await save.mutateAsync({ askAgain: true });
          notify.success(
            "Every visitor is asked again",
            `The banner is at version ${cookieConsent.version}.`,
          );
        }}
      />
    </Card>
  );
}

function ShareRow({ label, figure }: { label: string; figure: CookieShare }) {
  return (
    <li className="flex flex-col gap-1">
      <span className="flex items-baseline justify-between gap-3 text-13">
        <span className="text-ink">{label}</span>
        <span className="text-ink-muted tabular">
          {formatCount(figure.count)} · {formatPercent(figure.share)}
        </span>
      </span>
      <span
        aria-hidden="true"
        className="h-1.5 overflow-hidden rounded-full bg-sunken"
      >
        <span
          className="block h-full rounded-full bg-accent"
          style={{ width: `${Math.min(100, Math.max(0, figure.share))}%` }}
        />
      </span>
    </li>
  );
}

/** How visitors decided in a period (`GET /cookie-consent/stats`). */
function StatsCard() {
  const [range, setRange] = useState<RangeState>({
    range: DEFAULT_ANALYTICS_PRESET,
    from: "",
    to: "",
    granularity: undefined,
  });
  const problem = customProblem(range);
  const stats = useCookieConsentStats(queryOf(range), problem === null);
  const data = stats.data;
  return (
    <Card className="max-w-4xl" aria-busy={stats.isFetching}>
      <CardHeader
        title="Decisions of the visitors"
        description={
          data
            ? `${spanText(data.range.from, data.range.to)}. A visitor who decided more than once counts once, with the last decision.`
            : "How visitors answered the banner in a period."
        }
        actions={
          <RangePicker
            state={range}
            days={null}
            onChange={(changes) =>
              setRange((current) =>
                changes.range && changes.range !== "custom"
                  ? { ...current, ...changes, from: "", to: "" }
                  : { ...current, ...changes },
              )
            }
          />
        }
      />
      <CardBody
        className={cn(
          "flex flex-col gap-4",
          stats.isPlaceholderData && "opacity-60 transition-opacity",
        )}
      >
        {problem ? (
          <Alert tone="info" title="Choose the period">
            {problem}
          </Alert>
        ) : !data ? (
          stats.error ? (
            <Alert
              tone="danger"
              title="The figures could not be loaded"
              actions={
                <Button onClick={() => void stats.refetch()}>Try again</Button>
              }
            >
              {describeError(stats.error).message}
            </Alert>
          ) : (
            <Skeleton className="h-40 rounded-lg" />
          )
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <FigureTile
                label="Visitors who decided"
                value={formatCount(data.visitors)}
              />
              <FigureTile
                label="Decisions recorded"
                value={formatCount(data.decisions)}
              />
            </div>
            <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
              <div className="flex flex-col gap-2">
                <p className="text-13 font-semibold text-ink-muted">
                  By the last button
                </p>
                <ul className="flex flex-col gap-2.5">
                  <ShareRow
                    label="Accepted all"
                    figure={data.actions.acceptAll}
                  />
                  <ShareRow
                    label="Declined all"
                    figure={data.actions.declineAll}
                  />
                  <ShareRow
                    label="Chose by kind"
                    figure={data.actions.custom}
                  />
                </ul>
              </div>
              <div className="flex flex-col gap-2">
                <p className="text-13 font-semibold text-ink-muted">
                  Visitors who allow
                </p>
                <ul className="flex flex-col gap-2.5">
                  {COOKIE_CATEGORIES.map((category) => (
                    <ShareRow
                      key={category}
                      label={COOKIE_CATEGORY_LABEL[category]}
                      figure={data.categories[category]}
                    />
                  ))}
                </ul>
              </div>
            </div>
          </>
        )}
      </CardBody>
    </Card>
  );
}

const yesNo = (allowed: boolean) => (allowed ? "Yes" : "No");

function RecordRow({ record }: { record: CookieConsentRecord }) {
  return (
    <tr className="border-b border-line last:border-b-0">
      <td className="px-4 py-2 whitespace-nowrap sm:px-5">
        <DateTime value={record.decidedAt} />
        {record.latest ? (
          <Badge tone={record.valid ? "success" : "attention"} className="ml-2">
            {record.valid ? "Counts" : "Asked again"}
          </Badge>
        ) : null}
      </td>
      <td className="px-3 py-2 whitespace-nowrap">
        {COOKIE_ACTION_LABEL[record.action] ?? record.action}
      </td>
      <td className="px-3 py-2">{yesNo(record.choices.personalization)}</td>
      <td className="px-3 py-2">{yesNo(record.choices.marketing)}</td>
      <td className="px-3 py-2">{yesNo(record.choices.analytics)}</td>
      <td className="px-3 py-2 tabular">{record.version}</td>
      <td className="px-3 py-2 whitespace-nowrap">
        {COOKIE_SOURCE_LABEL[record.source] ?? record.source},{" "}
        {record.locale.toUpperCase()}
      </td>
      <td className="py-2 pr-4 pl-3 whitespace-nowrap sm:pr-5">
        <DateTime value={record.expiresAt} />
      </td>
    </tr>
  );
}

/** The proof of one visitor's choice (`GET /cookie-consent/records`). */
function LookupCard() {
  const id = useId();
  const [text, setText] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const records = useCookieConsentRecords(asked);
  const notFound = hasErrorCode(records.error, "COOKIE_CONSENT_NOT_FOUND");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const wanted = text.trim().toLowerCase();
    if (!isConsentId(wanted)) {
      setAsked(null);
      setProblem(
        "A consent ID looks like 0b7c1c0e-6f5a-4f0e-9d58-1f6d0f0f4a11. The visitor finds it in the cookie preferences of the shop.",
      );
      return;
    }
    setProblem(null);
    if (wanted === asked) void records.refetch();
    else setAsked(wanted);
  };

  return (
    <Card className="max-w-4xl">
      <CardHeader
        title="Look up a consent ID"
        description="Every decision recorded under the ID of one browser, the newest first. A record holds no name, no email address and no IP address."
      />
      <CardBody className="flex flex-col gap-3">
        <form onSubmit={submit} className="flex flex-wrap items-start gap-2">
          <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1">
            <label htmlFor={id} className="sr-only">
              Consent ID
            </label>
            <Input
              id={id}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="Consent ID"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={problem ? true : undefined}
              aria-describedby={problem ? `${id}-problem` : undefined}
              className="font-mono text-13"
            />
            {problem ? (
              <p id={`${id}-problem`} className="text-13 text-danger-fg">
                {problem}
              </p>
            ) : null}
          </div>
          <Button
            type="submit"
            loading={records.isFetching}
            disabled={text.trim() === ""}
          >
            Look up
          </Button>
        </form>
        {asked === null ? null : notFound ? (
          <Alert tone="info" title="Nothing is recorded under this ID">
            The ID may be mistyped, or its records were deleted when their time
            was up.
          </Alert>
        ) : records.error ? (
          <Alert tone="danger" title="The records could not be loaded">
            {describeError(records.error).message}
          </Alert>
        ) : records.data ? (
          <div className="glass-inset overflow-x-auto rounded-lg">
            <table className="w-full text-sm">
              <caption className="px-4 py-2 text-left text-13 text-ink-muted sm:px-5">
                {plural(records.data.length, "decision")} under{" "}
                <span className="font-mono text-xs">{asked}</span>
              </caption>
              <thead>
                <tr className="border-y border-line text-left text-13 text-ink-muted">
                  <th scope="col" className="px-4 py-2 font-semibold sm:px-5">
                    Decided
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Button
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Personalization
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Marketing
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Analytics
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Version
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Where
                  </th>
                  <th
                    scope="col"
                    className="py-2 pr-4 pl-3 font-semibold sm:pr-5"
                  >
                    Asked again from
                  </th>
                </tr>
              </thead>
              <tbody>
                {records.data.map((record, index) => (
                  <RecordRow
                    key={`${record.decidedAt}-${index}`}
                    record={record}
                  />
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}

/**
 * Settings → Cookie consent (46): what the banner of the shop asks, its
 * version with the button that asks every visitor again, how visitors
 * decided (with `analytics.read`), and the records of one consent ID.
 * Reading needs `settings.read`, saving `settings.manage`.
 */
export function CookieConsentSection() {
  const can = useCan();
  const settings = useCookieConsent();
  if (settings.isError && !settings.data) {
    const notice = describeError(settings.error);
    return (
      <Alert
        tone="danger"
        title="The cookie consent could not be loaded"
        actions={
          <Button onClick={() => void settings.refetch()}>Try again</Button>
        }
      >
        {notice.message}
        {notice.requestId ? (
          <span className="mt-1 block font-mono text-2xs break-all">
            {notice.technical} · Request {notice.requestId}
          </span>
        ) : null}
      </Alert>
    );
  }
  if (!settings.data) {
    return (
      <div className="flex max-w-4xl flex-col gap-4" aria-busy="true">
        <span className="sr-only" role="status">
          Loading the cookie consent
        </span>
        <Skeleton className="h-96 rounded-lg" />
      </div>
    );
  }
  return (
    <>
      <CookieConsentForm saved={settings.data} />
      <VersionCard saved={settings.data} />
      {can("analytics.read") ? <StatsCard /> : null}
      <LookupCard />
    </>
  );
}
