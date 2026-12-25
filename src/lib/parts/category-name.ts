type Step = { id: string; name: string };

/**
 * The name of a webshop category for search engines, from its trail
 * (group, brand, series, model). The brand is added when the name lacks it
 * ("iPhone 13" -> "Apple iPhone 13"), and the group when it is not the spare
 * parts, so the same model under Accessories gets another title.
 */
export function categorySearchName(trail: Step[]): string {
  const current = trail.at(-1);
  if (!current) return "";
  const [group, brand] = trail;
  const lacksBrand = trail.length > 2 && !current.name.toLowerCase().includes(brand.name.toLowerCase());
  const name = lacksBrand ? `${brand.name} ${current.name}` : current.name;
  return trail.length > 1 && !/replacement|reservedel/i.test(group.name) ? `${name} – ${group.name}` : name;
}
