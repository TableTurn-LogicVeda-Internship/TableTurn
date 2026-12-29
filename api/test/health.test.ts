import request from "supertest";

const mockQuery = jest.fn();
const mockConnect = jest.fn();
const mockRelease = jest.fn();

jest.mock("pg", () => ({
  Pool: jest.fn().mockImplementation(() => ({
    on: jest.fn(),
    connect: jest.fn().mockImplementation(async () => {
      await mockConnect();
      return { query: mockQuery, release: mockRelease };
    }),
  })),
}));

const mockPing = jest.fn();
jest.mock("redis", () => ({
  createClient: jest.fn().mockImplementation(() => ({
    on: jest.fn(),
    isReady: true,
    isOpen: true,
    connect: jest.fn(),
    ping: mockPing,
  })),
}));

import { app } from "../src/server";

describe("GET /api/v1/health", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns 200 when Postgres and Redis are healthy", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ "?column?": 1 }] });
    mockPing.mockResolvedValueOnce("PONG");

    const res = await request(app).get("/api/v1/health");

    expect(res.status).toBe(200);
    expect(res.body.checks).toEqual({
      database: "connected",
      redis: "connected",
    });
  });

  it("returns 503 when Postgres fails but still checks Redis", async () => {
    mockQuery.mockRejectedValueOnce(new Error("db down"));
    mockPing.mockResolvedValueOnce("PONG");

    const res = await request(app).get("/api/v1/health");

    expect(res.status).toBe(503);
    expect(res.body.checks).toEqual({
      database: "disconnected",
      redis: "connected",
    });
  });
});
