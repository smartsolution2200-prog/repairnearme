import { notFound } from "next/navigation";

// Unknown addresses under a language show the site's own 404 page.
export default function CatchAll() {
  notFound();
}
