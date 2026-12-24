/** Sends JSON and returns the JSON answer. Throws the server's own reason, or `failure` when it gave none. */
export async function sendJson<T = Record<string, unknown>>(url: string, method: string, body: unknown, failure: string): Promise<T> {
  const response = await fetch(url, {
    method,
    ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const reason = [result?.error, result?.message].find((text) => typeof text === "string" && text.trim());
    throw new Error(reason ?? failure);
  }
  return result;
}
