import { describe, it, expect } from "vitest";
export default function discoverCases({
  call,
  ok,
  post,
  event,
  booking,
  makeInvite,
  first,
  next,
  advance,
  setNow,
}) {
  const base = "!discover/services";
  const search = (q = "") => ok("discover/listings/search?" + q);
  const bookable = async (title, options = {}) =>
    post("!event-types", { ...event, title, ...options });
  const offer = (e, fields = {}) =>
    post(base, {
      eventTypeId: e.id,
      category: "lessons",
      subcategory: "piano",
      city: "Seattle",
      postalCode: "98122",
      neighborhood: "Capitol Hill",
      priceInCents: 3900,
      newClientDiscountPercent: 10,
      ...fields,
    });
  const byId = (id) => "discover/listings?ids=" + id;
  describe("Discover directory", () => {
    it("requires explicit listing, keeps private and hidden links out and removes stale favorites", async () => {
      const e = await bookable("Piano lesson");
      expect((await ok("discover/catalog")).total).toBe(0);
      const hidden = await bookable("Private room", { hidden: true });
      const privateLink = await makeInvite();
      for (const link of [hidden, privateLink])
        expect(
          (await call(base, "POST", { eventTypeId: link.id, category: "pets", online: true }))
            .status,
        ).toBe(422);
      expect(
        (
          await call("discover/services", "POST", {
            eventTypeId: e.id,
            category: "pets",
            online: true,
          })
        ).status,
      ).toBe(401);
      const listed = await offer(e);
      const listing = base + "/" + listed.id;
      expect(
        (await call(base, "POST", { eventTypeId: e.id, category: "pets", online: true })).status,
      ).toBe(409);
      expect((await ok("discover/catalog")).areas).toEqual(["Seattle"]);
      const matches = await ok(
        byId(listed.id) + "&ids=" + listed.id + "," + hidden.id + "&includeNextAvailable=true",
      );
      expect(matches.listings).toHaveLength(1);
      expect(matches.notFoundListingIds).toEqual([hidden.id]);
      expect(matches.listings[0].nextAvailableSlot).toBeTruthy();
      expect(matches.listings[0].bookingUrl).toContain(
        "/calendar/p/anveio/piano-lesson?via=discover",
      );
      expect(JSON.stringify(matches)).not.toMatch(/"postalCode"|\b98122\b/);
      const saved = "!discover/favorites";
      expect((await call(saved.slice(1))).status).toBe(401);
      await ok(saved + "/" + listed.id, "PUT", {});
      await ok(saved + "/" + listed.id, "PUT", {});
      expect((await ok(saved)).favorites).toHaveLength(1);
      await ok("!event-types/" + e.id, "PATCH", { hidden: true });
      expect((await ok(saved)).favorites).toHaveLength(0);
      expect((await ok(byId(listed.id))).notFoundListingIds).toEqual([listed.id]);
      await ok("!event-types/" + e.id, "PATCH", { hidden: false, enabled: false });
      expect((await ok("discover/catalog")).total).toBe(0);
      await ok("!event-types/" + e.id, "PATCH", { enabled: true });
      await ok(listing, "PATCH", { priceInCents: 4500 }, { "if-match": "1" });
      expect((await call(listing, "DELETE", undefined, { "if-match": "1" })).status).toBe(412);
      expect((await ok(listing)).version).toBe(2);
      await ok("!event-types/" + e.id, "DELETE");
      expect((await ok(base)).length).toBe(0);
      expect((await ok(saved)).favorites).toHaveLength(0);
    });
    it("searches local and remote categories, widens explicitly, applies price and duration, and ranks slots in the guest zone", async () => {
      const one = await bookable("Piano basics");
      const two = await bookable("Rhythm workshop", { lengthInMinutes: 45 });
      const a = await offer(one);
      await offer(two, {
        priceInCents: 1500,
        neighborhood: "Lake City",
        subcategory: "rhythm",
        newClientDiscountPercent: null,
      });
      await offer(await bookable("A remote lesson"), { online: true });
      await offer(await bookable("Pilates"), {
        city: "Tacoma",
        postalCode: "98402",
        category: "sports",
      });
      expect((await search()).areaNeeded).toBe(true);
      expect((await search("area=Paris")).areaNotFound).toBe(true);
      expect((await search("area=98122&maximumPrice=20")).results[0].price).toBe("$15");
      expect((await search("onlineOnly=true")).results.map((r) => r.title)).toEqual([
        "A remote lesson",
      ]);
      expect((await search("area=SEATTLE&neighborhood=Unknown")).widenedFrom).toBe("Unknown");
      expect((await search("area=Seattle&category=lessons&query=Violin")).broadenedFrom.query).toBe(
        "Violin",
      );
      expect((await search("area=Seattle&query=Violin")).results).toHaveLength(0);
      expect((await search("area=Seattle&query=rhythm&localQuery=PIANO")).totalMatches).toBe(2);
      expect((await search("area=Seattle&discount=true")).results[0].listingId).toBe(a.id);
      expect((await search("area=Seattle&maximumDurationMinutes=40")).results).toHaveLength(1);
      expect((await search("area=Seattle&sort=cheapest")).results[0].title).toBe("Rhythm workshop");
      expect((await search("area=Seattle&availableWithin=tomorrow")).totalMatches).toBe(0);
      setNow("2027-01-01T08:30:00Z");
      const user =
        "area=Seattle&availableWithin=today&partOfDay=morning&timeZone=America/Los_Angeles";
      const before = (await search(user)).results.find((row) => row.listingId === a.id);
      expect(before.nextAvailableSlotLocal).toBe("2027-01-01T01:00");
      await post("slots/reservations", {
        eventTypeId: one.id,
        slotStart: before.nextAvailableSlot,
      });
      const after = (await search(user)).results.find((row) => row.listingId === a.id);
      expect(after.nextAvailableSlot).not.toBe(before.nextAvailableSlot);
      expect((await ok("discover/listings/provider?listingId=" + a.id)).length).toBe(4);
      expect((await call("discover/listings/search?area=Seattle&maximumPrice=-1")).status).toBe(
        422,
      );
      expect((await call("discover/listings/search?area=Seattle&timeZone=Mars")).status).toBe(422);
    });
    it("attributes bookings to the correct listing only and snapshots the reviewed price", async () => {
      const e = await bookable("Piano basics"),
        a = await offer(e);
      const offerRef = { listingId: a.id, version: 1 };
      const page = await ok("public/anveio/piano-basics?listing=" + a.id);
      expect(page.discovery.priceInCents).toBe(3900);
      const job = { ...booking(e.id, first), discovery: offerRef };
      const other = await bookable("Guitar");
      expect((await call("bookings", "POST", { ...job, eventTypeId: other.id })).status).toBe(404);
      await ok(base + "/" + a.id, "PATCH", { priceInCents: 4900 });
      expect((await call("bookings", "POST", job)).status).toBe(409);
      const b = await post("bookings", { ...job, discovery: { ...offerRef, version: 2 } });
      await ok(base + "/" + a.id, "DELETE");
      expect(
        (await ok("guest", "GET", undefined, { "x-anveio-booking": b.receiptId })).discovery
          .priceInCents,
      ).toBe(4900);
      expect((await call("bookings", "POST", { ...job, start: next })).status).toBe(404);
      expect(await post("bookings", booking(e.id, next))).not.toHaveProperty("discovery");
    });
    it("keeps saved needs local, deduplicates within region for ninety days and finds new matching providers", async () => {
      const path = "!discover/service-requests";
      const need = { service: "Piano", category: "lessons", searchedArea: "Seattle" };
      expect((await call(path.slice(1), "POST", need)).status).toBe(401);
      expect((await post(path, need)).notify).toBe("local");
      expect(
        (await post(path, { ...need, searchedArea: "seattle", service: "piano" })).recorded,
      ).toBe(false);
      expect((await post(path, { ...need, searchedArea: "Tacoma" })).recorded).toBe(true);
      expect((await post(path, { ...need, searchedArea: "" })).recorded).toBe(true);
      await offer(await bookable("Piano class"));
      const requests = await ok(path);
      expect(requests.find((r) => r.searchedArea === "Seattle").matches).toHaveLength(1);
      expect(requests.find((r) => r.searchedArea === "Tacoma").matches).toHaveLength(0);
      await ok(path + "/" + requests[0].id, "DELETE");
      expect((await ok(path)).length).toBe(2);
      advance(90 * 1440);
      expect((await ok(path)).length).toBe(0);
      expect((await post(path, need)).recorded).toBe(true);
    });
  });
}
