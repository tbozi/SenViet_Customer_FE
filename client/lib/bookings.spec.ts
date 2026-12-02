import { describe, expect, it } from "vitest";
import { mergeServerBookings } from "./bookings";

type TestBooking = {
  id: string;
  createdAt: string;
  status: string;
  total: number;
  roomSelections?: string[];
};

describe("mergeServerBookings", () => {
  it("uses the server list as authoritative and keeps matching local details", () => {
    const local: TestBooking[] = [
      { id: "BK1", createdAt: "2026-01-01", status: "confirmed", total: 500, roomSelections: ["A1"] },
      { id: "LOCAL_ONLY", createdAt: "2026-01-02", status: "confirmed", total: 700 },
    ];
    const server: TestBooking[] = [
      { id: "BK1", createdAt: "2026-01-01", status: "completed", total: 0 },
    ];

    expect(mergeServerBookings(server, local)).toEqual([
      { ...server[0], roomSelections: ["A1"] },
    ]);
  });

  it("does not restore stale local bookings when the server returns an empty list", () => {
    const local: TestBooking[] = [
      { id: "LOCAL_ONLY", createdAt: "2026-01-02", status: "confirmed", total: 700 },
    ];

    expect(mergeServerBookings([], local)).toEqual([]);
  });
});
