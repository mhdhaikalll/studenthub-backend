export type AffinityMap = Map<string, number>;

export interface ScorableItem {
  id: string;
  tags: string[];
  createdAt: Date;
}

export interface RankedItem<T> {
  item: T;
  score: number;
}

export interface PersonalizedPage<T> {
  data: (T & { matchScore?: number })[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    personalized: boolean;
    candidateWindow: number;
  };
}

export interface TaggedRow {
  tags: string[];
  at: Date;
}
