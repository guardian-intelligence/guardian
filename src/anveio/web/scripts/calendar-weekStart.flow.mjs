import { expect } from "@playwright/test";
export async function weekStartFlow({ hostPage, guest, url, button, shot }) {
  const headers = { "x-anveio-workspace": "local" };
  const api = url + "/api/v2/";
  const initial = (await (await hostPage.request.get(api + "me", { headers })).json()).data;
  const first = (page) => page.getByRole("grid").first().getByRole("columnheader").first();
  const save = async (name) => {
    await hostPage.goto(url + "/settings");
    const field = hostPage.getByRole("combobox", { name: /Start of week/ });
    await field.selectOption(name);
    await button(hostPage, "Save changes").click();
    await expect(button(hostPage, "Saved")).toBeVisible();
  };
  try {
    await save("Wednesday");
    await hostPage.goto(url);
    await expect(first(hostPage)).toHaveAccessibleName("Wednesday");
    for (let i = 0; i < 4; i++) await button(hostPage, "Next month").click();
    const key = hostPage.locator(".av-grid button[data-day$='-14']");
    await key.focus();
    const check = async (day) => {
      await expect
        .poll(async () => {
          const iso = await hostPage.locator(".av-grid button:focus").getAttribute("data-day");
          return new Date(iso + "T00:00:00Z").getUTCDay();
        })
        .toBe(day);
    };
    await hostPage.keyboard.press("Home");
    await check(3);
    await hostPage.keyboard.press("End");
    await check(2);
    await hostPage.goto(url + "/availability");
    await button(hostPage, "New schedule").click();
    await expect(hostPage.locator(".av-weekday").first().getByRole("switch")).toHaveAccessibleName(
      "Wednesday",
    );
    const res = await hostPage.request.post(api + "event-types", {
      headers,
      data: { title: "Week boundary", slug: "week-boundary", lengthInMinutes: 15 },
    });
    const link = (await res.json()).data;
    await guest.goto(url + "/p/" + initial.username + "/" + link.slug);
    await expect(first(guest)).toHaveAccessibleName("Wednesday");
    const edited = await hostPage.request.patch(api + "event-types/" + link.id, {
      headers,
      data: { weekStart: "Friday" },
    });
    expect(edited.ok()).toBe(true);
    await guest.reload();
    await expect(first(guest)).toHaveAccessibleName("Friday");
    await shot(guest, "week-link");
  } finally {
    await hostPage.request.patch(api + "me", { headers, data: { weekStart: initial.weekStart } });
  }
  console.log(
    "Passed personal and link week starts, public picker, weekly hours and Home/End navigation.",
  );
}
