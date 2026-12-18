/** Fetches JSON from the app's API, throwing the response's text when it fails */
export async function fetchJson<T>(
  url: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

/** Sends `body` as JSON to the app's API, answering its JSON (see `fetchJson`) */
export function sendJson<T>(
  url: string,
  method: "POST" | "DELETE" | "PATCH",
  body: unknown,
): Promise<T> {
  return fetchJson<T>(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
