"use client";

import { ExternalLink, RefreshCw, Star } from "lucide-react";
import { ActionButton } from "@/components/domain/permission";
import { Stars } from "@/components/domain/stars";
import { DateTime } from "@/components/domain/values";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Skeleton,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { FigureTile } from "@/features/analytics/kpi";
import { errorMessage } from "@/lib/api/error-text";
import { isSessionError } from "@/lib/api/errors";
import type {
  Locale,
  TrustpilotReview,
  TrustpilotStatistics,
} from "@/lib/api/types";
import { formatDateTime } from "@/lib/format/dates";
import { LOCALE_LABEL, plural } from "@/lib/format/names";
import { pageFailed } from "@/lib/query/page-state";
import {
  useRefreshTrustpilot,
  useTrustpilotStatistics,
  useTrustpilotStatus,
} from "./queries";
import { distributionRows, formatScore, switchBlocked } from "./rules";

const count = (value: number) => value.toLocaleString("en");

/** A link to Trustpilot's own pages; anything that is not a web address gives none. */
function Outside({ href, label }: { href: string | null; label: string }) {
  if (!href || !/^https:\/\//i.test(href)) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-13 font-medium text-accent-text hover:underline"
    >
      {label}
      <ExternalLink aria-hidden="true" className="size-3.5" />
    </a>
  );
}

function Distribution({ statistics }: { statistics: TrustpilotStatistics }) {
  const rows = distributionRows(statistics);
  if (rows.length === 0) return null;
  return (
    <Card>
      <CardHeader
        title="Reviews by stars"
        description="Every review the company has on Trustpilot."
      />
      <CardBody>
        <ul className="flex flex-col gap-2">
          {rows.map((row) => {
            const percent = Math.round(row.share * 100);
            return (
              <li
                key={row.stars}
                className="grid grid-cols-[4.5rem_minmax(0,1fr)_5.5rem] items-center gap-3 text-13"
              >
                <span className="text-ink">
                  {row.stars} {row.stars === 1 ? "star" : "stars"}
                </span>
                <span
                  aria-hidden="true"
                  className="h-2 overflow-hidden rounded-full bg-sunken"
                >
                  <span
                    className="block h-full rounded-full bg-accent"
                    style={{ width: `${percent}%` }}
                  />
                </span>
                <span className="text-right text-ink-muted tabular">
                  {count(row.count)} · {percent} %
                </span>
              </li>
            );
          })}
        </ul>
      </CardBody>
    </Card>
  );
}

/** One review, as Trustpilot shows it: nothing left out, reordered or shortened. */
function Review({ review }: { review: TrustpilotReview }) {
  return (
    <li className="flex flex-col gap-2 px-4 py-3.5 sm:px-5">
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Stars value={review.stars} />
        {review.isVerified ? (
          <Badge tone="success" dot={false}>
            Verified
          </Badge>
        ) : null}
        <span className="text-13 text-ink-muted">
          {review.consumerName ?? "A customer"}
          {review.createdAt ? `, ${formatDateTime(review.createdAt)}` : ""}
        </span>
      </span>
      {review.title ? (
        <p
          className="text-sm font-semibold text-ink"
          lang={review.language ?? undefined}
        >
          {review.title}
        </p>
      ) : null}
      {review.text ? (
        <p
          className="text-sm break-words whitespace-pre-line text-ink"
          lang={review.language ?? undefined}
        >
          {review.text}
        </p>
      ) : null}
      {review.reply ? (
        <div className="glass-inset flex flex-col gap-1 rounded-lg px-3.5 py-2.5">
          <p className="text-xs font-medium text-ink-subtle">
            Reply of Radhe Foods
            {review.reply.createdAt
              ? `, ${formatDateTime(review.reply.createdAt)}`
              : ""}
          </p>
          <p className="text-sm break-words whitespace-pre-line text-ink">
            {review.reply.text}
          </p>
        </div>
      ) : null}
    </li>
  );
}

function Links({ statistics }: { statistics: TrustpilotStatistics }) {
  const locales = (["en", "de"] as Locale[]).filter(
    (locale) => statistics.links?.[locale],
  );
  if (locales.length === 0) return null;
  return (
    <Card>
      <CardHeader
        title="The profile on Trustpilot"
        description="The addresses Trustpilot gives for each language of the shop."
      />
      <ul className="divide-y divide-line">
        {locales.map((locale) => {
          const links = statistics.links?.[locale];
          return (
            <li
              key={locale}
              className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2.5 sm:px-5"
            >
              <span className="text-sm font-medium text-ink">
                {LOCALE_LABEL[locale]}
              </span>
              <span className="flex flex-wrap gap-x-5 gap-y-1">
                <Outside href={links?.profileUrl ?? null} label="Profile" />
                <Outside
                  href={links?.evaluateUrl ?? null}
                  label="Where customers write a review"
                />
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/**
 * The figures of the profile (`GET /trustpilot/statistics`): what was last
 * read from Trustpilot and is kept for the shop. "Refresh" reads it now.
 */
export function StatisticsTab() {
  const statistics = useTrustpilotStatistics();
  const status = useTrustpilotStatus().data;
  const refresh = useRefreshTrustpilot();
  const data = statistics.data;
  const refreshFailure =
    refresh.isError && !isSessionError(refresh.error) ? refresh.error : null;

  if (pageFailed(statistics)) {
    return (
      <Alert
        tone="danger"
        title="The statistics could not be loaded"
        actions={
          <Button onClick={() => void statistics.refetch()}>Try again</Button>
        }
      >
        {errorMessage(statistics.error)}
      </Alert>
    );
  }

  const refreshButton = (
    <ActionButton
      permission="reviews.manage"
      icon={<RefreshCw />}
      loading={refresh.isPending}
      blocked={switchBlocked("display", status)}
      onClick={() =>
        refresh.mutate(undefined, {
          onSuccess: () =>
            notify.success(
              "The figures were read from Trustpilot",
              "The shop is answered from this copy.",
            ),
        })
      }
    >
      Refresh
    </ActionButton>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-13 text-ink-muted">
          {data?.fetchedAt ? (
            <>
              Read at <DateTime value={data.fetchedAt} />. The shop shows this
              copy{data.enabled ? "" : " once the integration is on"}.
            </>
          ) : (
            "The figures are read from Trustpilot a few times a day and kept for the shop."
          )}
        </p>
        {refreshButton}
      </div>

      {refreshFailure ? (
        <Alert tone="danger" title="The figures could not be read">
          {errorMessage(refreshFailure)}
        </Alert>
      ) : data?.error ? (
        <Alert tone="warning" title="The last reading failed">
          {data.error}
          {data.errorAt ? ` (${formatDateTime(data.errorAt)})` : ""}. What was
          read before stays.
        </Alert>
      ) : null}

      {!data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((tile) => (
              <Skeleton key={tile} className="h-[5.25rem] rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-56 rounded-xl" />
        </>
      ) : !data.available ? (
        <Card>
          <EmptyState
            icon={<Star />}
            title="Nothing was read from Trustpilot yet."
          >
            {switchBlocked("display", status)
              ? "The figures can be read once the account is on the server."
              : "Press “Refresh” to read the profile now. Otherwise it is read by itself once the integration is on."}
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <FigureTile
              label="TrustScore"
              value={formatScore(data.trustScore)}
              detail="1.0 to 5.0, as Trustpilot calculates it"
            />
            <FigureTile
              label="Stars"
              value={data.stars === null ? "—" : String(data.stars)}
              detail="What Trustpilot shows, in halves"
            />
            <FigureTile
              label="Reviews"
              value={data.reviewCount === null ? "—" : count(data.reviewCount)}
              detail={data.businessUnit?.identifyingName ?? "On Trustpilot"}
            />
          </div>

          <Distribution statistics={data} />

          <Card>
            <CardHeader
              title="The newest reviews"
              description="As Trustpilot shows them: the newest ones whatever their stars, with the reply of the company. None is left out, reordered or shortened."
            />
            {data.reviews.length > 0 ? (
              <>
                <ul className="divide-y divide-line">
                  {data.reviews.map((review) => (
                    <Review key={review.id} review={review} />
                  ))}
                </ul>
                <CardBody className="border-t border-line text-13 text-ink-muted">
                  {plural(data.reviews.length, "review")}, the newest first.
                </CardBody>
              </>
            ) : (
              <CardBody className="text-13 text-ink-muted">
                No review was read. The reviews are read while “The shop is
                given the newest reviews” is on in the settings.
              </CardBody>
            )}
          </Card>

          <Links statistics={data} />
        </>
      )}
    </div>
  );
}
