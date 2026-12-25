import { Link } from "@/i18n/navigation";
import type { MainCategory } from "@/lib/catalogue";
import CategoryPicture from "./CategoryPicture";

/** Tiles for the main categories, each opening its own page. */
export default function CategoryGrid({ mains }: { mains: MainCategory[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {mains.map((m) => (
        <li key={m.slug}>
          <Link
            href={`/repairs/${m.slug}`}
            className="group flex h-full items-start gap-3 rounded-card border border-border bg-background p-4 transition hover:-translate-y-0.5 hover:border-primary hover:shadow-md"
          >
            <CategoryPicture slug={m.slug} icon={m.icon} image={m.image} className="h-11 w-11 rounded-xl" iconClass="h-6 w-6" />
            <span className="min-w-0">
              <span className="block hyphens-auto break-words font-semibold leading-6 text-ink">{m.name}</span>
              <span className="block text-sm leading-5 text-muted">{m.description}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
