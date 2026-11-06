import { PersonalizationService } from './personalization.service';
import {
  AffinityMap,
  PersonalizedPage,
  ScorableItem,
} from './personalization.types';
import { rankItems } from './personalization.util';

export interface FeedSources<T> {
  // Exact count of rows matching the caller's filters, not the window size.
  total: () => Promise<number>;
  // Rows whose tags intersect the affinity keys, strongest-relevance first.
  matched: (take: number) => Promise<T[]>;
  // Rows ordered newest first, skipping ids already collected as matched.
  recent: (take: number, excludeIds: string[]) => Promise<T[]>;
  engagement: (item: T) => number;
}

// One orchestration for every personalized list: pick a tag-aware candidate
// window, score it, and paginate it. Keeping this in one place is what stops the
// window/total semantics from drifting between resources, discussions and
// workspaces.
export async function personalizedFeed<T extends ScorableItem>(input: {
  personalization: PersonalizationService;
  affinity: AffinityMap;
  sources: FeedSources<T>;
  page: number;
  limit: number;
}): Promise<PersonalizedPage<T>> {
  const { personalization, affinity, sources, page, limit } = input;

  const total = await sources.total();
  const { rows, truncated } = await personalization.collectCandidates<T>({
    total,
    window: personalization.candidateWindow(),
    matched: sources.matched,
    recent: sources.recent,
    idOf: (row) => row.id,
  });

  const ranked = rankItems(rows, affinity, sources.engagement);

  return personalization.paginate(ranked, page, limit, {
    total,
    truncated,
  });
}

// Prisma `tags` filters take a plain array; the affinity map is already ordered
// strongest first, so the first N keys are the best prefilter.
export function affinityKeys(affinity: AffinityMap, limit: number): string[] {
  return [...affinity.keys()].slice(0, limit);
}
