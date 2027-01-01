import { readFileSync } from "node:fs";
import { imageSize } from "image-size";
import { expect, test } from "vitest";
import { blogResponse } from "./page";
import { posts } from "./posts";

test("the blog links to every post and keeps the previous archive accessible", async () => {
  const index = await blogResponse(new Request("https://anveio.com/blog")).text();
  expect(index).toContain('href="https://blog.shovonhasan.com/"');
  for (const { slug } of posts) expect(index).toContain(`href="/blog/${slug}"`);
});

test("the index and each permalink serve a full-sized social card and support HEAD", async () => {
  for (const slug of [undefined, ...posts.map((post) => post.slug)]) {
    const url = slug ? `https://anveio.com/blog/${slug}` : "https://anveio.com/blog";
    const html = await blogResponse(new Request(url), slug).text();
    expect(html).toContain(`rel="canonical" href="${url}"`);
    const file = `${slug ?? "blog"}.png`;
    for (const tag of ["og:image", "twitter:image"])
      expect(html).toContain(`"${tag}" content="https://anveio.com/writing/${file}"`);
    expect(
      imageSize(readFileSync(new URL(`../../public/writing/${file}`, import.meta.url))),
    ).toMatchObject({ width: 1200, height: 630, type: "png" });
    const head = blogResponse(new Request(url, { method: "HEAD" }), slug);
    expect(head.status).toBe(200);
    expect(head.body).toBeNull();
  }
});

test("unknown posts return 404", () => {
  expect(blogResponse(new Request("https://anveio.com/blog/missing"), "missing").status).toBe(404);
});

test("shared links to the earlier title still reach the revised article", () => {
  const slug = "what-if-life-was-never-the-same-after-this";
  for (const method of ["GET", "HEAD"]) {
    const response = blogResponse(new Request(`https://anveio.com/blog/${slug}`, { method }), slug);
    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe(
      "https://anveio.com/blog/the-last-days-of-normal-life",
    );
  }
});
