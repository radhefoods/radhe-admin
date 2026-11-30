"use client";

import { CircleCheck, CircleX, PlugZap, Search } from "lucide-react";
import { useId, useState } from "react";
import { ActionButton, Can } from "@/components/domain/permission";
import { CopyButton, DateTime } from "@/components/domain/values";
import { Field, useControlProps } from "@/components/form/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  FactRows,
  Skeleton,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api/error-text";
import { isSessionError } from "@/lib/api/errors";
import type { TrustpilotBusinessUnit, TrustpilotStatus } from "@/lib/api/types";
import { TRUSTPILOT_RULES } from "@/lib/api/types";
import { plural } from "@/lib/format/names";
import { pageFailed } from "@/lib/query/page-state";
import {
  useTrustpilotCheck,
  useTrustpilotLookup,
  useTrustpilotStatus,
} from "./queries";
import { ACCOUNT_PARTS, CHECK_PARTS, switchBlocked } from "./rules";
import { DOMAIN, cleanDomain } from "./settings-schema";

/**
 * Which parts of the account are set on the server. Never a value: the
 * API answers booleans, and the panel has nowhere to type a key.
 */
function AccountCard({ status }: { status: TrustpilotStatus }) {
  const { display, invitations } = status.missing;
  const complete = display.length === 0 && invitations.length === 0;
  return (
    <Card>
      <CardHeader
        title="The account on the server"
        description="The key, the secret and the two ids are variables of the API's server. The panel is told only whether each one is set."
      />
      <ul className="divide-y divide-line">
        {ACCOUNT_PARTS.map((part) => {
          const set = status.configured[part.key];
          return (
            <li
              key={part.key}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 sm:px-5"
            >
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-medium text-ink">
                  {part.label}
                </span>
                <span className="text-13 text-ink-subtle">
                  <span className="font-mono text-xs">{part.variable}</span>
                  {" · "}
                  {part.neededFor}
                </span>
              </span>
              <Badge tone={set ? "success" : "attention"}>
                {set ? "Set" : "Not set"}
              </Badge>
            </li>
          );
        })}
      </ul>
      <CardBody className="border-t border-line">
        {complete ? (
          <p className="text-13 text-ink-muted">
            Everything the figures and the invitations need is set.
          </p>
        ) : (
          <div className="flex flex-col gap-1.5 text-13 text-ink-muted">
            {display.length > 0 ? (
              <p>
                <span className="font-medium text-ink">
                  Still missing for the figures:
                </span>{" "}
                <span className="font-mono text-xs">{display.join(", ")}</span>
              </p>
            ) : null}
            {invitations.length > 0 ? (
              <p>
                <span className="font-medium text-ink">
                  Still missing for invitations:
                </span>{" "}
                <span className="font-mono text-xs">
                  {invitations.join(", ")}
                </span>
              </p>
            ) : null}
            <p>These are set on the server, not here.</p>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

/** The last test of the connection: three parts, each with a tick or what Trustpilot said. */
function CheckCard({ status }: { status: TrustpilotStatus }) {
  const check = useTrustpilotCheck();
  const last = status.check;
  const failure =
    check.isError && !isSessionError(check.error) ? check.error : null;
  return (
    <Card>
      <CardHeader
        title="Test of the connection"
        description="Three calls to Trustpilot say what the account may use. Invitations can be switched on once the third part passed."
        actions={
          <ActionButton
            permission="reviews.manage"
            icon={<PlugZap />}
            loading={check.isPending}
            blocked={switchBlocked("display", status)}
            onClick={() =>
              check.mutate(undefined, {
                onSuccess: (result) => {
                  const passed =
                    result.publicData.ok &&
                    result.authentication.ok &&
                    result.invitations.ok;
                  if (passed) {
                    notify.success(
                      "The connection works",
                      "The figures and the invitations can be switched on.",
                    );
                  } else {
                    notify.info(
                      "The test found a problem",
                      "The parts that failed say what Trustpilot answered.",
                    );
                  }
                },
              })
            }
          >
            Test connection
          </ActionButton>
        }
      />
      {failure ? (
        <CardBody className="border-b border-line">
          <Alert tone="danger" title="The connection could not be tested">
            {errorMessage(failure)}
          </Alert>
        </CardBody>
      ) : null}
      {last ? (
        <>
          <ul className="divide-y divide-line">
            {CHECK_PARTS.map((part) => {
              const probe = last[part.key];
              return (
                <li
                  key={part.key}
                  className="flex items-start gap-3 px-4 py-2.5 sm:px-5"
                >
                  {probe.ok ? (
                    <CircleCheck
                      aria-hidden="true"
                      className="mt-0.5 size-4 shrink-0 text-success-fg"
                    />
                  ) : (
                    <CircleX
                      aria-hidden="true"
                      className="mt-0.5 size-4 shrink-0 text-danger-fg"
                    />
                  )}
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-medium text-ink">
                      {part.label}
                      <span className="sr-only">
                        {probe.ok ? ": works" : ": failed"}
                      </span>
                    </span>
                    <span className="text-13 text-ink-subtle">
                      {part.meaning}
                    </span>
                    {probe.ok ? null : (
                      <span className="text-13 break-words text-danger-fg">
                        {probe.error ?? "It did not work."}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          <CardBody className="border-t border-line text-13 text-ink-muted">
            Tested <DateTime value={last.at} />
            {last.authentication.ok
              ? `. The account has ${plural(last.templates, "invitation template")} for service reviews.`
              : "."}
          </CardBody>
        </>
      ) : (
        <CardBody className="text-13 text-ink-muted">
          The connection was never tested.
          {status.missing.display.length > 0
            ? " It can be tested once the account is on the server."
            : " Test it before anything is switched on."}
        </CardBody>
      )}
    </Card>
  );
}

function UnitFound({ unit }: { unit: TrustpilotBusinessUnit }) {
  return (
    <div className="flex flex-col gap-2">
      <FactRows
        rows={[
          { label: "Name", value: unit.displayName ?? "—" },
          { label: "Domain", value: unit.identifyingName ?? "—" },
          {
            label: "Business unit id",
            value: (
              <span className="inline-flex items-center gap-1">
                <span className="font-mono text-xs break-all">{unit.id}</span>
                <CopyButton value={unit.id} label="Copy the business unit id" />
              </span>
            ),
          },
          {
            label: "Reviews on Trustpilot",
            value: unit.numberOfReviews.total.toLocaleString("en"),
          },
        ]}
      />
      <p className="text-13 text-ink-muted">
        Set this id on the server as{" "}
        <span className="font-mono text-xs">TRUSTPILOT_BUSINESS_UNIT_ID</span>.
        It is an address of the profile, not a secret.
      </p>
    </div>
  );
}

/** Finds the id of the profile of a domain: what goes into the server's variable. */
function LookupCard() {
  const lookup = useTrustpilotLookup();
  const [domain, setDomain] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const formId = useId();
  const failure =
    lookup.isError && !isSessionError(lookup.error) ? lookup.error : null;

  return (
    <Card>
      <CardHeader
        title="Find our business unit"
        description="Trustpilot knows a company by the domain of its website. This looks up the id of the profile, for the setup of the server."
      />
      <CardBody className="flex flex-col gap-4">
        <form
          id={formId}
          noValidate
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const text = cleanDomain(domain);
            if (!DOMAIN.test(text)) {
              setProblem("Enter a domain such as radhefoods.de.");
              return;
            }
            setProblem(null);
            setAsked(text);
            lookup.mutate(text);
          }}
        >
          <Field
            label="Domain of the shop"
            error={problem}
            className="w-full sm:w-80"
          >
            <DomainInput value={domain} onChange={setDomain} />
          </Field>
          <Button type="submit" icon={<Search />} loading={lookup.isPending}>
            Find
          </Button>
        </form>
        {failure ? (
          <Alert tone="danger" title="The domain could not be looked up">
            {errorMessage(failure)}
          </Alert>
        ) : lookup.isSuccess ? (
          lookup.data ? (
            <UnitFound unit={lookup.data} />
          ) : (
            <Alert tone="info" title="Trustpilot knows no such domain">
              {asked} has no profile on Trustpilot. Check the spelling, or claim
              the profile on Trustpilot first.
            </Alert>
          )
        ) : null}
      </CardBody>
    </Card>
  );
}

function DomainInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  // Ties the input to the label and the error of its `Field`.
  const control = useControlProps();
  return (
    <Input
      {...control}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder="radhefoods.de"
      maxLength={TRUSTPILOT_RULES.domainMax}
      autoComplete="off"
      autoCapitalize="none"
      spellCheck={false}
      inputMode="url"
    />
  );
}

/**
 * How the integration stands (`GET /trustpilot/status`): the account, the
 * last test, and the lookup that helps to set the account up.
 */
export function ConnectionTab() {
  const status = useTrustpilotStatus();
  if (pageFailed(status)) {
    return (
      <Alert
        tone="danger"
        title="The connection could not be loaded"
        actions={
          <Button onClick={() => void status.refetch()}>Try again</Button>
        }
      >
        {errorMessage(status.error)}
      </Alert>
    );
  }
  if (!status.data) {
    return (
      <div className="flex max-w-4xl flex-col gap-4">
        <Skeleton className="h-80 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  }
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <AccountCard status={status.data} />
      <CheckCard status={status.data} />
      <Can permission="reviews.manage">
        <LookupCard />
      </Can>
    </div>
  );
}
