"use client";

import { ScrollX } from "@/components/ui/scroll-x";
import { Card, CardBody, CardHeader } from "@/components/ui/surface";
import { useAccountingAccess } from "@/lib/auth/accounting-access";
import { moment, text } from "../shared/format";
import { permissionText } from "./change-problems";

/**
 * What a tax adviser may do, as `GET access/me` answers it: what is always
 * open, and what the owner allowed on top, since when and until when.
 * Nothing of the management is here.
 */
export function OwnAccess() {
  const { access } = useAccountingAccess();
  if (!access) return null;
  const granted = new Set<string>(
    access.grants.map((grant) => grant.permission),
  );
  // What is open without a grant of the owner.
  const always = access.permissions.filter(
    (permission) => !granted.has(permission),
  );

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader
          title="What you may always do"
          description="Open to every tax adviser, without the owner allowing more."
        />
        <CardBody>
          {always.length === 0 ? (
            <p className="text-13 text-ink-muted">Nothing is listed.</p>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {always.map((permission) => {
                const words = permissionText(permission);
                return (
                  <li key={permission} className="text-sm text-ink">
                    {words.label}
                    {words.allows ? (
                      <span className="block text-13 text-ink-muted">
                        {words.allows}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="What the owner allowed you"
          description="Each permission is given by the owner, and can end on a day or be taken back."
        />
        <CardBody>
          {access.grants.length === 0 ? (
            <p className="text-13 text-ink-muted">
              Nothing more yet. Ask the owner with “Request permission”.
            </p>
          ) : (
            <ScrollX label="What the owner allowed you">
              <table className="w-full min-w-[40rem] text-13">
                <caption className="sr-only">
                  What the owner allowed you
                </caption>
                <thead>
                  <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
                    <th scope="col" className="py-2 pr-3">
                      Permission
                    </th>
                    <th scope="col" className="py-2 pr-3">
                      Allowed
                    </th>
                    <th scope="col" className="py-2 pr-3">
                      Until
                    </th>
                    <th scope="col" className="py-2">
                      Note
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {access.grants.map((grant) => {
                    const words = permissionText(grant.permission);
                    return (
                      <tr key={grant.permission} className="align-top">
                        <td className="py-2 pr-3 text-ink">
                          {words.label}
                          {words.allows ? (
                            <span className="block text-xs text-ink-subtle">
                              {words.allows}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap tabular">
                          {moment(grant.grantedAt)}
                          <span className="block text-xs text-ink-subtle">
                            by the owner
                          </span>
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap tabular">
                          {grant.expiresAt
                            ? moment(grant.expiresAt)
                            : "Until the owner takes it back"}
                        </td>
                        <td className="py-2 text-ink-muted">
                          {text(grant.note)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ScrollX>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
