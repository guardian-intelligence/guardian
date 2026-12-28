import "../styles/calendar.css";
import { useLocation } from "@tanstack/react-router";
import { lazy, Suspense, useSyncExternalStore } from "react";
import { useEmbeddedPage } from "./embedding";
import { Loading, PageError } from "./ui";
import { prefix } from "./model";
import { Workspace, PublicLink } from "./entry";
const Directory = lazy(() => import("./Guest").then((m) => ({ default: m.Directory })));
const Receipt = lazy(() => import("./Guest").then((m) => ({ default: m.Receipt })));
const PrivateProposal = lazy(() =>
  import("./Proposals").then((m) => ({ default: m.PrivateProposal })),
);
const Discover = lazy(() => import("./DiscoverPage").then((m) => ({ default: m.Discover })));
const SequenceReceipt = lazy(() =>
  import("./SequenceGuest").then((m) => ({ default: m.SequenceReceipt })),
);
const EventLanding = lazy(() => import("./PublicEvent").then((m) => ({ default: m.EventLanding })));
const EventReceipt = lazy(() => import("./PublicEvent").then((m) => ({ default: m.EventReceipt })));
const UpcomingEvents = lazy(() =>
  import("./PublicEvent").then((m) => ({ default: m.UpcomingEvents })),
);
const PublicForm = lazy(() => import("./RoutingPage").then((m) => ({ default: m.PublicForm })));
// A new private link can change only the URL fragment. Browsers reuse the
// document, so the previous form and its outstanding requests must unmount.
function watchReceipt(notify: () => void) {
  window.addEventListener("hashchange", notify);
  window.addEventListener("popstate", notify);
  return () => {
    window.removeEventListener("hashchange", notify);
    window.removeEventListener("popstate", notify);
  };
}
const currentFragment = () => location.hash;

export function CalendarPending() {
  return (
    <>
      <div className="av-calendar av-pending">
        <Loading />
      </div>
      <noscript>
        <p>Turn on JavaScript to use the interactive calendar.</p>
      </noscript>
    </>
  );
}
export function CalendarApp() {
  const frame = useEmbeddedPage();
  // Editing and viewing an invitation use the same catch-all route. Subscribe
  // to its path so that client navigation updates the screen as well as the URL.
  const pathname = useLocation({ select: (current) => current.pathname });
  const [section = "", id = "", slug = "", ...extra] = pathname
    .slice(prefix.length)
    .split("/")
    .filter(Boolean);
  const hash = useSyncExternalStore(watchReceipt, currentFragment);
  const [uid = "", ...others] = hash.slice(1).split(",");
  const page = () => {
    if (
      frame.framed &&
      !(
        section === "i" ||
        (section === "p" && slug) ||
        section === "proposal" ||
        section === "booking" ||
        section === "sequence"
      )
    )
      return <PageError error="Open this page directly in Anveio Calendar." />;
    if (extra.length || [section, id, slug].some((s) => !/^[-\w]*$/.test(s)))
      return <PageError error="Check your calendar link." />;
    if (
      ["booking", "rsvp", "sequence", "proposal"].includes(section) &&
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(uid)
    )
      return <PageError error="This private link is incomplete." />;
    if (section === "privacy" && !id)
      return (
        <main className="av-center">
          <article className="av-surface av-stack" style={{ maxWidth: 650, padding: 28 }}>
            <h1>Anveio Calendar privacy</h1>
            <p>
              This calendar is managed by one organizer. We use the name, email and meeting details
              you submit to schedule your appointment. The organizer can see them. Keep invitation
              and confirmation links private.
            </p>
            <p>
              Google sign-in verifies the organizer’s identity. Google Calendar provides busy times
              for conflict checks. Anveio copies accepted appointments to the organizer’s primary
              calendar with their title, location and times, and reconciles changes. It does not
              invite guests by email or send their form answers to Google.
            </p>
            <p>
              Booking records remain in the organizer’s private workspace. Contact the organizer who
              sent your link to request access or deletion. The organizer can revoke Google access
              in their Google Account. Existing copies remain in Google Calendar.
            </p>
            <p>
              Anveio uses Google data only to provide scheduling. It does not sell this data, use it
              for advertising or train AI models with it. Its use of Google data follows the{" "}
              <a href="https://developers.google.com/terms/api-services-user-data-policy">
                Google API Services User Data Policy
              </a>
              , including Limited Use requirements.
            </p>
            <a href="/calendar">Anveio Calendar</a>
          </article>
        </main>
      );
    if (section === "discover" && !slug) return <Discover id={id} />;
    if (section === "r" && id && !slug) return <PublicForm slug={id} />;
    if (section === "e" && id && !slug) return <EventLanding slug={id} />;
    if (section === "rsvp" && uid && !id) return <EventReceipt key={uid} receipt={uid} />;
    if (section === "upcoming" && id && !slug) return <UpcomingEvents username={id} />;
    if (section === "i" && id && !slug) return <PublicLink path={"i/" + id} />;
    if (section === "p" && id)
      return slug ? <PublicLink path={"public/" + id + "/" + slug} /> : <Directory username={id} />;
    if (section === "sequence" && uid && !id) return <SequenceReceipt key={uid} receipt={uid} />;
    if (section === "proposal" && uid && !id) return <PrivateProposal key={uid} receiptId={uid} />;
    if (section === "booking" && !id && uid)
      return (
        <Receipt
          key={uid}
          uid={uid}
          others={others.filter((k) => /^[\da-f-]{36}$/.test(k)).slice(0, 51)}
        />
      );
    if (
      ["e", "r", "rsvp", "upcoming", "booking", "proposal", "sequence", "i", "p"].includes(section)
    )
      return <PageError error="This link is incomplete." />;
    return <Workspace page={section || "new"} id={id} />;
  };
  return (
    <div {...frame.props}>
      <Suspense fallback={<Loading />}>{page()}</Suspense>
    </div>
  );
}
