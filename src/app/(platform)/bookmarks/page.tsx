import { redirect } from "next/navigation";
export default function BookmarksPage() {
  redirect("/opportunities?bookmarked=1&relevance=all");
}
