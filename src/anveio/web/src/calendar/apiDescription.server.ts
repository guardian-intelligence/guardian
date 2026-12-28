import source from "../../../../../docs/calendar/anveio-v2.json?raw";
import { apiBase } from "./model";
import type { Environment } from "./store.server";

type Operation = { security: Record<string, string[]>[] };
type Description = {
  info: { description: string };
  servers: { url: string; description: string }[];
  components: { securitySchemes: Record<string, { description: string }> };
  paths: Record<string, Record<string, Operation>>;
};

const documents = new WeakMap<Environment, string>();

// Serve the same tested contract in both environments. A generated client
// must never offer to send a real bearer to a loopback test application.
export function apiDescription(env: Environment) {
  const existing = documents.get(env);
  if (existing) return existing;
  const spec = JSON.parse(source) as Description;
  const omit = env.local ? "OwnerBearer" : "LocalPreview";
  spec.servers = [
    {
      url: env.origin + apiBase,
      description: env.local ? "Loopback preview on this machine" : "Live Anveio Calendar",
    },
  ];
  delete spec.components.securitySchemes[omit];
  if (!env.local) {
    spec.info.description =
      "Changes affect the live calendar. Send the organizer bearer only to https://anveio.com/calendar/api/v2. " +
      spec.info.description;
    spec.components.securitySchemes.OwnerBearer!.description =
      "The Calendar organizer access token. Guest requests do not need it.";
  }
  for (const routes of Object.values(spec.paths)) {
    for (const op of Object.values(routes)) {
      if (!op.security.length) continue;
      op.security = op.security.filter((option) => !Object.hasOwn(option, omit));
      if (!op.security.length) throw new Error("Missing Calendar authentication method");
    }
  }
  const document = JSON.stringify(spec);
  documents.set(env, document);
  return document;
}
