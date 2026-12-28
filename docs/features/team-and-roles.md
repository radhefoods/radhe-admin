# Team and Roles

**Status:** Implemented
**API reference:** sections 2 (admin users), 3 (roles) and 17.1 (permissions) of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: none copied to `reference/backend/`

Two pages under Settings. On **Team** an admin with the Team permission invites the people who use the panel, gives each one role, disables an account, and resets a password or a lost authenticator. On **Roles** an admin with the Roles permission defines what each role may read and change, as a matrix of permissions. Every admin has exactly one role. How permissions are enforced across the panel is in [permissions](../security/permissions.md).

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/settings/team` | `src/app/(panel)/settings/team/page.tsx` | `TeamView` (`src/features/team/team-view.tsx`) | A summary line and the table of admins, newest first. |
| `/settings/roles` | `src/app/(panel)/settings/roles/page.tsx` | `RolesView` (`src/features/roles/roles-view.tsx`) | The table of roles, sorted by key. |

Everything else is a dialog on these two pages; there is no page per admin or per role. Routes: `routes.team`, `routes.roles`.

Columns of the Team table: Admin (name, a "You" badge on the signed-in admin, the email), Role (from `sm`), Status (`StatusBadge kind="admin"`), Two-factor ("Set up" or "Not set up", from `md`), Password ("Must change" or "Own password", from `lg`), Last sign-in (from `md`, "Never" when none), and an actions menu.

Columns of the Roles table: Role (name as a button that opens the role, badges "System" and "Your role", the key), Description (from `lg`), Permissions (see "Rules"), Admins (the names of who has the role, from `md`), and an actions menu.

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `admin_users.read` | Open the Team page. Also lets the Roles page show who has each role, and lets `AdminName` show names across the panel. |
| `admin_users.manage` | Invite, edit, reset a password, reset two-factor. |
| `roles.read` | Open the Roles page and a role's permissions. Also gives the Team dialogs the full list of roles to choose from. |
| `roles.manage` | Create, edit and delete roles. |

The role editor lists the permissions the API answers. Since 2026-12-26 they include `carts.read` ("Shopping carts", below Orders), and since 2026-12-27 `carts.manage`, which sends the reminder email of an abandoned cart ([shopping carts](shopping-carts.md)). Since 2026-12-28 they include `chatbot.read` and `chatbot.manage` ("AI chatbot", after Communication; [AI chatbot](ai-chatbot.md)): 39 permissions in all. Analytics is the one read-only row left, with an empty manage column.

| Without | The panel |
| ------- | --------- |
| `admin_users.read` | Hides the Team entry; the page shows "Your role does not open this page"; the team list is not asked of the API. On the Roles page the Admins column reads "Not shown" with the reason, and dialogs say that the panel cannot tell who has the role. |
| `admin_users.manage` | "Invite an admin" stays visible and disabled with a hint (`ActionButton`). The actions column of the table is left out. |
| `roles.read` | Hides the Roles entry; the page shows the same notice; neither roles nor the permission list are asked. In the Team dialogs only roles that some admin already has can be chosen, and the hint says so. |
| `roles.manage` | "New role" stays visible and disabled with a hint. A role opens read-only: fields disabled, "Close" instead of "Save", the menu entry reads "Show the permissions", no "Delete". |

`read` and `manage` are independent: `manage` does not imply `read`.

## What an admin can do

### Invite an admin

1. "Invite an admin" opens `InviteDialog` (`src/features/team/invite-dialog.tsx`).
2. Fields: Name, Email, Role, Temporary password, and the switch "Email the invitation" (on by default). The temporary password is filled in already with a generated one; "Generate" makes another and a copy button copies it. It is shown as text because it has to be read and handed over.
3. A notice above the switch says what will happen with the password: "The password goes out by email" or "No email is sent".
4. On submit the panel checks the schema (see "Rules") and sends `POST /admin-users`.
5. Afterwards:
   - The API reports `invitationSent`: a toast "Invitation emailed to <email>" and the dialog closes.
   - No email went out (the switch was off, or the email could not be sent): `HandoverDialog` shows the email and the temporary password once more, each with a copy button, and the notice "This is the last time the password is shown". If an email was wanted, a toast first says that it could not be sent.

At the first sign-in the new admin sets up the authenticator and must then choose an own password (see [Sign-in and profile](sign-in-and-profile.md)).

### Edit an admin: name, role, status

1. The actions menu of a row, "Edit", opens `EditAdminDialog` (`src/features/team/edit-admin-dialog.tsx`): Name, Role, and the switch "The account is active".
2. Role and status are locked, with the reason in a notice, in two cases (`accessLock` in `src/features/team/team.ts`): the admin is the signed-in one ("You cannot change your own role or status…"), or the admin is the only active super admin ("…One must remain…").
3. On "Save" only what changed is sent (`toAdminPatch`). With no change the dialog closes without a request.
4. A changed name alone is saved at once.
5. A changed role or status opens a `ConfirmDialog` first, because it signs that admin out everywhere:

   | Change | Title | Confirm label | Tone |
   | ------ | ----- | ------------- | ---- |
   | Disable | "Disable the account of <name>?" | "Disable and sign out" | danger |
   | Enable again | "Enable the account of <name> again?" | "Enable the account" | primary |
   | New role | "Change the role of <name>?" | "Change the role and sign out" | primary |

   Its facts restate the role ("old → new"), the status ("Active → Disabled"), a changed name, and "Signed out everywhere: <name>".
6. Afterwards a toast "<name> saved", with "<first name> was signed out everywhere." when role or status changed. When the admin edited their own name, the panel asks the API again who is signed in, so the top bar follows.

### Reset a password

1. The actions menu, "Reset the password". For the signed-in admin the entry is instead a link "Change your password in your profile".
2. `ResetPasswordDialog` (`src/features/team/reset-dialogs.tsx`) is a danger confirmation with the facts "Admin: <email>" and "Signed out everywhere: At once", and a temporary password field with a freshly generated password. The confirm button is disabled while the password does not fit the rule.
3. On confirm: `POST /admin-users/{id}/reset-password`. The API forces a change at the next sign-in, unlocks the account and ends every session of that admin. No email is sent.
4. Afterwards `HandoverDialog` shows the email and the password once more ("New password for <name>").

### Reset two-factor

1. The actions menu, "Reset two-factor". The entry is disabled and reads "Reset two-factor (none set up)" for an admin without an authenticator.
2. `ResetMfaDialog` is a danger confirmation. For another admin: the authenticator is removed, the admin is signed out everywhere and sets up a new one at the next sign-in. For the signed-in admin ("Reset your own two-factor?"): the same, and "you are signed out everywhere, here too".
3. On confirm: `POST /admin-users/{id}/reset-mfa`. A toast confirms it for another admin; after a reset of one's own, the session ends and the sign-in takes over.

There are no recovery codes and no self-service change of the authenticator; this reset is the way. A sole admin who lost the phone needs the server command described in `DECISIONS.md` ("What the API cannot do").

### Create a role

1. "New role" opens `RoleDialog` (`src/features/roles/role-dialog.tsx`), size `lg`: Name, Key, Description, and the permission matrix.
2. The key is proposed from the name while nothing was typed into it (`keyFromName`: "Order manager" becomes `order_manager`). It cannot change later.
3. The matrix (`PermissionMatrix`, `src/features/roles/permission-matrix.tsx`) has one row per area with what the area covers, and a checkbox for Read and for Manage. A column header ticks or unticks a whole column. An area the API offers only for reading (Analytics) has a dash under Manage.
4. A warning "Manage without read" names the areas that have manage but not read: the API accepts it, but the pages need read.
5. "Create the role" sends `POST /roles` with key, name, description and the ticked permissions. A toast says "Give it to an admin on the Team page."

A click next to the dialog does not close it once something was typed or ticked.

### Edit a role

1. The role's name or "Edit" in its menu opens the same dialog. The key is shown as text.
2. "Save the role" is disabled until something changed. Only what changed is sent; an emptied description is sent as `null`.
3. When the permissions changed and the role is in use (an admin has it, it is the signed-in admin's own, or the panel cannot tell because the team cannot be read), a `ConfirmDialog` comes first: "Change what 3 admins may do?" with the facts "Admins with this role", "Added" and "Removed" (permissions in words, for example "Orders: manage"). The tone is danger when something was removed. Nobody is signed out: the new permissions apply from each admin's next request.
4. Editing one's own role shows the warning "This is your own role: what you untick here you lose at once, including the right to manage roles." After saving, the panel asks the API again who is signed in.
5. Afterwards a toast "Role "<name>" saved".

Wildcards: a role that contains `*` shows a notice "This role contains the wildcard *" and every cell ticked and locked; a role with `orders.*` shows that row as "Everything in this area, also what is added later." In both cases a button replaces the wildcard by the single permissions it stands for today, so they can be unticked one by one (`expandWildcard`). A wildcard that is left alone is kept when the role is saved. Permissions of the role that the API does not list are named in a notice and kept as they are. Permissions the API lists that are neither `read` nor `manage` of an area appear as extra checkboxes under the matrix.

### The system role

A role with `isSystem` (Super Admin, key `super_admin`) carries a "System" badge. It opens read-only with the notice "The system role cannot be changed. Super Admin always exists and grants everything, including roles." and has no "Delete" entry.

### Delete a role

1. "Delete" in the menu of a role (not offered for the system role) opens a danger `ConfirmDialog` with the facts "Key" and, when the team can be read, "Admins with this role".
2. While an admin still has the role, the confirm button is disabled, a warning names the admins and links to the Team page, and the API is not asked.
3. Otherwise "Delete the role" sends `DELETE /roles/{id}`; a toast "Role "<name>" deleted".

## Rules and calculations

Checked by the panel before sending:

| Field | Rule | Where |
| ----- | ---- | ----- |
| Email | Required, at most 254 characters, an email address. | `inviteSchema` |
| Name of an admin | Required, at most 120 characters. | `inviteSchema`, `editSchema` |
| Role of an admin | An id of 24 hexadecimal characters ("Choose a role."). | same |
| Temporary password | 12 to 128 characters (`PASSWORD_MIN`, `PASSWORD_MAX`). | `temporaryPasswordSchema` in `src/features/auth/schemas.ts` |
| Role key | `ROLE_KEY`: `^[a-z][a-z0-9_]{2,40}$`, that is 3 to 41 characters, lower-case letters, digits and `_`, starting with a letter. | `src/features/roles/matrix.ts` |
| Role name | Required, at most 80 characters. | `roleSchema` |
| Role description | Optional, at most 300 characters. | `roleSchema` |

A generated temporary password (`generateTemporaryPassword`) has 16 characters from an alphabet without look-alikes (no `0`/`O`, no `1`/`l`/`I`), in four groups of four joined by hyphens, from `crypto.getRandomValues`.

What the panel works out for display:

| Shown | How |
| ----- | --- |
| The summary above the Team table | Count of admins, active and disabled, and how many active admins have no authenticator yet. |
| "Permissions" of a role | `summarizeAccess`: "Everything" for `*`; otherwise "<granted> of <total>" of the listed permissions, then "Manages …" (areas with read and manage) and "Reads …" (read only), and a badge "Manage without read: …". |
| Rows of the matrix | `buildCatalogue` from `GET /roles/permissions`: the areas the panel knows (`RESOURCES` in `src/lib/auth/permissions.ts`) in that order, then any the API added since, labelled by `humanize`. Until that list arrives, the role dialog shows a skeleton; the list page falls back to `defaultCatalogue()`. |
| The list sent to the API | `fromMatrix`: `*` first, then `<resource>.*` wildcards, then the single permissions in the API's order, then unknown ones. |
| The last active super admin | `isLastActiveSuperAdmin`: role key `super_admin`, status active, and no other active admin with that role. |

What the API decides: whether an email is taken, whether a role is in use or a system role, whether a permission exists, that nobody changes their own role or status, that one active super admin remains, and every sign-out that follows a change.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/admin-users` | The Team table; who has each role; the roles in use | `api.adminUsers.list` |
| `POST /v1/admin/admin-users` | Invite | `api.adminUsers.create` |
| `PATCH /v1/admin/admin-users/{id}` | Name, role, status | `api.adminUsers.update` |
| `POST …/admin-users/{id}/reset-password` | Temporary password | `api.adminUsers.resetPassword` |
| `POST …/admin-users/{id}/reset-mfa` | Remove the authenticator | `api.adminUsers.resetMfa` |
| `GET /v1/admin/roles` | The Roles table; the role choices | `api.roles.list` |
| `GET /v1/admin/roles/permissions` | The rows of the matrix | `api.roles.permissions` |
| `POST /v1/admin/roles` | Create | `api.roles.create` |
| `PATCH /v1/admin/roles/{id}` | Edit | `api.roles.update` |
| `DELETE /v1/admin/roles/{id}` | Delete | `api.roles.remove` |

All are defined in `src/lib/api/endpoints/auth.ts`. `api.adminUsers.get` exists there and is not used by these pages.

Query keys: `queryKeys.adminUsers.list()`, `queryKeys.roles.list()`, `queryKeys.roles.permissions()` (kept fresh for five minutes). The queries run only with the matching `read` permission.

Invalidation: every team mutation invalidates `queryKeys.adminUsers.all`; every role mutation invalidates `queryKeys.roles.all` and `queryKeys.adminUsers.all` (the role's name is shown with every admin). All mutations are `silent`: the dialog shows the error.

How errors are shown:

| Code | Where it lands |
| ---- | -------------- |
| `VALIDATION_FAILED` with field details | At the fields (`useSubmit`). |
| `ADMIN_EMAIL_TAKEN` | At the Email field of the invitation. |
| `ROLE_NOT_FOUND` while inviting | At the Role field ("This role does not exist any more. Choose another one."); roles and admins are loaded again. |
| `ADMIN_NOT_FOUND`, `ROLE_NOT_FOUND`, `ADMIN_SELF_MODIFICATION` while editing an admin | In the dialog; the lists are loaded again. |
| `ADMIN_NOT_FOUND` on a reset | In the confirmation; the list is loaded again. |
| `ROLE_KEY_TAKEN` | At the Key field. |
| `ROLE_PERMISSION_UNKNOWN` | In the dialog; the permission list is loaded again. |
| `ROLE_NOT_FOUND`, `ROLE_IS_SYSTEM` while editing a role | In the dialog; the roles are loaded again. |
| `ROLE_IN_USE`, `ROLE_NOT_FOUND`, `ROLE_IS_SYSTEM` on delete | In the confirmation; roles and admins are loaded again, so the dialog then names who has the role. |
| Anything else | `FormError` in a form, the error notice of the `ConfirmDialog`. |

The sentences for the codes are in `src/lib/api/error-text.ts`.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/team/team-view.tsx` | The Team page: table, menu, the dialogs. |
| `src/features/team/invite-dialog.tsx` | `InviteDialog`, `inviteSchema`. |
| `src/features/team/edit-admin-dialog.tsx` | `EditAdminDialog` with its confirmation. |
| `src/features/team/reset-dialogs.tsx` | `ResetPasswordDialog`, `ResetMfaDialog`. |
| `src/features/team/temporary-password.tsx` | `TemporaryPasswordField`, `temporaryPasswordProblem`, `HandoverDialog`. |
| `src/features/team/team.ts` | The rules the panel can know: `accessLock`, `isLastActiveSuperAdmin`, `toAdminPatch`, `changesAccess`, `roleChoices`, `roleChoicesInUse`, `firstName`. |
| `src/features/team/queries.ts` | `useAdminUsers`, `useRoleChoices`, the mutations, `useDialogTarget`. |
| `src/features/team/team.test.ts`, `team-flows.test.tsx` | Unit tests of the rules; component tests of the list, inviting, editing and the resets. |
| `src/features/roles/roles-view.tsx` | The Roles page, `DeleteRoleDialog`. |
| `src/features/roles/role-dialog.tsx` | `RoleDialog`, `roleSchema`, the confirmation of changed permissions. |
| `src/features/roles/permission-matrix.tsx` | `PermissionMatrix`. |
| `src/features/roles/matrix.ts` | The matrix as data: `buildCatalogue`, `toMatrix`, `fromMatrix`, `cellState`, `setPermission`, `setColumn`, `expandWildcard`, `manageWithoutRead`, `samePermissions`, `permissionChange`, `summarizeAccess`, `keyFromName`, `ROLE_KEY`. |
| `src/features/roles/queries.ts` | `useRoles`, `usePermissionCatalogue`, `useRoleMembers`, the mutations. |
| `src/features/roles/matrix.test.ts`, `roles-flows.test.tsx` | Unit tests of the matrix; component tests of the list, creating, editing and deleting. |
| `src/features/auth/schemas.ts` | `temporaryPasswordSchema`, `generateTemporaryPassword`. |
| `src/lib/auth/permissions.ts` | `RESOURCES`, `PERMISSIONS`, `RESOURCE_LABELS`, `hasPermission`, `describePermission`, `SUPER_ADMIN_ROLE_KEY`. |
| `src/lib/api/endpoints/auth.ts` | The endpoint functions. |

## Not built, limits and known gaps

- No way to delete an admin: an account is disabled. The panel calls no delete endpoint for admins.
- No page for a single admin and no history of what an admin did; the API has no audit log (`DECISIONS.md`, "What the API cannot do").
- No recovery codes and no self-service change of the authenticator, by decision (`DECISIONS.md`).
- The Team list is not searched, filtered or paged: the API returns the whole list.
- "The super admin is the only one who manages roles" was asked in a brief; the API gates roles by `roles.manage` and the panel follows the API (`DECISIONS.md`).
- The forms of the edit dialogs are keyed by the record's id and `updatedAt`: when the admin or the role is changed elsewhere while the dialog is open, the form starts again from the new record and what was typed in it is gone.
- The panel can only warn about "manage without read"; it does not prevent it, because the API accepts it.
