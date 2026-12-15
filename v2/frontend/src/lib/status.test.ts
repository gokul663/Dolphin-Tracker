import { describe, expect, it } from "vitest";
import { deriveStatus } from "@/lib/api/types";
import { storeGroup, storeStanding } from "@/lib/status";

describe("store status", () => {
  it("follows the server's rules: Needs More Work first, Done by hand, In Progress on a route, else the screens", () => {
    expect(storeGroup("Completed", "plan1", "needs_more_work")).toBe("Needs More Work");
    expect(storeGroup("Serviced - Needs More Work", "", "done")).toBe("Needs More Work");
    expect(storeGroup("Upcoming", "", "done")).toBe("Completed");
    expect(storeGroup("Offline", "plan1")).toBe("In Progress"); // an Offline screen keeps it In Progress
    expect(storeGroup("Completed", "plan1")).toBe("Completed"); // every screen done: it moves on by itself
    expect(storeGroup("Offline")).toBe("Offline");
    expect(storeGroup("Not Registered")).toBe("In Progress");
    expect(deriveStatus(["Upcoming", "Serviced - Needs More Work"])).toBe("Serviced - Needs More Work");
  });

  it("reads as the screens' status unless the store's own says more", () => {
    expect(storeStanding({ status: "Delivered", store_status: "Upcoming" })).toMatchObject({ label: "Delivered", own: false });
    expect(storeStanding({ status: "Delivered", store_status: "In Progress" })).toMatchObject({ label: "In Progress", own: true });
    expect(storeStanding({ status: "Completed", store_status: "Needs More Work" })).toMatchObject({ label: "Needs More Work", own: true });
  });
});
