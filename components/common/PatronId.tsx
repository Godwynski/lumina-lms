import { Fragment } from "react";

/** An ID or other code ("FAC.ERNESTO.GATDULA", "LIB-2026-52B27C71") that wraps after a dot or dash, not in the middle of a word. Browsers do not agree on breaking after a dash. */
export function PatronId({ id }: { id: string }) {
  return id.split(/(?<=[.-])/).map((part, index) => <Fragment key={index}>{index > 0 && <wbr />}{part}</Fragment>);
}
