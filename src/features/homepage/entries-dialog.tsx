"use client";

import { Command } from "cmdk";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Ellipsis,
  Plus,
  Search,
  X,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Thumb } from "@/components/domain/values";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/menu";
import { Spinner } from "@/components/ui/spinner";
import { Alert, Skeleton } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { describeError } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import {
  HOMEPAGE_RULES,
  type HomepageSectionDetail,
  type Id,
  type SectionEntry,
  type SectionItem,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { plural, translated } from "@/lib/format/names";
import { useProductChoices } from "@/features/announcements/queries";
import { moveItem } from "@/features/catalogue/category-tree";
import { useCategories } from "@/features/catalogue/queries";
import {
  DragHandle,
  SortableList,
  useSortableEntry,
} from "@/features/catalogue/sortable";
import {
  reloadIfGone,
  useHomepageBrands,
  useSection,
  useSetSectionItems,
} from "./queries";
import {
  ISSUE_TEXT,
  TYPE_NOUN,
  itemKey,
  itemOf,
  sectionLabel,
  shownText,
  sourceText,
} from "./rules";

const { maxEntries } = HOMEPAGE_RULES;

// --- What an entry is called ---------------------------------------------------------

/** The name of an entry and the line under it. */
function entryText(entry: SectionEntry): { name: string; detail: string } {
  if ("productId" in entry) {
    const { product } = entry;
    if (!product) return { name: "Deleted product", detail: "" };
    const name = translated(product.name);
    if (entry.variantId === null) {
      return {
        name,
        detail:
          product.variantCount > 1
            ? "The product: the pack size that stands for it"
            : `The product · ${product.defaultVariant.packSize.label}`,
      };
    }
    const size = product.variants.find(
      (variant) => variant.id === entry.variantId,
    );
    return {
      name,
      detail: size
        ? `${size.packSize.label} · ${size.sku}`
        : "A pack size that is gone",
    };
  }
  if ("categoryId" in entry) {
    const { category } = entry;
    if (!category) return { name: "Deleted category", detail: "" };
    return {
      name: translated(category.name),
      detail: `${plural(category.productCount, "product")}${category.level > 1 ? " · sub-category" : ""}`,
    };
  }
  return {
    name: entry.brand,
    detail: `${plural(entry.productCount, "product")} in the shop`,
  };
}

function entryPicture(entry: SectionEntry): string | null | undefined {
  if ("productId" in entry) {
    const size = entry.product?.variants.find(
      (variant) => variant.id === entry.variantId,
    );
    const own =
      size?.images.find((image) => image.isPrimary) ?? size?.images[0];
    return own?.sizes.small.url ?? entry.product?.image?.sizes.small.url;
  }
  if ("categoryId" in entry) return entry.category?.image?.sizes.small.url;
  return null;
}

/** The keys of the entries a refusal names; what is not an entry is skipped. */
function unknownKeys(items: readonly unknown[] | undefined): string[] {
  const keys: string[] = [];
  for (const item of items ?? []) {
    if (typeof item !== "object" || item === null) continue;
    const { productId, variantId, categoryId, brand } = item as Record<
      string,
      unknown
    >;
    if (typeof productId === "string") {
      keys.push(
        itemKey({
          productId,
          variantId: typeof variantId === "string" ? variantId : null,
        }),
      );
    } else if (typeof categoryId === "string") {
      keys.push(itemKey({ categoryId }));
    } else if (typeof brand === "string") {
      keys.push(itemKey({ brand }));
    }
  }
  return keys;
}

// --- One row of the board -------------------------------------------------------------

function Row({
  entry,
  id,
  index,
  ids,
  manage,
  busy,
  onMove,
  onRemove,
}: {
  entry: SectionEntry;
  id: string;
  index: number;
  ids: string[];
  manage: boolean;
  busy: boolean;
  onMove: (ids: string[]) => void;
  onRemove: () => void;
}) {
  const { setNode, style, dragging, setHandle, handleProps } =
    useSortableEntry(id);
  const { name, detail } = entryText(entry);
  const issue = entry.issue ? ISSUE_TEXT[entry.issue] : null;
  const movable = manage && ids.length > 1 && !busy;
  return (
    <li
      ref={setNode}
      style={style}
      className={cn(
        "border-t border-line first:border-t-0",
        dragging && "relative z-10 rounded-md bg-surface shadow-pop",
      )}
    >
      <div className="flex items-center gap-2 py-1.5 pr-1.5 pl-1">
        <DragHandle
          setHandle={setHandle}
          handleProps={handleProps}
          label={`Move ${name}, place ${index + 1} of ${ids.length}`}
          disabled={!movable}
        />
        {/* What the shop does not show is dimmed; the note says why. */}
        <div
          className={cn(
            "flex min-w-0 flex-1 items-center gap-2.5",
            !entry.shown && "opacity-55",
          )}
        >
          <Thumb src={entryPicture(entry)} size={36} />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-semibold text-ink">
              {name}
            </span>
            {detail ? (
              <span className="truncate text-13 text-ink-subtle tabular">
                {detail}
              </span>
            ) : null}
          </div>
        </div>
        {issue ? (
          <span
            title={issue.detail}
            className="shrink-0 text-right text-13 text-ink-muted"
          >
            {issue.note}
            <span className="sr-only">
              : {issue.detail} {entry.shown ? "Shown." : "Not shown."}
            </span>
          </span>
        ) : null}
        {entry.shown ? null : (
          <Badge tone="neutral" dot={false} className="shrink-0">
            Not shown
          </Badge>
        )}
        {manage ? (
          <>
            {ids.length > 1 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={busy}
                    aria-label={`Move ${name} by one place`}
                  >
                    <Ellipsis />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem
                    disabled={index === 0}
                    onSelect={() => onMove(moveItem(ids, index, index - 1))}
                  >
                    <ArrowUp />
                    Move up
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={index === ids.length - 1}
                    onSelect={() => onMove(moveItem(ids, index, index + 1))}
                  >
                    <ArrowDown />
                    Move down
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={busy}
              aria-label={`Remove ${name}`}
              onClick={onRemove}
            >
              <X />
            </Button>
          </>
        ) : null}
      </div>
    </li>
  );
}

// --- Picking --------------------------------------------------------------------------

const itemClass =
  "flex min-h-9 cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-sm data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-55 data-[selected=true]:bg-sunken";

/** The mark of a choice: ticked while it is in the section. */
function Tick({ ticked }: { ticked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-xs border border-line-strong",
        ticked && "border-accent bg-accent text-accent-fg",
      )}
    >
      {ticked ? <Check className="size-3" strokeWidth={3} /> : null}
    </span>
  );
}

function AddButton({
  noun,
  full,
  locked,
  busy,
  open,
  onOpenChange,
  children,
}: {
  noun: string;
  full: boolean;
  /** Nothing can be added for now; the board says why. */
  locked: boolean;
  busy: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>
          <Button
            icon={<Plus />}
            disabled={full || locked}
            aria-haspopup="listbox"
          >
            Add a {noun}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[min(28rem,calc(100vw-2rem))] p-0">
          {children}
        </PopoverContent>
      </Popover>
      {busy ? (
        <span
          role="status"
          className="flex items-center gap-1.5 text-13 text-ink-muted"
        >
          <Spinner className="size-3.5" />
          Saving…
        </span>
      ) : full ? (
        <span className="text-13 text-ink-muted">
          A section holds {maxEntries} entries at most: remove one to add
          another.
        </span>
      ) : null}
    </div>
  );
}

interface AdderProps {
  /** The keys of what the section holds already. */
  picked: Set<string>;
  full: boolean;
  locked: boolean;
  busy: boolean;
  onAdd: (item: SectionItem) => void;
}

/**
 * Products of the catalogue by search: each as "the product" (the pack
 * size that stands for it, which follows the stock) or as exactly one of
 * its pack sizes. A product of any status can be picked.
 */
function ProductAdder({ picked, full, locked, busy, onAdd }: AdderProps) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const choices = useProductChoices(text, open);
  const items = choices.data?.items ?? [];
  return (
    <AddButton
      noun="product"
      full={full}
      locked={locked}
      busy={busy}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setText("");
      }}
    >
      <Command shouldFilter={false} label="Search products" loop>
        <div className="flex h-10 items-center gap-2 border-b border-line px-3">
          {choices.waiting ? (
            <Spinner className="size-4 text-ink-subtle" />
          ) : (
            <Search aria-hidden="true" className="size-4 text-ink-subtle" />
          )}
          <Command.Input
            value={text}
            onValueChange={setText}
            placeholder="Name or article number"
            className="h-10 min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-subtle"
          />
        </div>
        <Command.List className="max-h-80 overflow-y-auto p-1">
          {choices.isError ? (
            <p className="px-2.5 py-3 text-13 text-danger-fg">
              The catalogue could not be searched.
            </p>
          ) : null}
          {!choices.waiting && !choices.isError && items.length === 0 ? (
            <p className="px-2.5 py-3 text-13 text-ink-muted">
              {choices.searched
                ? `No product matches "${choices.searched}".`
                : "The catalogue has no product yet."}
            </p>
          ) : null}
          {items.map((product) => {
            const name = translated(product.name);
            const options: {
              item: SectionItem;
              label: string;
              detail: string;
            }[] = [
              {
                item: { productId: product.id, variantId: null },
                label: "The product",
                detail: "the pack size that stands for it",
              },
              ...product.variants.map((variant) => ({
                item: { productId: product.id, variantId: variant.id },
                label: variant.packSize.label,
                detail: `${variant.sku}${variant.isEnabled ? "" : " · switched off"}`,
              })),
            ];
            return (
              <Command.Group
                key={product.id}
                heading={`${name}${product.status === "active" ? "" : ` (${product.status})`}`}
                className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-ink-subtle"
              >
                {options.map((option) => {
                  const key = itemKey(option.item);
                  const ticked = picked.has(key);
                  return (
                    <Command.Item
                      key={key}
                      value={key}
                      disabled={ticked || busy || full}
                      onSelect={() => onAdd(option.item)}
                      aria-label={`${name}: ${option.label}`}
                      className={itemClass}
                    >
                      <Tick ticked={ticked} />
                      <span className="min-w-0 flex-1 truncate">
                        {option.label}
                        {ticked ? (
                          <span className="sr-only">, in the section</span>
                        ) : null}
                      </span>
                      <span className="shrink-0 text-13 text-ink-subtle tabular">
                        {option.detail}
                      </span>
                    </Command.Item>
                  );
                })}
              </Command.Group>
            );
          })}
        </Command.List>
      </Command>
    </AddButton>
  );
}

interface Choice {
  item: SectionItem;
  label: string;
  detail?: string;
  indent?: number;
}

/** A whole list to pick from, searched in the browser: the categories, the brands. */
function ChoiceAdder({
  noun,
  choices,
  picked,
  full,
  locked,
  busy,
  loading,
  problem,
  onAdd,
}: AdderProps & {
  noun: string;
  choices: readonly Choice[];
  loading: boolean;
  problem: string | null;
}) {
  const [open, setOpen] = useState(false);
  const many = noun === "category" ? "categories" : `${noun}s`;
  return (
    <AddButton
      noun={noun}
      full={full}
      locked={locked}
      busy={busy}
      open={open}
      onOpenChange={setOpen}
    >
      <Command label={`Choose ${many}`} loop>
        <div className="flex h-10 items-center gap-2 border-b border-line px-3">
          <Search aria-hidden="true" className="size-4 text-ink-subtle" />
          <Command.Input
            placeholder={`Search ${many}`}
            className="h-10 min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-subtle"
          />
        </div>
        <Command.List className="max-h-80 overflow-y-auto p-1">
          {problem ? (
            <p className="px-2.5 py-3 text-13 text-danger-fg">{problem}</p>
          ) : loading ? (
            <p className="px-2.5 py-3 text-13 text-ink-muted">Loading…</p>
          ) : (
            <Command.Empty className="px-2.5 py-3 text-13 text-ink-muted">
              No {noun} matches.
            </Command.Empty>
          )}
          {choices.map((choice) => {
            const key = itemKey(choice.item);
            const ticked = picked.has(key);
            return (
              <Command.Item
                key={key}
                value={key}
                keywords={[choice.label]}
                disabled={ticked || busy || full}
                onSelect={() => onAdd(choice.item)}
                className={itemClass}
              >
                <Tick ticked={ticked} />
                <span
                  className="min-w-0 flex-1 truncate"
                  style={
                    choice.indent
                      ? { paddingLeft: `${choice.indent}rem` }
                      : undefined
                  }
                >
                  {choice.label}
                  {ticked ? (
                    <span className="sr-only">, in the section</span>
                  ) : null}
                </span>
                {choice.detail ? (
                  <span className="shrink-0 text-13 text-ink-subtle tabular">
                    {choice.detail}
                  </span>
                ) : null}
              </Command.Item>
            );
          })}
        </Command.List>
      </Command>
    </AddButton>
  );
}

function CategoryAdder(props: AdderProps) {
  const categories = useCategories();
  const choices = useMemo<Choice[]>(
    () =>
      (categories.data?.items ?? []).map((category) => ({
        item: { categoryId: category.id },
        label: `${category.name.en}${category.isVisible ? "" : " (hidden)"}`,
        detail: plural(category.productCount, "product"),
        indent: category.level - 1,
      })),
    [categories.data],
  );
  return (
    <ChoiceAdder
      noun="category"
      choices={choices}
      loading={categories.isLoading}
      problem={
        categories.isError ? "The categories could not be loaded." : null
      }
      {...props}
    />
  );
}

function BrandAdder(props: AdderProps) {
  const brands = useHomepageBrands(true);
  const choices = useMemo<Choice[]>(
    () =>
      (brands.data ?? []).map((brand) => ({
        item: { brand: brand.name },
        label: brand.name,
        detail: plural(brand.productCount, "product"),
      })),
    [brands.data],
  );
  return (
    <ChoiceAdder
      noun="brand"
      choices={choices}
      loading={brands.isLoading}
      problem={brands.isError ? "The brands could not be loaded." : null}
      {...props}
    />
  );
}

// --- The board ------------------------------------------------------------------------

/**
 * What a manual section shows: picked from the lists the panel has, put
 * in order, removed with one click. Every add, remove and move sends the
 * whole list (`PUT …/sections/{id}/items`); the answer says what the shop
 * makes of each entry.
 */
function EntryBoard({
  section,
  onClose,
}: {
  section: HomepageSectionDetail;
  onClose: () => void;
}) {
  const manage = useCan()("catalog.manage");
  const setItems = useSetSectionItems(section.id);
  const categories = useCategories();
  // While a removal or a move is on its way the board shows it already.
  const [draft, setDraft] = useState<SectionItem[] | null>(null);
  // What the API refused as not in the catalogue, by key.
  const [refused, setRefused] = useState<ReadonlySet<string>>(new Set());
  const busy = setItems.isPending;

  const byKey = useMemo(
    () =>
      new Map(section.entries.map((entry) => [itemKey(itemOf(entry)), entry])),
    [section.entries],
  );
  const entries = draft
    ? draft
        .map((item) => byKey.get(itemKey(item)))
        .filter((entry): entry is SectionEntry => entry !== undefined)
    : section.entries;
  const ids = entries.map((entry) => itemKey(itemOf(entry)));
  const picked = new Set(ids);
  const full = entries.length >= maxEntries;
  const noun = TYPE_NOUN[section.type];
  const label = sectionLabel(section);
  // The API takes no list that names something the catalogue no longer
  // has (`reason: "unknown"`): such entries go first, all at once.
  const gone = entries.filter(
    (entry) =>
      entry.issue === "deleted" ||
      entry.issue === "pack_size_deleted" ||
      refused.has(itemKey(itemOf(entry))),
  );
  const locked = gone.length > 0;

  async function save(items: SectionItem[], done?: string): Promise<void> {
    try {
      await setItems.mutateAsync(items);
      setRefused(new Set());
      if (done) notify.success(done);
    } catch (error) {
      if (
        hasErrorCode(error, "HOMEPAGE_ITEMS_INVALID") &&
        error.details?.reason === "unknown"
      ) {
        setRefused(new Set(unknownKeys(error.details.items)));
      }
      notify.error(error);
    } finally {
      setDraft(null);
    }
  }

  function reorder(next: string[]): void {
    const items = next
      .map((key) => byKey.get(key))
      .filter((entry): entry is SectionEntry => entry !== undefined)
      .map(itemOf);
    setDraft(items);
    // The list shows the new order: no further word is needed.
    void save(items);
  }

  function remove(entry: SectionEntry): void {
    const gone = itemKey(itemOf(entry));
    const items = entries.map(itemOf).filter((item) => itemKey(item) !== gone);
    setDraft(items);
    void save(items, `${entryText(entry).name} removed`);
  }

  function add(item: SectionItem): void {
    void save([...entries.map(itemOf), item]);
  }

  function removeGone(): void {
    const keys = new Set(gone.map((entry) => itemKey(itemOf(entry))));
    const items = entries
      .map(itemOf)
      .filter((item) => !keys.has(itemKey(item)));
    setDraft(items);
    void save(items, `${plural(gone.length, "entry", "entries")} removed`);
  }

  const adder: AdderProps = { picked, full, locked, busy, onAdd: add };

  return (
    <>
      <DialogHeader
        title={`Entries of ${label}`}
        description={`Every change is saved at once. The shop shows the first ${section.maxItems} that can be shown, in this order.`}
      />
      <DialogBody>
        {section.source !== "manual" ? (
          <Alert tone="info" title="These entries are not read at the moment">
            {sourceText(section, categories.data?.items)} What was picked by
            hand is kept for when the source is “Picked by hand” again.
          </Alert>
        ) : null}

        {locked ? (
          <Alert
            tone="warning"
            title={
              gone.length === 1
                ? "An entry names something the catalogue no longer has"
                : `${gone.length} entries name something the catalogue no longer has`
            }
            actions={
              manage ? (
                <Button size="sm" loading={busy} onClick={removeGone}>
                  {gone.length === 1 ? "Remove it" : "Remove them"}
                </Button>
              ) : null
            }
          >
            {gone.map((entry) => entryText(entry).name).join(", ")}. The API
            takes no list that names {gone.length === 1 ? "it" : "them"}: remove{" "}
            {gone.length === 1 ? "it" : "them"} before you add, move or remove
            another entry.
          </Alert>
        ) : null}

        {manage ? (
          section.type === "products" ? (
            <ProductAdder {...adder} />
          ) : section.type === "categories" ? (
            <CategoryAdder {...adder} />
          ) : (
            <BrandAdder {...adder} />
          )
        ) : null}

        {entries.length === 0 ? (
          <p className="glass-inset rounded-lg px-4 py-8 text-center text-13 text-ink-muted">
            No {noun} is picked yet.{" "}
            {manage
              ? "A section with nothing to show is left out of the shop."
              : ""}
          </p>
        ) : (
          <div className="glass-inset rounded-lg">
            <SortableList
              ids={ids}
              labelOf={(id) => {
                const entry = byKey.get(id);
                return entry ? entryText(entry).name : "the entry";
              }}
              layout="list"
              disabled={!manage || ids.length < 2 || busy || locked}
              onReorder={reorder}
            >
              <ul aria-label={`Entries of ${label} in display order`}>
                {entries.map((entry, index) => (
                  <Row
                    key={ids[index]}
                    id={ids[index]!}
                    entry={entry}
                    index={index}
                    ids={ids}
                    manage={manage}
                    busy={busy || locked}
                    onMove={reorder}
                    onRemove={() => remove(entry)}
                  />
                ))}
              </ul>
            </SortableList>
          </div>
        )}
        <p className="text-13 text-ink-muted">
          {shownText(entries)}{" "}
          {manage && entries.length > 1 && !locked
            ? "Drag an entry by its handle, or focus the handle and use Space and the arrow keys."
            : ""}
        </p>
      </DialogBody>
      <DialogFooter>
        <Button size="lg" onClick={onClose}>
          Done
        </Button>
      </DialogFooter>
    </>
  );
}

/**
 * The entries of one section in a dialog. They are read with the section
 * (`GET …/sections/{id}`), which names every entry and says what the shop
 * makes of it.
 */
export function EntriesDialog({
  sectionId,
  onClose,
}: {
  /** `null` closes the dialog. */
  sectionId: Id | null;
  onClose: () => void;
}) {
  const client = useQueryClient();
  // The board stays while the dialog fades out.
  const [shownId, setShownId] = useState<Id | null>(sectionId);
  if (sectionId && sectionId !== shownId) setShownId(sectionId);
  const section = useSection(sectionId ?? shownId);
  // A section that is gone: the list is loaded again.
  useEffect(() => {
    if (section.error) reloadIfGone(client, section.error);
  }, [client, section.error]);
  const notice = section.error ? describeError(section.error) : null;

  return (
    <Dialog
      open={sectionId !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="lg">
        {section.data ? (
          <EntryBoard
            key={section.data.id}
            section={section.data}
            onClose={onClose}
          />
        ) : (
          <>
            <DialogHeader title="Entries" />
            <DialogBody>
              {notice ? (
                <Alert
                  tone="danger"
                  title="The entries could not be loaded"
                  actions={
                    <Button size="sm" onClick={() => void section.refetch()}>
                      Try again
                    </Button>
                  }
                >
                  {notice.message}
                </Alert>
              ) : (
                <div
                  role="status"
                  aria-label="Loading the entries"
                  className="flex flex-col gap-2"
                >
                  {Array.from({ length: 4 }, (_, index) => (
                    <Skeleton key={index} className="h-10 w-full" />
                  ))}
                </div>
              )}
            </DialogBody>
            <DialogFooter>
              <Button size="lg" onClick={onClose}>
                Close
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
