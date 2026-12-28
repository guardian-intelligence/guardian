import { useEffect, useState, type CSSProperties } from "react";
import { Video } from "lucide-react";
import type { EventBackground, Presenter, PublicEvent } from "./eventModel";
import { Avatar } from "./ui";
import { local } from "./client";

// Published images can be loaded by the browser normally. Unpublished photos
// require the same organizer request header as settings and drafts.
export function Photo({
  url,
  privatePhoto = false,
  alt = "",
}: {
  url: string;
  privatePhoto?: boolean;
  alt?: string;
}) {
  const [src, show] = useState<{ url: string; blob: string }>();
  useEffect(() => {
    if (!privatePhoto) return;
    let blob: string | undefined;
    const controller = new AbortController();
    void fetch(url, {
      headers: { "x-anveio-workspace": local() ? "local" : "owner" },
      signal: controller.signal,
      mode: "same-origin",
      referrerPolicy: "no-referrer",
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.blob() : null))
      .then((image) => {
        if (!image || controller.signal.aborted) return;
        blob = URL.createObjectURL(image);
        show({ url, blob });
      })
      .catch(() => {});
    return () => {
      controller.abort();
      if (blob) URL.revokeObjectURL(blob);
    };
  }, [url, privatePhoto]);
  const value = privatePhoto ? (src?.url === url ? src.blob : undefined) : url;
  return value ? <img src={value} alt={alt} decoding="async" /> : null;
}
export function Backdrop({ config }: { config: EventBackground }) {
  const [a, b, c] = config.colors;
  return (
    <div
      className={"av-ambient " + config.effect}
      aria-hidden
      style={{ "--art-a": a, "--art-b": b, "--art-c": c } as CSSProperties}
    />
  );
}

export function SpeakerList({ people }: { people: Presenter[] }) {
  return (
    <div className="av-speakers">
      {people.map((p, index) => (
        <div key={index} className="av-speaker">
          {p.avatarUrl ? <Photo url={p.avatarUrl} /> : <Avatar name={p.name} />}
          <div>
            <strong>{p.name}</strong>
            {p.role && <p>{p.role}</p>}
            <div className="av-actions">
              {p.links.map((link, i) => (
                <a key={i} target="_blank" rel="noreferrer" href={link.url}>
                  {new URL(link.url).hostname}
                </a>
              ))}
              {p.media.map((m, i) => (
                <a key={i} href={m.url} rel="noreferrer" target="_blank">
                  {m.label || new URL(m.url).hostname}
                </a>
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
export function Program({ event: e }: { event: PublicEvent }) {
  return (
    <>
      {!!e.lineup?.people.length && (
        <section className="av-stack">
          <h3>Lineup</h3>
          <hr />
          <SpeakerList people={e.lineup.people} />
        </section>
      )}
      {!!e.liveStreams.length && (
        <section className="av-stack">
          <h3>Live streams</h3>
          <hr />
          <div className="av-actions">
            {e.liveStreams.map((x, i) => (
              <a className="av-btn" key={i} href={x.url} target="_blank" rel="noreferrer">
                <Video />
                Watch live · {new URL(x.url).hostname}
              </a>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
