import { renderToStaticMarkup } from "react-dom/server";
import { posts } from "./posts";

const headers = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-cache",
  "content-security-policy":
    "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'",
  "x-content-type-options": "nosniff",
};

type Post = (typeof posts)[number];

function DateLine({ date }: { date: string }) {
  return (
    <time dateTime={date}>
      {new Date(date).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" })}
    </time>
  );
}

function Page({ post }: { post: Post | undefined }) {
  const title = post?.title ?? "Blog — Shovon Hasan";
  const url = post ? `https://anveio.com/blog/${post.slug}` : "https://anveio.com/blog";
  const description = post?.description ?? "Writing by Shovon Hasan.";
  const image = `https://anveio.com/writing/${post?.slug ?? "blog"}.png`;
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
        <link rel="canonical" href={url} />
        <meta name="author" content="Shovon Hasan" />
        <meta name="description" content={description} />
        <meta property="og:type" content={post ? "article" : "website"} />
        <meta property="og:site_name" content="Shovon Hasan" />
        <meta property="og:url" content={url} />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={description} />
        <meta property="og:image" content={image} />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta property="og:image:alt" content={title} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={title} />
        <meta name="twitter:description" content={description} />
        <meta name="twitter:image" content={image} />
        <meta name="twitter:image:alt" content={title} />
        {post && <meta property="article:published_time" content={post.date} />}
        <link rel="stylesheet" href="/writing/blog.css" />
      </head>
      <body>
        <header>
          <a href="/">Shovon Hasan</a>
          <nav>
            <a href="/blog">Blog</a>
            <a href="https://blog.shovonhasan.com/">Archive ↗</a>
          </nav>
        </header>
        <main>
          {post ? (
            <article>
              <DateLine date={post.date} />
              <h1>{post.title}</h1>
              <p>{post.description}</p>
              {post.body}
            </article>
          ) : (
            <>
              <h1>Blog</h1>
              {posts.map((entry) => (
                <article key={entry.slug}>
                  <DateLine date={entry.date} />
                  <h2>
                    <a href={`/blog/${entry.slug}`}>{entry.title}</a>
                  </h2>
                  <p>{entry.description}</p>
                </article>
              ))}
            </>
          )}
        </main>
        <footer>
          {post ? (
            <a href="/blog">← All posts</a>
          ) : (
            <a href="https://blog.shovonhasan.com/">Earlier posts on blog.shovonhasan.com ↗</a>
          )}
        </footer>
      </body>
    </html>
  );
}

export function blogResponse(request: Request, slug?: string) {
  if (slug === "what-if-life-was-never-the-same-after-this") {
    return Response.redirect("https://anveio.com/blog/the-last-days-of-normal-life", 308);
  }
  const post = posts.find((entry) => entry.slug === slug);
  const head = request.method === "HEAD";
  if (slug && !post) return new Response(head ? null : "Post not found", { status: 404 });
  return new Response(
    head ? null : "<!doctype html>" + renderToStaticMarkup(<Page post={post} />),
    { headers },
  );
}
