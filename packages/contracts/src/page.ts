// A page an agent wrote (HTML with its own scripts): the wall it runs behind, said once for the server that sends the
// frame, the app that opens it and the phone.

/** No network of any kind: only what is written in the page itself. */
export const PAGE_POLICY =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'"

/** Scripts and a form's submit event; never `allow-same-origin`, which would hand the page Zorel's own reach. */
export const PAGE_SANDBOX = "allow-scripts allow-forms"

/** What a page may weigh when an agent writes it, and what a read of one gives back whole. */
export const MAX_PAGE = 512 * 1024
