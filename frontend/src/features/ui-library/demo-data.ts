/**
 * In-memory stand-in for a paginated backend endpoint, used only by the UI Library pages.
 * It honours AbortSignal exactly like `api.get(..., { signal })`, so cancellation can be observed.
 */
export type DemoRecord = {
  id: number;
  name: string;
  email: string;
  role: "Administrator" | "Staff" | "Viewer";
  status: "active" | "pending" | "suspended";
  createdAt: string;
};

const first = ["Sokha", "Dara", "Vanna", "Bopha", "Rithy", "Sreymom", "Kosal", "Chanthy", "Piseth", "Leakhena", "Visal", "Sophea"];
const last = ["Chan", "Kim", "Sok", "Heng", "Meas", "Ouk", "Lim", "Keo", "Nhem", "Prak"];
const roles: DemoRecord["role"][] = ["Administrator", "Staff", "Viewer"];
const statuses: DemoRecord["status"][] = ["active", "active", "pending", "suspended"];

const records: DemoRecord[] = Array.from({ length: 87 }, (_, i) => {
  const name = `${first[i % first.length]} ${last[(i * 7) % last.length]}`;
  return {
    id: i + 1,
    name,
    email: `${name.toLowerCase().replace(/\s+/g, ".")}${i + 1}@example.com`,
    role: roles[(i * 5) % roles.length],
    status: statuses[(i * 3) % statuses.length],
    createdAt: new Date(Date.UTC(2026, 0, 1 + ((i * 11) % 300))).toISOString().slice(0, 10),
  };
});

export type DemoQuery = {
  search: string;
  sort: { key: string; direction: "asc" | "desc" } | null;
  page: number;
  pageSize: number;
  fail?: boolean;
};

export type Paginated<T> = { data: T[]; total: number; page: number; pageSize: number };

export function fetchDemoRecords(query: DemoQuery, signal: AbortSignal): Promise<Paginated<DemoRecord>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (query.fail) {
        reject(new Error("The demo server returned an error. Toggle off “Simulate failure” and retry."));
        return;
      }
      const term = query.search.toLowerCase();
      let rows = term
        ? records.filter((r) => r.name.toLowerCase().includes(term) || r.email.includes(term))
        : records.slice();
      if (query.sort) {
        const { key, direction } = query.sort;
        rows.sort((a, b) => {
          const av = String(a[key as keyof DemoRecord]);
          const bv = String(b[key as keyof DemoRecord]);
          return direction === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }
      const total = rows.length;
      rows = rows.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);
      resolve({ data: rows, total, page: query.page, pageSize: query.pageSize });
    }, 650);

    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });
}

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
