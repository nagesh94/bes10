import { PageSkeleton } from "@/components/shell/page-skeleton";

/** Shown the moment a link is clicked, while the server builds the page. */
export default function Loading() {
  return <PageSkeleton narrow />;
}
