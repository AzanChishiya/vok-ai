export type ConnectorId = string;

export type ConnectorResult = {
  source: string;        // connector id
  sourceLabel: string;    // human label
  title: string;
  url: string;
  snippet: string;
  publishedAt?: string;
  license?: string;
  authors?: string[];
};

export type ConnectorSearchFn = (query: string, limit: number) => Promise<ConnectorResult[]>;

export type ConnectorMeta = {
  id: ConnectorId;
  label: string;
  category: string;
  homepage: string;
  apiDocs?: string;
  requiresAuth: boolean;
  free: boolean;
  phase: number;         // implementation phase (1..6)
  implemented: boolean;
};

export type Connector = {
  meta: ConnectorMeta;
  search: ConnectorSearchFn;
};
