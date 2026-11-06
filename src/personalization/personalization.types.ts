export type AffinityMap = Map<string, number>;

// Anything the shared ranker can order: score desc, then createdAt desc, then id.
export interface SortableRow {
  id: string;
  createdAt: Date;
}

// A row that can be scored by tag overlap.
export interface ScorableItem extends SortableRow {
  tags: string[];
}

export interface RankedItem<T> {
  item: T;
  score: number;
}

export interface RankedMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  personalized: boolean;
  candidateWindow: number;
  // True when `total` counts rows the scorer never saw, so pages past the
  // candidate window come back empty.
  truncated: boolean;
}

// One page of a scored list: the rows carrying their score, plus the meta that
// tells the caller whether the ordering covered the whole catalog.
export interface PersonalizedPage<T> {
  items: (T & { matchScore?: number })[];
  meta: RankedMeta;
}

export interface TaggedRow {
  tags: string[];
  at: Date;
}
