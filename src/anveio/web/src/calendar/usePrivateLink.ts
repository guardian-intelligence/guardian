import { useRef } from "react";
import { saveOnce } from "./client";
import type { PrivateLink } from "./model";

// Keep the retry key local to the form. Saving the same choices after a
// dropped reply must not create a second shareable URL.
export function usePrivateLink(eventId: string) {
  const retry = useRef<{ signature: string; key: string } | null>(null);
  return async (body: unknown, version: number, id?: string) => {
    const signature = JSON.stringify([eventId, id, body, version]);
    if (retry.current?.signature !== signature)
      retry.current = { signature, key: crypto.randomUUID() };
    const path = `event-types/${eventId}/private-links` as const;
    const saved = await saveOnce<PrivateLink>(id ? `${path}/${id}` : path, {
      owner: true,
      body,
      version,
      key: retry.current.key,
      method: id ? "PATCH" : "POST",
    });
    retry.current = null;
    return saved;
  };
}
