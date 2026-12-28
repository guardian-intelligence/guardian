import { CalendarSearch } from "./CalendarSearch";
import { OneOff } from "./entry";
import type { ReportIndex } from "./reportView";
import type { BookingIndex } from "./bookingViews";
import { OwnerClock } from "./ownerClock";
import { useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState, lazy, Suspense } from "react";
import {
  BarChart3,
  Bell,
  CalendarCheck,
  BookUser,
  CalendarDays,
  Clock3,
  Home,
  Link2,
  Menu,
  Plus,
  Search,
  Settings,
  Settings2,
  X,
} from "lucide-react";
import { absolute, local, useData, useLiveChecks, api } from "./client";
import {
  prefix,
  profilePath,
  type AvailabilityView,
  type CalendarSourcesView,
  type PreferencesView,
  type Dashboard,
  type LinksView,
  type LinkEditorView,
  type ComposerSummary,
  type HomeView,
  type AppointmentView,
} from "./model";
import { OwnerGate, OwnerSignOut } from "./OwnerGate";
import { Avatar, Brand, CopyButton, Loading, OpenLink, PageError } from "./ui";
const BookForGuest = lazy(() => import("./BookForGuest"));
const BookingActivity = lazy(() => import("./BookingActivity"));
const Setup = lazy(() => import("./Setup"));

const InviteResult = lazy(() =>
  import("./InviteResult").then((m) => ({ default: m.InviteResult })),
);
const Editor = lazy(() => import("./Editor").then((m) => ({ default: m.Editor })));
const EventsPage = lazy(() => import("./EventsPage").then((m) => ({ default: m.EventsPage })));
const Links = lazy(() => import("./Links").then((m) => ({ default: m.Links })));
const HomePage = lazy(() => import("./BookingPage").then((m) => ({ default: m.HomePage })));
const Appointment = lazy(() => import("./BookingPage").then((m) => ({ default: m.Appointment })));
const Bookings = lazy(() => import("./BookingPage").then((m) => ({ default: m.Bookings })));
const Availability = lazy(() =>
  import("./SchedulePage").then((m) => ({ default: m.Availability })),
);
const ProfileSettings = lazy(() =>
  import("./SchedulePage").then((m) => ({ default: m.ProfileSettings })),
);
const RoutingPage = lazy(() => import("./RoutingPage").then((m) => ({ default: m.RoutingPage })));
const WorkflowsPage = lazy(() =>
  import("./WorkflowsPage").then((m) => ({ default: m.WorkflowsPage })),
);
const ConnectionsPage = lazy(() =>
  import("./ConnectionsPage").then((m) => ({ default: m.ConnectionsPage })),
);
const ContactsPage = lazy(() =>
  import("./ContactsPage").then((m) => ({ default: m.ContactsPage })),
);
const SequencesPage = lazy(() =>
  import("./SequencesPage").then((m) => ({ default: m.SequencesPage })),
);
const Teams = lazy(() => import("./TeamsPage").then((m) => ({ default: m.Teams })));
const Insights = lazy(() => import("./InsightsPage").then((m) => ({ default: m.Insights })));
const nav = [
  ["home", "Home", Home],
  ["links", "Links", Link2],
  ["bookings", "Bookings", CalendarDays],
  ["availability", "Availability", Clock3],
  ["apps", "Calendars", CalendarCheck],
  ["contacts", "Contacts", BookUser],
  ["insights", "Insights", BarChart3],
  ["settings", "Settings", Settings],
] as const;
export function Workspace(props: { page: string; id: string }) {
  return (
    <OwnerGate>
      <WorkspaceContent {...props} />
    </OwnerGate>
  );
}
function useBookingUpdates(active: boolean, revision: string | undefined, refresh: () => void) {
  useEffect(() => {
    if (!active || !revision) return;
    const controller = new AbortController();
    let reading = false;
    function idle() {
      return (
        document.visibilityState === "visible" &&
        !document.querySelector("dialog[open]") &&
        !document.activeElement?.matches("input,select,textarea,[contenteditable]")
      );
    }
    async function check() {
      if (reading || !idle()) return;
      reading = true;
      try {
        const current = await api<string>("workspace/revision", {
          owner: true,
          signal: controller.signal,
        });
        if (current !== revision && !controller.signal.aborted && idle()) refresh();
      } catch {
        // The normal workspace read preserves the last snapshot and shows
        // a connection warning. Abort is expected when changing pages.
        if (!controller.signal.aborted && idle()) refresh();
      } finally {
        reading = false;
      }
    }
    const online = () => void check();
    window.addEventListener("online", online);
    const timer = setInterval(online, 20000);
    return () => {
      controller.abort();
      window.removeEventListener("online", online);
      clearInterval(timer);
    };
  }, [active, revision, refresh]);
}
function workspacePath(page: string, id: string, selected: string | null, template: string | null) {
  if (selected !== null) return "workspace?view=appointment&uid=" + encodeURIComponent(selected);
  switch (page) {
    case "links":
    case "home":
    case "bookings":
    case "insights":
    case "availability":
    case "settings":
    case "apps":
    case "setup":
      return "workspace?view=" + page;
    case "contacts":
    case "invitation":
    case "book":
      return "workspace?view=summary";
    case "new":
      return (
        "workspace?view=composer" +
        (template !== null ? "&template=" + encodeURIComponent(template) : "")
      );
    case "edit":
      return id ? "workspace?edit=" + encodeURIComponent(id) : "workspace?view=linkEditor";
    default:
      return "workspace";
  }
}
function WorkspaceContent({ page, id }: { page: string; id: string }) {
  const searchString = useLocation({ select: (location) => location.searchStr });
  const navigate = useNavigate();
  const router = useRouter();
  const selected = page === "bookings" ? new URLSearchParams(searchString).get("uid") : null;
  const template = page === "new" ? new URLSearchParams(searchString).get("template") : null;
  const pathData = workspacePath(page, id, selected, template);
  const {
    data: currentData,
    error,
    refresh,
    code,
  } = useData<
    | Dashboard
    | CalendarSourcesView
    | PreferencesView
    | AvailabilityView
    | ComposerSummary
    | HomeView
    | AppointmentView
    | LinksView
    | LinkEditorView
    | BookingIndex
    | ReportIndex
  >(pathData, true, undefined, undefined, true);
  const [previous, setPrevious] = useState(currentData);
  useEffect(() => {
    if (currentData) setPrevious(currentData);
  }, [currentData]);
  const data = currentData ?? previous;
  useBookingUpdates(
    !!currentData && (page === "bookings" || page === "home"),
    data && "revision" in data ? data.revision : undefined,
    refresh,
  );
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState(false);
  const updates = useData<{ unread: number }>(
    data ? "me/activity?view=count" : "",
    true,
    undefined,
    undefined,
    true,
  );
  useLiveChecks(!!data && !panel, updates.refresh, 30000);
  const unseen = updates.data?.unread ?? 0;
  const badge = unseen > 99 ? "99+" : unseen;
  const activitySuffix = unseen === 1 ? " unread guest update" : " unread guest updates";
  const activityName = unseen ? unseen + activitySuffix : "Booking activity";
  function activityButton(compact = false) {
    return (
      <button
        type="button"
        className={compact ? "av-icon quiet av-activity-open" : "av-activity-open"}
        title={activityName}
        aria-description={unseen > 99 ? activityName : undefined}
        onClick={() => setPanel(true)}
      >
        <Bell />
        <span className={compact ? "av-visually-hidden" : undefined}>Booking activity </span>
        {unseen > 0 && (
          <>
            <span className="av-activity-badge">{badge}</span>
            <span className="av-visually-hidden">{activitySuffix}</span>
          </>
        )}
      </button>
    );
  }
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const trigger = menuButton.current;
    const desktop = window.matchMedia("(min-width: 1051px)");
    const dismiss = () => {
      if (desktop.matches) setOpen(false);
    };
    closeButton.current?.focus();
    desktop.addEventListener("change", dismiss);
    return () => {
      desktop.removeEventListener("change", dismiss);
      if (!desktop.matches) trigger?.focus();
    };
  }, [open]);
  const [search, setSearch] = useState(false);
  const searchTrigger = useRef<HTMLElement | null>(null);
  const showSearch = () => {
    searchTrigger.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSearch(true);
  };
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        showSearch();
      }
      if (e.key === "Escape") setOpen(false);
    }
    function reload() {
      if (document.visibilityState === "visible") refresh();
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", reload);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", reload);
    };
  }, [refresh]);
  useEffect(() => {
    setOpen(false);
    setPanel(false);
    setSearch(false);
    document.querySelector(".av-main")?.scrollTo(0, 0);
  }, [page, id, searchString]);
  const closeAppointment = () => {
    void navigate({
      to: "/calendar/$",
      params: { _splat: "bookings" },
      search: {},
      replace: true,
    }).catch(() => location.replace(prefix + "/bookings"));
  };
  if (selected !== null && !currentData && (code === 404 || code === 422))
    return (
      <main className="av-center">
        <div className="av-surface av-empty">
          <Brand />
          <h1>Booking not found</h1>
          <p>Check the booking link or return to the list.</p>
          <button onClick={closeAppointment}>All bookings</button>
        </div>
      </main>
    );
  if (!data) return error ? <PageError error={error} reload={refresh} /> : <Loading />;
  const current = page === "edit" || page === "invitation" || page === "book" ? "links" : page;
  const title =
    nav.find((n) => n[0] === current)?.[1] ?? (current === "new" ? "One-off invite" : "Calendar");
  const path = profilePath(data.profile.username);
  const pending =
    "pending" in data
      ? data.pending
      : data.proposals.length + data.bookings.filter((b) => b.status === "pending").length;
  const content = () => {
    if (page === "setup")
      return "setup" in data && data.setup ? (
        <Setup data={data.setup} refresh={refresh} />
      ) : (
        <PageError error="Calendar setup unavailable." reload={refresh} />
      );
    if (page === "book")
      return id ? <BookForGuest key={id} id={id} /> : <PageError error="Choose a personal link." />;
    if (page === "invitation")
      return id ? <InviteResult id={id} /> : <PageError error="Check the invitation address." />;
    if (page === "contacts") return <ContactsPage data={data} />;
    if ("view" in data && data.view === "insights") return <Insights data={data} />;
    if ("view" in data && data.view === "availability")
      return <Availability data={data} refresh={refresh} />;
    if ("view" in data && data.view === "settings")
      return <ProfileSettings data={data} refresh={refresh} />;
    if ("view" in data && data.view === "apps")
      return <ConnectionsPage data={data} refresh={refresh} />;
    if ("view" in data && data.view === "bookings")
      return <Bookings data={data} refresh={refresh} />;
    if ("view" in data && data.view === "links") return <Links data={data} refresh={refresh} />;
    if ("view" in data && data.view === "linkEditor")
      return <Editor data={data} existing={id ? data.events[0] : undefined} refresh={refresh} />;
    if ("view" in data)
      return data.view === "home" ? (
        <HomePage data={data} />
      ) : (
        <Appointment data={data} refresh={refresh} close={closeAppointment} />
      );
    if ("pending" in data) return <OneOff data={data} existing={data.invite} />;
    const entry = data.events.find((e) => e.id === id);
    if (id && !entry && page === "edit") return <PageError error="This link could not be found." />;
    if (page === "edit") return <Editor data={data} existing={entry} refresh={refresh} />;
    if (page === "events") return <EventsPage data={data} id={id} />;
    if (page === "routing") return <RoutingPage data={data} />;
    if (page === "workflows") return <WorkflowsPage data={data} />;
    if (page === "sequences") return <SequencesPage data={data} teamId={id} />;
    if (page === "teams") return <Teams data={data} refresh={refresh} />;
    return <PageError error="This page could not be found." />;
  };
  return (
    <div
      className="av-admin"
      data-theme={data.profile.theme}
      onClick={(e) => {
        if (
          e.defaultPrevented ||
          e.button !== 0 ||
          e.ctrlKey ||
          e.shiftKey ||
          e.metaKey ||
          e.altKey ||
          !(e.target instanceof Element)
        )
          return;
        const a = e.target.closest<HTMLAnchorElement>("a[href]");
        if (!a || a.hasAttribute("download") || (a.target && a.target !== "_self")) return;
        const url = new URL(a.href);
        // Preserve separate documents for public links, embeds and downloads.
        if (
          url.origin !== location.origin ||
          !/^\/calendar(?:\/(?:new|home|links|bookings|availability|apps|contacts|insights|settings|setup|invitation|edit|book|events|routing|workflows|sequences|teams)(?:\/[\w-]+)?)?\/?$/.test(
            url.pathname,
          )
        )
          return;
        e.preventDefault();
        setOpen(false);
        setPanel(false);
        setSearch(false);
        if (a.href === location.href) refresh();
        else router.history.push(url.pathname + url.search + url.hash);
      }}
    >
      <header className="av-mobile-bar" inert={open}>
        <button
          className="av-icon"
          ref={menuButton}
          aria-label="Show navigation"
          aria-controls="av-organizer-nav"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          <Menu />
        </button>
        <Brand />
        <div className="av-actions">
          {activityButton(true)}
          <a href={prefix} className="av-btn av-icon" aria-label="One-off invite">
            <Plus />
          </a>
        </div>
      </header>
      {open && (
        <button
          tabIndex={-1}
          className="av-scrim"
          aria-label="Close menu"
          onClick={() => setOpen(false)}
        />
      )}
      <div
        id="av-organizer-nav"
        role={open ? "dialog" : "complementary"}
        aria-modal={open || undefined}
        aria-label="Organizer sidebar"
        className={"av-nav" + (open ? " open" : "")}
      >
        <div className="av-row">
          <a href={prefix + "/home"}>
            <Brand />
          </a>
          <div className="av-actions">
            <button
              type="button"
              className="av-icon quiet"
              aria-label="Search calendar"
              title="Search (⌘K)"
              onClick={(e) => {
                showSearch();
                searchTrigger.current = e.currentTarget;
              }}
            >
              <Search />
            </button>
            <a href={prefix + "/settings"} title="Your profile">
              <Avatar name={data.profile.name} url={data.profile.avatarUrl} decorative={false} />
              <span className="av-visually-hidden">Your profile · {data.profile.name}</span>
            </a>
            {open && (
              <button
                className="av-icon quiet"
                aria-label="Hide navigation"
                ref={closeButton}
                onClick={() => setOpen(false)}
              >
                <X />
              </button>
            )}
          </div>
        </div>
        <a
          className="av-btn av-new"
          aria-current={page === "new" ? "page" : undefined}
          href={prefix}
        >
          <Plus />
          One-off invite
        </a>
        <nav aria-label="Calendar navigation">
          {nav.slice(0, -1).map(([key, label, Icon]) => (
            <a
              key={key}
              href={prefix + "/" + key}
              aria-current={key === current ? "page" : undefined}
            >
              <Icon />
              {label}
              {key === "bookings" && !!pending && <span>{pending}</span>}
            </a>
          ))}
        </nav>
        <div className="av-bottom">
          {activityButton()}
          {page === "new" && "pending" in data && !("view" in data) && !data.setupComplete && (
            <a className="av-btn" href={prefix + "/setup"}>
              <Settings2 />
              Set up calendar
            </a>
          )}
          <OpenLink href={path} label="View public page" />
          <CopyButton text={absolute(path)} label="Copy public link" />
          <a
            className="av-btn"
            href={prefix + "/settings"}
            aria-current={page === "settings" ? "page" : undefined}
          >
            <Settings />
            Settings
          </a>
          {!local() && <OwnerSignOut />}
          {local() && (
            <small>
              <i />
              Local workspace
            </small>
          )}
        </div>
      </div>
      <main inert={open} className="av-main" aria-label={title}>
        <div className="av-inner">
          {currentData && error && (
            <div className="av-actions" role="status">
              <small>Couldn’t refresh your calendar. Your edits are still here.</small>
              <button onClick={refresh}>Retry</button>
            </div>
          )}
          <OwnerClock value={data.profile.timeFormat ?? 12}>
            <Suspense key={pathData + "/" + page + "/" + id} fallback={<Loading />}>
              {currentData ? (
                content()
              ) : error ? (
                <PageError error={error} reload={refresh} />
              ) : (
                <Loading />
              )}
            </Suspense>
          </OwnerClock>
        </div>
      </main>
      <span className="av-visually-hidden" role="status">
        {!panel && unseen > 0 ? activityName : ""}
      </span>
      {panel && (
        <Suspense fallback={<Loading />}>
          <BookingActivity
            h24={data.profile.timeFormat === 24}
            zone={data.profile.timeZone}
            close={() => {
              setPanel(false);
              updates.refresh();
            }}
            changed={updates.refresh}
          />
        </Suspense>
      )}
      {search && (
        <CalendarSearch
          zone={data.profile.timeZone}
          h24={data.profile.timeFormat === 24}
          pages={[["new", "One-off invite", Plus], ...nav]}
          close={() => {
            setSearch(false);
            const target = searchTrigger.current;
            requestAnimationFrame(() => target?.focus({ preventScroll: true }));
          }}
        />
      )}
    </div>
  );
}
