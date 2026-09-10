import {
  test,
  expect,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { randomUUID } from "node:crypto";

const baseURL = `http://localhost:${process.env.E2E_PORT || 3100}`;
const password = process.env.E2E_PASSWORD || "E2E-wedding-guest-2026!";
type Session = Awaited<ReturnType<APIRequestContext["storageState"]>>;
type Guest = {
  id: string;
  name: string;
  partySize: number;
  state: { arrived: number };
  aliases: string[];
};
type Queued = {
  clientOperationId: string;
  guestId: string;
  partyCheckedIn: number;
  expectedArrived: number;
  status: string;
};
let administrator: APIRequestContext;
let usher: APIRequestContext;
let adminSession: Session;
let usherSession: Session;

test.beforeAll(async ({ playwright }) => {
  administrator = await playwright.request.newContext({
    baseURL,
    extraHTTPHeaders: { Origin: baseURL },
  });
  usher = await playwright.request.newContext({
    baseURL,
    extraHTTPHeaders: { Origin: baseURL },
  });
  for (const [client, username] of [
    [administrator, "admin"],
    [usher, "usher"],
  ] as const) {
    const response = await client.post("/api/auth/login", {
      data: { username, password },
    });
    expect(response.status()).toBe(200);
  }
  adminSession = await administrator.storageState();
  usherSession = await usher.storageState();
});
test.afterAll(async () => {
  await administrator?.dispose();
  await usher?.dispose();
});

async function login(page: Page, username: "admin" | "usher") {
  await page.goto("/login");
  await page.getByLabel("Username", { exact: true }).fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Open my reception desk" }).click();
  await expect(page).toHaveURL(
    username === "admin" ? /\/admin$/ : /\/usher\/search$/,
  );
}
async function useSession(context: BrowserContext, role: "admin" | "usher") {
  await context.addCookies(
    (role === "admin" ? adminSession : usherSession).cookies,
  );
}
async function createGuest(label: string, partySize = 1) {
  const name = `${label} ${randomUUID().slice(0, 6)}`;
  const response = await administrator.post("/api/admin/guests", {
    data: {
      name,
      aliases: ["Golden Welcome " + name],
      phone: "0700123456",
      tableId: "T-02",
      partySize,
      category: "E2E celebration",
      vip: false,
      notes: "Fictional test invitation",
      active: true,
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).data as Guest;
}
async function guestState(id: string) {
  const response = await administrator.get(`/api/admin/guests/${id}`);
  expect(response.status()).toBe(200);
  return (await response.json()).data as Guest;
}
function guestCard(page: Page, name: string) {
  return page
    .getByRole("article")
    .filter({ has: page.getByRole("button", { name, exact: true }) });
}
async function searchFor(page: Page, name: string) {
  await page
    .getByRole("searchbox", { name: "Who are we welcoming?" })
    .fill(name);
  await expect(guestCard(page, name)).toBeVisible();
}
async function readyForOffline(page: Page) {
  await page.goto("/usher/search");
  await expect(
    page.getByRole("searchbox", { name: "Who are we welcoming?" }),
  ).toBeVisible();
  await expect
    .poll(
      () => page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
      { timeout: 30_000 },
    )
    .toBe(true);
  // A controlled online load warms the versioned route chunks before disconnection.
  await page.reload();
  await expect(
    page.getByRole("searchbox", { name: "Who are we welcoming?" }),
  ).toBeVisible();
  await expect.poll(() => privateStoreCount(page, "directory")).toBe(1);
}
async function readOperations(page: Page): Promise<Queued[]> {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const opening = indexedDB.open("ever-after-reception");
        opening.onerror = () =>
          reject(new Error("Could not read the offline queue"));
        opening.onsuccess = () => {
          const database = opening.result;
          const request = database
            .transaction("operations")
            .objectStore("operations")
            .getAll();
          request.onsuccess = () => {
            resolve(request.result);
            database.close();
          };
          request.onerror = () => reject(request.error);
        };
      }),
  );
}
async function privateStoreCount(
  page: Page,
  store: "directory" | "operations",
): Promise<number> {
  return page.evaluate(
    (name) =>
      new Promise<number>((resolve, reject) => {
        const opening = indexedDB.open("ever-after-reception");
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const database = opening.result;
          const request = database.transaction(name).objectStore(name).count();
          request.onsuccess = () => {
            resolve(request.result);
            database.close();
          };
          request.onerror = () => reject(request.error);
        };
      }),
    store,
  );
}
async function newUsher(browser: Browser) {
  const context = await browser.newContext({
    baseURL,
    storageState: usherSession,
    serviceWorkers: "allow",
  });
  return { context, page: await context.newPage() };
}

test("admin signs in to the reception dashboard with a secure cookie", async ({
  page,
  context,
}, testInfo) => {
  await login(page, "admin");
  await expect(
    page.getByRole("heading", { name: "Reception overview" }),
  ).toBeVisible();
  await expect(
    page.getByText("Expected guests", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("dashboard-desktop.png"),
    fullPage: true,
  });
  const cookie = (await context.cookies()).find(
    (item) => item.name === "wedding_session",
  );
  expect(cookie).toMatchObject({
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
  });
});

test("usher signs in and finds an invitation by an alias and phone", async ({
  page,
}) => {
  const guest = await createGuest("E2E Searchable");
  await login(page, "usher");
  const search = page.getByRole("searchbox", { name: "Who are we welcoming?" });
  await expect(search).toBeFocused();
  await search.fill("Golden Welcome " + guest.name);
  await expect(guestCard(page, guest.name)).toBeVisible();
  await search.fill("0700123456");
  await expect(guestCard(page, guest.name)).toBeVisible();
  await expect(
    guestCard(page, guest.name).getByRole("button", {
      name: `View ${guest.name}, table 02`,
    }),
  ).toBeVisible();
});

test("admin creates a party, an usher checks in one guest, and admin reverses it", async ({
  page,
  context,
  browser,
}) => {
  await useSession(context, "admin");
  await page.goto("/admin/guests");
  await page.getByRole("button", { name: "Add guest", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const name = `E2E Family ${randomUUID().slice(0, 6)}`;
  await dialog.getByLabel("Guest name", { exact: true }).fill(name);
  await dialog.getByLabel("Other names & aliases").fill("The Test Family");
  await dialog.getByLabel("Table", { exact: true }).selectOption("T-02");
  await dialog.getByLabel("Party size", { exact: true }).fill("2");
  await dialog.getByRole("button", { name: "Add guest", exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("textbox", { name: "Search guest list" }).fill(name);
  await expect(page.getByRole("link", { name })).toBeVisible();
  const welcome = await newUsher(browser);
  try {
    await welcome.page.goto("/usher/search");
    await searchFor(welcome.page, name);
    await guestCard(welcome.page, name)
      .getByRole("button", { name: "Check in party" })
      .click();
    const detail = welcome.page.getByRole("dialog", { name: "Guest details" });
    await detail.getByRole("button", { name: "One fewer guest" }).click();
    await detail
      .getByRole("button", { name: "Check in 1 guest", exact: true })
      .click();
    await expect(detail).toBeHidden();
    await expect(
      guestCard(welcome.page, name).getByText("1 of 2 arrived"),
    ).toBeVisible();
    await page.getByRole("link", { name }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Reverse", exact: true }).click();
    const reverse = page.getByRole("dialog");
    await reverse
      .getByLabel("Reason for reversal", { exact: true })
      .fill("End-to-end test: correcting the arrival");
    await reverse
      .getByRole("button", { name: "Reverse check-in", exact: true })
      .click();
    await expect(reverse).toBeHidden();
    await expect(
      page.getByText("Check-in reversed", { exact: true }),
    ).toBeVisible();
    const id = page.url().split("/").at(-1)!;
    expect((await guestState(id)).state.arrived).toBe(0);
  } finally {
    await welcome.context.close();
  }
});

test("usher authorization is enforced for both navigation and APIs", async ({
  page,
  context,
}) => {
  await useSession(context, "usher");
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/usher\/search$/);
  for (const resource of ["guests", "users", "audit", "backups", "settings"]) {
    const response = await usher.get(`/api/admin/${resource}`);
    expect(response.status()).toBe(403);
  }
  const forbidden = await usher.post("/api/admin/tables", {
    data: { number: "Forbidden", capacity: 10 },
  });
  expect(forbidden.status()).toBe(403);
  const traversal = await page.request.get("/data/guests.json");
  expect(traversal.status()).toBe(404);
  expect((await page.request.get("/backups/test/guests.json")).status()).toBe(
    404,
  );
});

test("guest lookup and admin guest forms fit mobile through desktop widths", async ({
  page,
  context,
}, testInfo) => {
  await useSession(context, "admin");
  for (const width of [320, 360, 390, 412, 768, 1440]) {
    await page.setViewportSize({ width, height: 950 });
    await page.goto("/usher/search");
    await expect(
      page.getByRole("searchbox", { name: "Who are we welcoming?" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      `Guest lookup overflow at ${width}px`,
    ).toBe(true);
    if (width === 390) {
      await page
        .getByRole("article")
        .first()
        .getByRole("button")
        .first()
        .click();
      await expect(
        page.getByRole("dialog", { name: "Guest details" }),
      ).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath("mobile-guest-detail.png"),
      });
      await page.getByRole("button", { name: "Close guest details" }).click();
    }
    await page.goto("/admin/guests?add=1");
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      `Admin form overflow at ${width}px`,
    ).toBe(true);
    const dialog = page.getByRole("dialog");
    const rectangle = await dialog.boundingBox();
    expect(rectangle!.width).toBeLessThanOrEqual(width);
    await dialog.getByRole("button", { name: "Close dialog" }).click();
  }
});

test("spreadsheet mapping previews valid rows before import and report download", async ({
  page,
  context,
}) => {
  await useSession(context, "admin");
  await page.goto("/admin/import");
  const name = `E2E Import ${randomUUID().slice(0, 6)}`;
  await page.getByLabel("Choose guest spreadsheet").setInputFiles({
    name: "reception.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      `Name,Table,Party Size,Category,VIP\r\n${name},02,1,Test guests,No\r\n`,
    ),
  });
  await expect(
    page.getByRole("button", { name: "Validate & preview" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Validate & preview" }).click();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Import 1 invitations" }).click();
  await expect(
    page.getByRole("heading", { name: "Everyone has a place" }),
  ).toBeVisible();
  await page.goto("/admin/export");
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "CSV", exact: true }).first().click();
  expect((await download).suggestedFilename()).toMatch(/guests.*\.csv$/);
  const guests = (await (await administrator.get("/api/admin/guests")).json())
    .data as Guest[];
  expect(guests.some((guest) => guest.name === name)).toBe(true);
});

test("offline lookup and queued check-in survive a reload and sync exactly once", async ({
  page,
  context,
}) => {
  const guest = await createGuest("E2E Offline");
  await useSession(context, "usher");
  await readyForOffline(page);
  await context.setOffline(true);
  await searchFor(page, guest.name);
  await guestCard(page, guest.name)
    .getByRole("button", { name: "Check in", exact: true })
    .click();
  await expect(
    guestCard(page, guest.name).getByText("Pending sync", { exact: true }),
  ).toBeVisible();
  const operation = (await readOperations(page)).find(
    (entry) => entry.guestId === guest.id,
  )!;
  expect(operation.status).toBe("pending");
  await page.reload();
  await searchFor(page, guest.name);
  await expect(
    guestCard(page, guest.name).getByText("Pending sync", { exact: true }),
  ).toBeVisible();
  await context.setOffline(false);
  await expect
    .poll(async () => (await guestState(guest.id)).state.arrived)
    .toBe(1);
  await expect
    .poll(
      async () =>
        (await readOperations(page)).filter((item) => item.status === "pending")
          .length,
    )
    .toBe(0);
  const repeated = await usher.post("/api/checkins", {
    data: {
      guestId: guest.id,
      partyCheckedIn: operation.partyCheckedIn,
      clientOperationId: operation.clientOperationId,
      expectedArrived: operation.expectedArrived,
    },
  });
  expect(repeated.status()).toBe(200);
  const events = (await (await administrator.get("/api/admin/checkins")).json())
    .data as { guestId: string; event: string }[];
  expect(
    events.filter(
      (event) => event.guestId === guest.id && event.event === "CHECK_IN",
    ),
  ).toHaveLength(1);
});

test("a conflicting offline arrival stays visible for the usher to review", async ({
  browser,
}) => {
  const guest = await createGuest("E2E Conflict");
  const first = await newUsher(browser);
  const second = await newUsher(browser);
  try {
    await readyForOffline(first.page);
    await second.page.goto("/usher/search");
    await searchFor(second.page, guest.name);
    await first.context.setOffline(true);
    await searchFor(first.page, guest.name);
    await guestCard(first.page, guest.name)
      .getByRole("button", { name: "Check in", exact: true })
      .click();
    await expect(
      guestCard(first.page, guest.name).getByText("Pending sync", {
        exact: true,
      }),
    ).toBeVisible();
    await guestCard(second.page, guest.name)
      .getByRole("button", { name: "Check in", exact: true })
      .click();
    await expect
      .poll(async () => (await guestState(guest.id)).state.arrived)
      .toBe(1);
    await first.context.setOffline(false);
    await expect
      .poll(
        async () =>
          (await readOperations(first.page)).find(
            (item) => item.guestId === guest.id,
          )?.status,
      )
      .toBe("conflict");
    await first.page.goto("/usher/sync");
    await expect(first.page.getByText(/Needs review/)).toBeVisible();
    await first.page.getByRole("button", { name: "Mark reviewed" }).click();
    await expect(first.page.getByText(/Reviewed conflict/)).toBeVisible();
    expect((await guestState(guest.id)).state.arrived).toBe(1);
  } finally {
    await first.context.close();
    await second.context.close();
  }
});

test("concurrent requests preserve distinct arrivals and accept one same-guest operation", async () => {
  const distinct = await Promise.all([
    createGuest("E2E Parallel A"),
    createGuest("E2E Parallel B"),
  ]);
  const responses = await Promise.all(
    distinct.map((guest) =>
      usher.post("/api/checkins", {
        data: {
          guestId: guest.id,
          partyCheckedIn: 1,
          clientOperationId: randomUUID(),
          expectedArrived: 0,
        },
      }),
    ),
  );
  expect(responses.map((response) => response.status())).toEqual([200, 200]);
  expect(
    await Promise.all(
      distinct.map(async (guest) => (await guestState(guest.id)).state.arrived),
    ),
  ).toEqual([1, 1]);
  const guest = await createGuest("E2E Same Guest");
  const operations = [randomUUID(), randomUUID()];
  const clients = [administrator, usher];
  const simultaneous = await Promise.all(
    clients.map((client, index) =>
      client.post("/api/checkins", {
        data: {
          guestId: guest.id,
          partyCheckedIn: 1,
          clientOperationId: operations[index],
          expectedArrived: 0,
        },
      }),
    ),
  );
  expect(simultaneous.map((response) => response.status()).sort()).toEqual([
    200, 409,
  ]);
  const accepted = simultaneous.findIndex(
    (response) => response.status() === 200,
  );
  const repeated = await clients[accepted].post("/api/checkins", {
    data: {
      guestId: guest.id,
      partyCheckedIn: 1,
      clientOperationId: operations[accepted],
      expectedArrived: 0,
    },
  });
  expect(repeated.status()).toBe(200);
  expect((await guestState(guest.id)).state.arrived).toBe(1);
});

// Logout deliberately comes last: revoking an account signs out all its devices.
test("signing out revokes the session and clears the private offline directory", async ({
  page,
  context,
}) => {
  await useSession(context, "usher");
  await readyForOffline(page);
  await expect.poll(() => privateStoreCount(page, "directory")).toBe(1);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await privateStoreCount(page, "directory")).toBe(0);
  expect(await privateStoreCount(page, "operations")).toBe(0);
  expect(
    (await context.cookies()).some(
      (cookie) => cookie.name === "wedding_session" && !!cookie.value,
    ),
  ).toBe(false);
  expect((await usher.get("/api/auth/me")).status()).toBe(401);
});
