# Feature document template

Copy this into `docs/features/<name>.md` and fill every section. Leave a section out only when it truly has nothing (say "None." rather than deleting "Permissions"). Keep it to what the code does; see the [documentation standard](documentation-standard.md).

```markdown
# <Feature name as the panel calls it>

**Status:** Implemented | Partial | Planned | Deprecated
**API reference:** section N of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/<file>.md`](../reference/backend/<file>.md)

One paragraph: what an admin does here and why it exists.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |

## Permissions

| Permission | Allows |
| ---------- | ------ |

What is hidden, what is disabled with a hint, what is not asked of the API without the permission.

## What an admin can do

The workflows, in the order they happen. For each: the control, what is checked before the request,
what is confirmed, what the panel shows afterwards.

## Rules and calculations

Validation the panel does before sending (with the limits), what the API decides, units, rounding.
Link to `business-logic/` for anything shared with other features.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |

Query keys, what a write invalidates, how errors are shown (which codes land on which field or notice).

## Source files

| File | Role |
| ---- | ---- |

Views, dialogs, schema and helper modules, `queries.ts`, tests, the mock module.

## Not built, limits and known gaps

What the backend offers or a brief asked for that the panel does not have; what is deliberately left out
(with a pointer to `DECISIONS.md`).
```

## Notes

- The page table comes from `src/app/(panel)/…/page.tsx` and `src/lib/routes.ts`.
- Permissions are the strings checked in the code (`RequirePermission`, `ActionButton`, `useCan`), not a guess from the navigation.
- "API calls" lists the functions of `src/lib/api/endpoints/*.ts` the feature really calls.
- Tests are part of the source files: they are the quickest way for a reader to see a workflow end to end.
