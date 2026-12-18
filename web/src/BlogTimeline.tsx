import { ArrowUpRight } from "lucide-react";
import { beijingDate } from "../../shared/planDates.mts";
import type { BlogSummary } from "../../shared/contracts";
import { taskMarkdownText } from "./taskMarkdown";

const weekday = new Intl.DateTimeFormat("zh-CN", {
  weekday: "short",
  timeZone: "Asia/Shanghai",
});

export default function BlogTimeline({
  posts,
  searching,
  onOpen,
}: {
  posts: BlogSummary[];
  searching: boolean;
  onOpen: (id: number) => void;
}) {
  const days = new Map<string, BlogSummary[]>();
  for (const post of posts) {
    const date = beijingDate(new Date(post.updatedAt));
    const items = days.get(date);
    if (items) items.push(post);
    else days.set(date, [post]);
  }
  return (
    <div className="blog-timeline">
      {searching && (
        <h2 aria-live="polite">
          搜索结果<small>{posts.length} 篇</small>
        </h2>
      )}
      {[...days].map(([date, items]) => (
        <div className="blog-day" key={date}>
          <time dateTime={date}>
            <small>{date.slice(0, 7)}</small>
            <strong>{date.slice(8)}</strong>
            {weekday.format(new Date(date))}
          </time>
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  aria-label={item.title}
                  onClick={() => onOpen(item.id)}
                >
                  <span className="blog-post-title">{item.title}</span>
                  <span className="blog-excerpt">
                    {taskMarkdownText(item.excerpt.trim().split(/\n\s*\n/)[0])}
                  </span>
                  <ArrowUpRight size={18} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
