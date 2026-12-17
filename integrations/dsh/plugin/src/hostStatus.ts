const HINT = "Restart DSH and inspect its log.";
const MAX_DETAIL = 200;

/**
 * Read the host status, keeping the HTTP status and a short body snippet in
 * the error so an auth refusal (401/403) or a handler failure (400/500) is
 * distinguishable from an unreachable host.
 */
export async function fetchHostStatus(url = "/openmotion-dsh/status"): Promise<{ studioUrl: string }> {
  let response: Response;
  try {
    response = await fetch(url);
  } catch (error) {
    const reason = error instanceof Error && error.message ? ` (${error.message})` : "";
    throw new Error(`OpenMotion host connection is unavailable${reason}. ${HINT}`);
  }
  if (!response.ok) throw new Error(`OpenMotion host status failed: ${await describeResponse(response)}. ${HINT}`);
  return response.json();
}

/** `HTTP <status> [<text>][: <body snippet>]`, with whitespace collapsed and the body capped. */
export async function describeResponse(response: Response): Promise<string> {
  let body = "";
  try {
    body = (await response.text()).replace(/\s+/g, " ").trim();
  } catch {
    body = "";
  }
  if (body.length > MAX_DETAIL) body = body.slice(0, MAX_DETAIL) + "…";
  const status = `HTTP ${response.status}${response.statusText ? " " + response.statusText : ""}`;
  return body ? `${status}: ${body}` : `${status} (empty response)`;
}
