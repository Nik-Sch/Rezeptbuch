import uFuzzy from '@leeoniya/ufuzzy';

interface Searchable {
  title: string;
  ingredients: string[];
}

// strict: every term is a substring; tolerant: one typo per term, only used when strict finds nothing
const strict = new uFuzzy();
const tolerant = new uFuzzy({ intraMode: 1 });

/** lowercase, ß→ss, strip diacritics (ä→a) so 'kase', 'käse' and 'Käse' match alike */
export function normalize(s: string): string {
  return uFuzzy.latinize(s.toLocaleLowerCase('de').replaceAll('ß', 'ss'));
}

interface Haystacks {
  title: string;
  all: string;
}
const haystackCache = new WeakMap<Searchable, Haystacks>();

function haystacksOf(recipe: Searchable): Haystacks {
  let h = haystackCache.get(recipe);
  if (!h) {
    const title = normalize(recipe.title);
    h = { title, all: `${title}\n${normalize(recipe.ingredients.join('\n'))}` };
    haystackCache.set(recipe, h);
  }
  return h;
}

function ranked(uf: uFuzzy, haystack: string[], needle: string): number[] {
  // terms in any order (uFuzzy permutes up to 5 terms)
  const [idxs, info, order] = uf.search(haystack, needle, 5);
  if (!idxs) return [];
  // info/order are null above uFuzzy's ranking threshold (1000 matches): keep haystack order
  return info && order ? order.map((i) => info.idx[i]) : idxs;
}

function searchPass<T extends Searchable>(
  uf: uFuzzy,
  recipes: T[],
  needle: string,
  inIngredients: boolean,
): T[] {
  const hs = recipes.map(haystacksOf);
  const titleHits = ranked(
    uf,
    hs.map((h) => h.title),
    needle,
  );
  if (!inIngredients) return titleHits.map((i) => recipes[i]);
  // title matches always rank above matches that need the ingredients
  const seen = new Set(titleHits);
  const allHits = ranked(
    uf,
    hs.map((h) => h.all),
    needle,
  ).filter((i) => !seen.has(i));
  return [...titleHits, ...allHits].map((i) => recipes[i]);
}

/** Recipes matching every term of `query` (any order), best match first. */
export function searchRecipes<T extends Searchable>(
  recipes: T[],
  query: string,
  inIngredients: boolean,
): T[] {
  const needle = normalize(query.trim());
  if (needle === '') return recipes;
  const hits = searchPass(strict, recipes, needle, inIngredients);
  return hits.length > 0 ? hits : searchPass(tolerant, recipes, needle, inIngredients);
}
