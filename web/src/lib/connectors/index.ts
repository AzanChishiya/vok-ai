import { ALL_SOURCES } from "./registry";
import { connectors as phase1 } from "./phase1";
import { connectors as phase2 } from "./phase2";
import { connectors as phase3 } from "./phase3";
import { connectors as phase4 } from "./phase4";
import { connectors as phase5 } from "./phase5";
import type { Connector, ConnectorMeta, ConnectorResult } from "./types";

const implemented: Record<string, Connector> = { ...phase1, ...phase2, ...phase3, ...phase4, ...phase5 };

export function getConnector(id: string): Connector | undefined {
  return implemented[id];
}

export function listImplemented(): string[] {
  return Object.keys(implemented);
}

export function metaWithStatus(): ConnectorMeta[] {
  return ALL_SOURCES.map((m) => ({ ...m, implemented: !!implemented[m.id] }));
}

export async function searchSources(
  query: string,
  sourceIds: string[],
  limitPerSource = 5,
): Promise<ConnectorResult[]> {
  const ids = sourceIds.length ? sourceIds : Object.keys(implemented);
  const valid = ids.filter((id) => implemented[id]);
  const results = await Promise.all(
    valid.map(async (id) => {
      try {
        return await implemented[id].search(query, limitPerSource);
      } catch (e) {
        return [] as ConnectorResult[];
      }
    }),
  );
  const flat = results.flat();
  // simple dedup by URL
  const seen = new Set<string>();
  const out: ConnectorResult[] = [];
  for (const r of flat) {
    if (seen.has(r.url)) continue;
    seen.add(r.url);
    out.push(r);
  }
  return out;
}
