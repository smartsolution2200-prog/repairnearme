import Image from "next/image";
import { toneFor } from "@/lib/category-colors";
import Icon, { iconName } from "./Icon";

/** A main category's own picture, or its icon on the category's colour. The name stands beside it. */
export default function CategoryPicture({ slug, icon, image, className, iconClass }: {
  slug: string; icon: string; image: string | null; className: string; iconClass: string;
}) {
  const tone = toneFor(slug);
  return (
    <span aria-hidden="true" className={`relative flex shrink-0 items-center justify-center overflow-hidden ${tone.soft} ${tone.icon} ${className}`}>
      {image ? <Image src={image} alt="" fill unoptimized className="object-cover" /> : <Icon name={iconName(icon)} className={iconClass} />}
    </span>
  );
}
