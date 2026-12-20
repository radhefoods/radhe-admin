"use client";

import {
  ArrowDown,
  ArrowUp,
  Ellipsis,
  LayoutList,
  ListChecks,
  PencilLine,
  Plus,
  Trash2,
} from "lucide-react";
import { useId, useMemo, useState } from "react";
import {
  ActionButton,
  RequirePermission,
} from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/controls";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/menu";
import { Alert, Card, EmptyState, Skeleton } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { describeError } from "@/lib/api/error-text";
import {
  HOMEPAGE_RULES,
  type Category,
  type HomepageSection,
  type Id,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format/dates";
import { plural } from "@/lib/format/names";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { HOMEPAGE_SECTION_STATUS } from "@/lib/status";
import { periodText } from "@/features/banners/banner-schema";
import { moveItem } from "@/features/catalogue/category-tree";
import { useCategories } from "@/features/catalogue/queries";
import {
  DragHandle,
  SortableList,
  useSortableEntry,
} from "@/features/catalogue/sortable";
import { EntriesDialog } from "./entries-dialog";
import { HomepagePreview } from "./homepage-preview";
import {
  useDeleteSection,
  useHomepage,
  useReorderSections,
  useSetHomepageStatus,
  useUpdateSection,
} from "./queries";
import {
  LAYOUT_LABEL,
  SWITCH_TEXT,
  contentText,
  layoutOf,
  sectionLabel,
  sourceText,
  statusText,
} from "./rules";
import { SectionDialog, type SectionEdit } from "./section-dialog";

const TABS = ["sections", "preview"] as const;
const TAB_LABEL: Record<(typeof TABS)[number], string> = {
  sections: "Sections",
  preview: "Preview",
};

interface Actions {
  manage: boolean;
  edit: (section: HomepageSection) => void;
  entries: (section: HomepageSection) => void;
  setActive: (section: HomepageSection, active: boolean) => void;
  remove: (section: HomepageSection) => void;
  reorder: (orderedIds: Id[]) => void;
}

const COLUMNS =
  "grid grid-cols-[minmax(0,1fr)_auto_2rem] items-center gap-x-3 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,17rem)_6.5rem_5.5rem_2rem]";

/** What a section holds: its type, source and layout, and how much of it the shop shows. */
function Content({
  section,
  categories,
  actions,
}: {
  section: HomepageSection;
  categories: readonly Category[] | undefined;
  actions: Actions;
}) {
  const limit = `up to ${section.maxItems} shown`;
  return (
    <span className="flex min-w-0 flex-col text-13">
      {/* Wraps where it has to: the layout is never cut off. */}
      <span className="min-w-0 break-words text-ink-muted">
        <span>{contentText(section, categories)}</span>{" "}
        <span className="whitespace-nowrap">
          · {LAYOUT_LABEL[layoutOf(section)]}
        </span>
      </span>
      {section.source === "manual" ? (
        <span className="min-w-0 truncate text-ink-subtle">
          <button
            type="button"
            onClick={() => actions.entries(section)}
            aria-label={`Entries of ${sectionLabel(section)}: ${plural(section.itemCount, "entry", "entries")} picked`}
            className="rounded-xs font-medium text-link hover:underline"
          >
            {plural(section.itemCount, "entry", "entries")} picked
          </button>
          , {limit}
        </span>
      ) : (
        <span className="truncate text-ink-subtle">
          Follows the catalogue, {limit}
        </span>
      )}
    </span>
  );
}

function Row({
  section,
  index,
  ids,
  categories,
  actions,
}: {
  section: HomepageSection;
  index: number;
  ids: Id[];
  categories: readonly Category[] | undefined;
  actions: Actions;
}) {
  const { setNode, style, dragging, setHandle, handleProps } = useSortableEntry(
    section.id,
  );
  const { manage } = actions;
  const movable = manage && ids.length > 1;
  const name = sectionLabel(section);
  const german = section.title.de?.trim();
  const period =
    section.startsAt || section.endsAt
      ? periodText(section, formatDateTime)
      : null;

  return (
    <li
      ref={setNode}
      style={style}
      className={cn(
        "border-t border-line first:border-t-0",
        dragging && "relative z-10 rounded-md bg-surface shadow-pop",
      )}
    >
      <div className={cn(COLUMNS, "py-2 pr-2 pl-1.5")}>
        <div className="flex min-w-0 items-center gap-2">
          <DragHandle
            setHandle={setHandle}
            handleProps={handleProps}
            label={`Move ${name}, place ${index + 1} of ${ids.length}`}
            disabled={!movable}
          />
          <div className="flex min-w-0 flex-col">
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
              <button
                type="button"
                onClick={() => actions.edit(section)}
                className={cn(
                  "truncate rounded-xs text-left text-sm font-semibold hover:underline",
                  section.status === "live" ? "text-link" : "text-ink-muted",
                )}
              >
                {name}
              </button>
              <StatusBadge
                kind="homepageSection"
                value={section.status}
                className="sm:hidden"
              />
            </span>
            <span className="flex min-w-0 flex-col text-13 text-ink-subtle">
              {german ? (
                <span lang="de" className="truncate">
                  {german}
                </span>
              ) : null}
              {period ? <span className="truncate">{period}</span> : null}
              <span className="sm:hidden">
                <Content
                  section={section}
                  categories={categories}
                  actions={actions}
                />
              </span>
            </span>
          </div>
        </div>

        <span className="hidden min-w-0 sm:block">
          <Content
            section={section}
            categories={categories}
            actions={actions}
          />
        </span>

        <span className="hidden sm:block">
          <StatusBadge kind="homepageSection" value={section.status} />
        </span>

        <label className="flex items-center gap-2 text-13 text-ink-muted">
          <Switch
            checked={section.isActive}
            disabled={!manage}
            aria-label={`${name} is switched on`}
            onCheckedChange={(active) => actions.setActive(section, active)}
          />
          <span className="hidden sm:inline" aria-hidden="true">
            {section.isActive ? "On" : "Off"}
          </span>
        </label>

        {manage ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Actions for ${name}`}
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => actions.edit(section)}>
                <PencilLine />
                Edit
              </DropdownMenuItem>
              {section.source === "manual" ? (
                <DropdownMenuItem onSelect={() => actions.entries(section)}>
                  <ListChecks />
                  Entries
                </DropdownMenuItem>
              ) : null}
              {ids.length > 1 ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={index === 0}
                    onSelect={() =>
                      actions.reorder(moveItem(ids, index, index - 1))
                    }
                  >
                    <ArrowUp />
                    Move up
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={index === ids.length - 1}
                    onSelect={() =>
                      actions.reorder(moveItem(ids, index, index + 1))
                    }
                  >
                    <ArrowDown />
                    Move down
                  </DropdownMenuItem>
                </>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem danger onSelect={() => actions.remove(section)}>
                <Trash2 />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span />
        )}
      </div>
    </li>
  );
}

/**
 * The switch of the whole page (`PUT /homepage/status`). Switching on is
 * what customers notice, so it asks first; switching off brings the
 * built-in homepage back at once.
 */
function PageSwitch({
  enabled,
  sections,
}: {
  enabled: boolean;
  sections: readonly HomepageSection[];
}) {
  const id = useId();
  const manage = useCan()("catalog.manage");
  const save = useSetHomepageStatus();
  const [asking, setAsking] = useState(false);
  const live = sections.filter((section) => section.status === "live").length;

  async function switchOff(): Promise<void> {
    try {
      await save.mutateAsync(false);
      notify.success(
        "The homepage is switched off",
        "The shop shows its built-in homepage again.",
      );
    } catch (error) {
      notify.error(error);
    }
  }

  return (
    <>
      <Card
        aria-label="The switch of the homepage"
        className="flex flex-col gap-1.5 px-4 py-3.5 sm:px-5"
      >
        <div className="flex items-center justify-between gap-4">
          <label htmlFor={id} className="text-sm font-semibold text-ink">
            Show these sections in the shop
          </label>
          <span className="flex shrink-0 items-center gap-2 text-13 text-ink-muted">
            <span aria-hidden="true">{enabled ? "On" : "Off"}</span>
            <Switch
              id={id}
              checked={enabled}
              disabled={!manage || save.isPending}
              onCheckedChange={(next) => {
                if (next) setAsking(true);
                else void switchOff();
              }}
            />
          </span>
        </div>
        <p className="text-13 text-ink-muted">{SWITCH_TEXT}</p>
      </Card>

      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Switch the homepage on?"
        description={`${SWITCH_TEXT} ${
          live === 0
            ? "No section is live at the moment: the shop keeps its built-in homepage until one is."
            : "Look at the preview first: customers see the live sections from the next read of the shop."
        }`}
        facts={[
          {
            label: "Live sections",
            value: `${live} of ${sections.length}`,
            strong: live === 0,
          },
        ]}
        confirmLabel="Switch the homepage on"
        cancelLabel="Keep it off"
        onConfirm={async () => {
          await save.mutateAsync(true);
          notify.success(
            "The homepage is switched on",
            live === 0
              ? "No section is live yet: the shop still shows its built-in homepage."
              : "The shop shows the live sections.",
          );
        }}
      />
    </>
  );
}

/**
 * The homepage of the shop as sections (42): the switch of the page, the
 * sections dragged into order with their switch, form and entries, and
 * the preview. Reading needs `catalog.read`, every change `catalog.manage`.
 */
export function HomepageView() {
  const manage = useCan()("catalog.manage");
  const [state, setState] = useUrlState({
    tab: param.oneOfOr(TABS, "sections"),
  });
  const homepage = useHomepage();
  const categories = useCategories().data?.items;
  const update = useUpdateSection();
  const remove = useDeleteSection();
  const reorder = useReorderSections();

  const [edit, setEdit] = useState<SectionEdit | null>(null);
  const [entriesOf, setEntriesOf] = useState<Id | null>(null);
  const [deleting, setDeleting] = useState<HomepageSection | null>(null);

  const sections = homepage.data?.sections;
  const enabled = homepage.data?.enabled ?? false;
  const ids = useMemo(
    () => sections?.map((section) => section.id) ?? [],
    [sections],
  );
  const full = (sections?.length ?? 0) >= HOMEPAGE_RULES.maxSections;
  const live =
    sections?.filter((section) => section.status === "live").length ?? 0;

  async function setActive(
    section: HomepageSection,
    active: boolean,
  ): Promise<void> {
    try {
      const saved = await update.mutateAsync({
        id: section.id,
        isActive: active,
      });
      notify.success(
        `${sectionLabel(saved)} is switched ${saved.isActive ? "on" : "off"}`,
        statusText(saved, enabled),
      );
    } catch (error) {
      notify.error(error);
    }
  }

  const actions: Actions = {
    manage,
    edit: (section) => setEdit({ mode: "edit", id: section.id }),
    entries: (section) => setEntriesOf(section.id),
    setActive: (section, active) => void setActive(section, active),
    remove: (section) => setDeleting(section),
    reorder: (orderedIds) => {
      reorder.mutate(orderedIds, {
        onError: (error) => notify.error(error),
      });
    },
  };

  // The section being changed, as the list has it now.
  const current =
    edit?.mode === "edit"
      ? (sections?.find((section) => section.id === edit.id) ?? null)
      : null;
  const notice = homepage.error ? describeError(homepage.error) : null;

  return (
    <RequirePermission permission="catalog.read">
      <PageHeader
        title="Homepage"
        description="The rows of the shop's homepage between the banners and the reviews: sections of products, categories or brands, picked by hand or following the catalogue. Arrange them here and look at the preview before customers do."
        actions={
          <ActionButton
            permission="catalog.manage"
            variant="primary"
            icon={<Plus />}
            blocked={
              full
                ? `The homepage holds ${HOMEPAGE_RULES.maxSections} sections at most. Delete one first.`
                : undefined
            }
            onClick={() => setEdit({ mode: "new" })}
          >
            New section
          </ActionButton>
        }
      />
      <PageBody className="gap-3">
        {notice && !homepage.data ? (
          <Alert
            tone="danger"
            title="The homepage could not be loaded"
            actions={
              <Button onClick={() => void homepage.refetch()}>Try again</Button>
            }
          >
            {notice.message}
            {notice.requestId ? (
              <span className="mt-1 block font-mono text-2xs">
                {notice.technical} · Request {notice.requestId}
              </span>
            ) : null}
          </Alert>
        ) : !sections ? (
          <div
            role="status"
            aria-label="Loading the homepage"
            className="glass-inset flex flex-col divide-y divide-line rounded-lg"
          >
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index} className="flex items-center gap-3 px-3.5 py-3">
                <Skeleton className="w-44" />
                <Skeleton className="ml-auto w-24" />
              </div>
            ))}
          </div>
        ) : (
          <>
            {enabled ? null : (
              <Alert tone="warning" title="The homepage is switched off">
                The shop shows its built-in homepage. Nothing you arrange here
                reaches a customer until you switch the homepage on.
              </Alert>
            )}
            <PageSwitch enabled={enabled} sections={sections} />

            <Tabs
              value={state.tab}
              onValueChange={(tab) =>
                setState({ tab: tab as (typeof TABS)[number] })
              }
            >
              <TabsList aria-label="Homepage" className="mb-3">
                {TABS.map((tab) => (
                  <TabsTrigger key={tab} value={tab}>
                    {TAB_LABEL[tab]}
                  </TabsTrigger>
                ))}
              </TabsList>

              <TabsContent value="sections" className="flex flex-col gap-3">
                {sections.length === 0 ? (
                  <div className="glass-inset rounded-lg">
                    <EmptyState
                      icon={<LayoutList />}
                      title="No section yet"
                      action={
                        manage ? (
                          <Button
                            variant="primary"
                            onClick={() => setEdit({ mode: "new" })}
                          >
                            Create the first section
                          </Button>
                        ) : null
                      }
                    >
                      A section is a heading with products, categories or brands
                      under it. While there is none, the shop shows its built-in
                      homepage.
                    </EmptyState>
                  </div>
                ) : (
                  <>
                    <div className="glass-inset rounded-lg">
                      <div
                        aria-hidden="true"
                        className={cn(
                          COLUMNS,
                          "rounded-t-lg border-b border-line bg-sunken py-2 pr-2 pl-3.5 text-xs font-semibold text-ink-muted",
                        )}
                      >
                        <span>Section</span>
                        <span className="hidden sm:block">Content</span>
                        <span className="hidden sm:block">Status</span>
                        <span>Switch</span>
                        <span />
                      </div>
                      <SortableList
                        ids={ids}
                        labelOf={(id) => {
                          const section = sections.find(
                            (entry) => entry.id === id,
                          );
                          return section
                            ? sectionLabel(section)
                            : "the section";
                        }}
                        layout="list"
                        disabled={
                          !manage || ids.length < 2 || reorder.isPending
                        }
                        onReorder={actions.reorder}
                      >
                        <ul aria-label="Sections in display order">
                          {sections.map((section, index) => (
                            <Row
                              key={section.id}
                              section={section}
                              index={index}
                              ids={ids}
                              categories={categories}
                              actions={actions}
                            />
                          ))}
                        </ul>
                      </SortableList>
                    </div>
                    <p className="text-13 text-ink-muted">
                      {plural(sections.length, "section")} of{" "}
                      {HOMEPAGE_RULES.maxSections}, {live === 0 ? "none" : live}{" "}
                      {HOMEPAGE_SECTION_STATUS.live.label.toLowerCase()}.{" "}
                      {manage
                        ? "Drag a section by its handle to change its place on the page, or focus the handle and use Space and the arrow keys."
                        : "The order here is the order of the page."}
                    </p>
                  </>
                )}
              </TabsContent>

              <TabsContent value="preview">
                {state.tab === "preview" ? <HomepagePreview /> : null}
              </TabsContent>
            </Tabs>
          </>
        )}
      </PageBody>

      <SectionDialog
        edit={edit?.mode === "edit" && !current ? null : edit}
        section={current}
        enabled={enabled}
        onClose={() => setEdit(null)}
        onCreated={(section) => {
          setEdit(null);
          // What a manual section shows is picked next.
          if (section.source === "manual") setEntriesOf(section.id);
        }}
      />

      <EntriesDialog sectionId={entriesOf} onClose={() => setEntriesOf(null)} />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={`Delete ${deleting ? sectionLabel(deleting) : "the section"}?`}
        description="The section is removed from the homepage for good, with the list of what was picked for it. Nothing of the catalogue is touched."
        facts={
          deleting
            ? [
                {
                  label: "Status",
                  value: HOMEPAGE_SECTION_STATUS[deleting.status].label,
                  strong: deleting.status === "live",
                },
                {
                  label: "Content",
                  value:
                    deleting.source === "manual"
                      ? `${contentText(deleting, categories)}, ${plural(deleting.itemCount, "entry", "entries")}`
                      : sourceText(deleting, categories),
                },
              ]
            : []
        }
        confirmLabel="Delete the section"
        cancelLabel="Keep it"
        tone="danger"
        onConfirm={async () => {
          if (!deleting) return;
          await remove.mutateAsync(deleting.id);
          notify.success("Section deleted");
        }}
      />
    </RequirePermission>
  );
}
