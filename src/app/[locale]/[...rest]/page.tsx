import { notFound } from "next/navigation";

// Any unknown address under a language shows the site's own "not found" page.
export default function CatchAll() {
  notFound();
}
